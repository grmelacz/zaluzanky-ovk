#!/usr/bin/env bash

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly SCRIPT_DIR
readonly PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
readonly PROJECT_NAME="ovk-worker-health-smoke"
readonly COMPOSE_FILES=(
  -f "${PROJECT_ROOT}/docker-compose.yml"
  -f "${PROJECT_ROOT}/docker-compose.worker-smoke.yml"
)

compose() {
  POSTGRES_PASSWORD=ovk docker compose -p "${PROJECT_NAME}" "${COMPOSE_FILES[@]}" "$@"
}

cleanup() {
  compose down --volumes --remove-orphans >/dev/null 2>&1 || true
}

wait_for_healthy_worker() {
  local worker_id status

  worker_id="$(compose ps -q worker)"
  [[ -n "${worker_id}" ]] || {
    echo "Worker container was not created." >&2
    return 1
  }

  for _ in $(seq 1 30); do
    status="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}missing{{end}}' "${worker_id}")"
    if [[ "${status}" == "healthy" ]]; then
      return 0
    fi
    sleep 2
  done

  echo "Worker container did not become healthy." >&2
  return 1
}

trap cleanup EXIT

compose config --quiet
compose up --detach --build worker
wait_for_healthy_worker
compose restart worker
wait_for_healthy_worker
