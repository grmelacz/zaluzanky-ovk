#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
TEST_DATABASE_URL="${TEST_DATABASE_URL:-postgresql://ovk:ovk@127.0.0.1:5433/ovk_2026_test}"
PHASE95_MIGRATION="${PROJECT_ROOT}/prisma/migrations/202608080001_anonymous_email_outbox/migration.sql"

database_name() { node -e 'const url = new URL(process.argv[1]); process.stdout.write(decodeURIComponent(url.pathname.slice(1)));' "$1"; }
database_url_with_name() { node -e 'const url = new URL(process.argv[1]); url.pathname = "/" + process.argv[2]; process.stdout.write(url.toString());' "$1" "$2"; }
admin_url() { node -e 'const url = new URL(process.argv[1]); url.pathname = "/postgres"; process.stdout.write(url.toString());' "$1"; }

BASE_DATABASE_NAME="$(database_name "${TEST_DATABASE_URL}")"
[[ "${BASE_DATABASE_NAME}" =~ ^[a-zA-Z0-9_]+_test$ ]] || { echo "TEST_DATABASE_URL must name a dedicated *_test database." >&2; exit 1; }
SUCCESS_DATABASE_NAME="${BASE_DATABASE_NAME}_phase95_success_test"
FAILURE_DATABASE_NAME="${BASE_DATABASE_NAME}_phase95_failure_test"
SUCCESS_DATABASE_URL="$(database_url_with_name "${TEST_DATABASE_URL}" "${SUCCESS_DATABASE_NAME}")"
FAILURE_DATABASE_URL="$(database_url_with_name "${TEST_DATABASE_URL}" "${FAILURE_DATABASE_NAME}")"
POSTGRES_ADMIN_URL="$(admin_url "${TEST_DATABASE_URL}")"

cleanup() {
  psql "${POSTGRES_ADMIN_URL}" -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS \"${SUCCESS_DATABASE_NAME}\" WITH (FORCE);" >/dev/null
  psql "${POSTGRES_ADMIN_URL}" -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS \"${FAILURE_DATABASE_NAME}\" WITH (FORCE);" >/dev/null
}
apply_pre_phase95_migrations() {
  local database_url="$1"
  local migration
  for migration in "${PROJECT_ROOT}"/prisma/migrations/*/migration.sql; do
    [[ "${migration}" == "${PHASE95_MIGRATION}" ]] && break
    psql "${database_url}" -v ON_ERROR_STOP=1 -f "${migration}" >/dev/null
  done
}
seed_row() {
  local database_url="$1"
  local id="$2"
  local status="$3"
  psql "${database_url}" -v ON_ERROR_STOP=1 -c "INSERT INTO \"EmailOutbox\" (\"id\", \"templateKey\", \"status\", \"payloadCiphertext\", \"encryptionVersion\", \"encryptionKeyId\", \"updatedAt\") VALUES ('${id}', 'legacy-template', '${status}', decode('00', 'hex'), 1, 'legacy-key', now());" >/dev/null
}

trap cleanup EXIT
cleanup
createdb --maintenance-db="${POSTGRES_ADMIN_URL}" "${SUCCESS_DATABASE_NAME}"
createdb --maintenance-db="${POSTGRES_ADMIN_URL}" "${FAILURE_DATABASE_NAME}"

apply_pre_phase95_migrations "${SUCCESS_DATABASE_URL}"
seed_row "${SUCCESS_DATABASE_URL}" "cmphase95pending0000000001" "PENDING"
seed_row "${SUCCESS_DATABASE_URL}" "cmphase95dead00000000000002" "DEAD_LETTER"
seed_row "${SUCCESS_DATABASE_URL}" "cmphase95sent00000000000003" "SENT"
psql "${SUCCESS_DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${PHASE95_MIGRATION}" >/dev/null
[[ "$(psql "${SUCCESS_DATABASE_URL}" -Atqc "SELECT count(*) FROM \"EmailOutbox\" WHERE \"status\" <> 'SENT';")" == "0" ]]
[[ "$(psql "${SUCCESS_DATABASE_URL}" -Atqc "SELECT count(*) FROM \"EmailOutbox\" WHERE \"status\" = 'SENT' AND \"payloadCiphertext\" IS NULL;")" == "1" ]]
[[ "$(psql "${SUCCESS_DATABASE_URL}" -Atqc "SELECT count(*) FROM \"AuditLog\" WHERE \"action\" = 'email_outbox_legacy_discarded' AND \"payloadJson\" ? 'templateKey' AND \"payloadJson\" ? 'priorStatus';")" == "2" ]]
[[ "$(psql "${SUCCESS_DATABASE_URL}" -Atqc "SELECT count(*) FROM \"AuditLog\" WHERE \"action\" = 'email_outbox_legacy_discarded' AND \"payloadJson\"::text LIKE '%payload%';")" == "0" ]]
if psql "${SUCCESS_DATABASE_URL}" -v ON_ERROR_STOP=1 -c "INSERT INTO \"EmailOutbox\" (\"id\", \"templateKey\", \"status\", \"payloadCiphertext\", \"encryptionVersion\", \"encryptionKeyId\", \"updatedAt\") VALUES ('cmphase95invalidsent00000004', 'test', 'SENT', decode('00','hex'), 1, 'key', now());" >/dev/null 2>&1; then exit 1; fi
if psql "${SUCCESS_DATABASE_URL}" -v ON_ERROR_STOP=1 -c "INSERT INTO \"EmailOutbox\" (\"id\", \"templateKey\", \"status\", \"payloadCiphertext\", \"encryptionVersion\", \"encryptionKeyId\", \"updatedAt\") VALUES ('cmphase95invalidpending00005', 'test', 'PENDING', NULL, 1, 'key', now());" >/dev/null 2>&1; then exit 1; fi

apply_pre_phase95_migrations "${FAILURE_DATABASE_URL}"
seed_row "${FAILURE_DATABASE_URL}" "cmphase95processing000000006" "PROCESSING"
if psql "${FAILURE_DATABASE_URL}" -v ON_ERROR_STOP=1 -f "${PHASE95_MIGRATION}" >/dev/null 2>&1; then echo "Phase 9.5 migration unexpectedly accepted a processing row." >&2; exit 1; fi
[[ "$(psql "${FAILURE_DATABASE_URL}" -Atqc "SELECT count(*) FROM \"EmailOutbox\" WHERE \"status\" = 'PROCESSING';")" == "1" ]]
[[ "$(psql "${FAILURE_DATABASE_URL}" -Atqc "SELECT count(*) FROM \"AuditLog\";")" == "0" ]]
