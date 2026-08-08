#!/usr/bin/env bash

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly SCRIPT_DIR
readonly PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
readonly TEST_DATABASE_URL="${TEST_DATABASE_URL:-postgresql://ovk:ovk@127.0.0.1:5433/ovk_2026_test}"

read_database_part() {
  local part="$1"

  env TEST_DATABASE_URL="${TEST_DATABASE_URL}" node -e '
    const url = new URL(process.env.TEST_DATABASE_URL);
    const name = decodeURIComponent(url.pathname.slice(1));
    process.stdout.write(process.argv[1] === "name" ? name : `${url.protocol}//${url.username}:${url.password}@${url.host}/postgres`);
  ' "${part}"
}

test_database_name="$(read_database_part name)"
readonly test_database_name

if [[ ! "${test_database_name}" =~ ^[a-zA-Z0-9_]+_test$ ]]; then
  echo "Refusing integration tests: TEST_DATABASE_URL must name a dedicated *_test database." >&2
  exit 1
fi

require_command() {
  if ! command -v "$1" >/dev/null 2>&1; then
    echo "Missing required integration-test command: $1" >&2
    exit 1
  fi
}

require_command createdb
require_command psql

postgres_admin_url="$(read_database_part admin_url)"
readonly postgres_admin_url
database_exists="$(psql "${postgres_admin_url}" -Atqc "SELECT 1 FROM pg_database WHERE datname = '${test_database_name}'")"

if [[ "${database_exists}" != "1" ]]; then
  createdb --maintenance-db="${postgres_admin_url}" "${test_database_name}"
fi

cd "${PROJECT_ROOT}"
DATABASE_URL="${TEST_DATABASE_URL}" "${SCRIPT_DIR}/pnpm" prisma migrate reset --force
NODE_ENV=test DATABASE_URL="${TEST_DATABASE_URL}" \
  "${SCRIPT_DIR}/pnpm" exec vitest run tests/integration --no-file-parallelism
bash "${SCRIPT_DIR}/test-email-outbox-status-migration.sh"
bash "${SCRIPT_DIR}/test-phase95-email-outbox-migration.sh"
