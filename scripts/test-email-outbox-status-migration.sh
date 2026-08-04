#!/usr/bin/env bash

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly SCRIPT_DIR
readonly PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
readonly TEST_DATABASE_URL="${TEST_DATABASE_URL:-postgresql://ovk:ovk@127.0.0.1:5433/ovk_2026_test}"
readonly PHASE8_MIGRATION="${PROJECT_ROOT}/prisma/migrations/202608040001_remove_email_outbox_failed/migration.sql"

database_name() {
  node -e '
    const url = new URL(process.argv[1]);
    process.stdout.write(decodeURIComponent(url.pathname.slice(1)));
  ' "$1"
}

database_url_with_name() {
  node -e '
    const url = new URL(process.argv[1]);
    url.pathname = `/${process.argv[2]}`;
    process.stdout.write(url.toString());
  ' "$1" "$2"
}

admin_url() {
  node -e '
    const url = new URL(process.argv[1]);
    url.pathname = "/postgres";
    process.stdout.write(url.toString());
  ' "$1"
}

readonly BASE_DATABASE_NAME="$(database_name "${TEST_DATABASE_URL}")"
if [[ ! "${BASE_DATABASE_NAME}" =~ ^[a-zA-Z0-9_]+_test$ ]]; then
  echo "Refusing migration test: TEST_DATABASE_URL must name a dedicated *_test database." >&2
  exit 1
fi

readonly SUCCESS_DATABASE_NAME="${BASE_DATABASE_NAME}_email_outbox_status_success_test"
readonly FAILURE_DATABASE_NAME="${BASE_DATABASE_NAME}_email_outbox_status_failure_test"
readonly SUCCESS_DATABASE_URL="$(database_url_with_name "${TEST_DATABASE_URL}" "${SUCCESS_DATABASE_NAME}")"
readonly FAILURE_DATABASE_URL="$(database_url_with_name "${TEST_DATABASE_URL}" "${FAILURE_DATABASE_NAME}")"
readonly POSTGRES_ADMIN_URL="$(admin_url "${TEST_DATABASE_URL}")"

cleanup() {
  psql "${POSTGRES_ADMIN_URL}" -v ON_ERROR_STOP=1 \
    -c "DROP DATABASE IF EXISTS \"${SUCCESS_DATABASE_NAME}\" WITH (FORCE);" >/dev/null
  psql "${POSTGRES_ADMIN_URL}" -v ON_ERROR_STOP=1 \
    -c "DROP DATABASE IF EXISTS \"${FAILURE_DATABASE_NAME}\" WITH (FORCE);" >/dev/null
}

apply_pre_phase8_migrations() {
  local database_url="$1"
  local migration

  for migration in "${PROJECT_ROOT}"/prisma/migrations/*/migration.sql; do
    [[ "${migration}" == "${PHASE8_MIGRATION}" ]] && continue
    psql "${database_url}" -v ON_ERROR_STOP=1 -f "${migration}" >/dev/null
  done
}

trap cleanup EXIT
cleanup
createdb --maintenance-db="${POSTGRES_ADMIN_URL}" "${SUCCESS_DATABASE_NAME}"
createdb --maintenance-db="${POSTGRES_ADMIN_URL}" "${FAILURE_DATABASE_NAME}"

apply_pre_phase8_migrations "${SUCCESS_DATABASE_URL}"
psql "${SUCCESS_DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${PHASE8_MIGRATION}" >/dev/null
success_states="$(psql "${SUCCESS_DATABASE_URL}" -Atqc "SELECT enumlabel FROM pg_enum JOIN pg_type ON pg_enum.enumtypid = pg_type.oid WHERE typname = 'EmailOutboxStatus' ORDER BY enumsortorder;")"
[[ "${success_states}" == $'PENDING\nPROCESSING\nSENT\nDEAD_LETTER' ]] || {
  echo "Unexpected EmailOutboxStatus states after Phase 8 migration." >&2
  exit 1
}

apply_pre_phase8_migrations "${FAILURE_DATABASE_URL}"
psql "${FAILURE_DATABASE_URL}" -v ON_ERROR_STOP=1 -c "
  INSERT INTO \"EmailOutbox\" (
    \"id\", \"templateKey\", \"status\", \"payloadCiphertext\", \"encryptionVersion\", \"encryptionKeyId\", \"updatedAt\"
  ) VALUES (
    'cmphase8migrationfailed000001', 'test', 'FAILED', decode('00', 'hex'), 1, 'test-key', now()
  );
" >/dev/null
if psql "${FAILURE_DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${PHASE8_MIGRATION}" >/dev/null 2>&1; then
  echo "Phase 8 migration unexpectedly accepted a legacy FAILED row." >&2
  exit 1
fi
remaining_failed="$(psql "${FAILURE_DATABASE_URL}" -Atqc "SELECT count(*) FROM \"EmailOutbox\" WHERE \"status\"::text = 'FAILED';")"
[[ "${remaining_failed}" == "1" ]] || {
  echo "Phase 8 migration altered legacy FAILED data after refusing migration." >&2
  exit 1
}
