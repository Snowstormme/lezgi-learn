#!/usr/bin/env bash
set -euo pipefail

# Single-command runner for isolated PostgreSQL 15 migration + RLS + RPC + concurrency tests.
# Requires: docker (with compose plugin) and psql client.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
COMPOSE_FILE="${SCRIPT_DIR}/docker-compose.pg-test.yml"
PG_URL="postgresql://postgres:lezgi_test_password@127.0.0.1:55432/lezgi_test"

for bin in docker psql; do
  if ! command -v "$bin" >/dev/null 2>&1; then
    echo "ERROR: '$bin' is not installed. See docs/database-verification-runbook.md for installation instructions."
    exit 1
  fi
done

cleanup() {
  echo "[pg-test] Tearing down disposable PostgreSQL container..."
  docker compose -f "$COMPOSE_FILE" down -v >/dev/null 2>&1 || true
}
trap cleanup EXIT

echo "[pg-test] Starting disposable PostgreSQL 15 container..."
docker compose -f "$COMPOSE_FILE" up -d --wait

echo "[pg-test] Applying Supabase role & auth shims..."
psql "$PG_URL" -v ON_ERROR_STOP=1 -f "${SCRIPT_DIR}/bootstrap-supabase-shims.sql"

echo "[pg-test] Applying migrations 0001..0005..."
for m in \
  "${REPO_ROOT}/supabase/migrations/0001_initial_v0.sql" \
  "${REPO_ROOT}/supabase/migrations/0002_stage4_srs_translator.sql" \
  "${REPO_ROOT}/supabase/migrations/0003_profile_pinned_medal.sql" \
  "${REPO_ROOT}/supabase/migrations/0004_profile_avatar.sql" \
  "${REPO_ROOT}/supabase/migrations/0005_multilingual_nlp_platform.sql"
do
  echo "  -> $(basename "$m")"
  psql "$PG_URL" -v ON_ERROR_STOP=1 -f "$m" >/dev/null
done

echo "[pg-test] Seeding deterministic test fixtures..."
psql "$PG_URL" -v ON_ERROR_STOP=1 -f "${SCRIPT_DIR}/seed-fixtures.sql"

echo "[pg-test] Running security verification suite..."
psql "$PG_URL" -v ON_ERROR_STOP=1 -f "${SCRIPT_DIR}/security-verification.sql"

echo "[pg-test] Running concurrency verification..."
PG_TEST_URL="$PG_URL" bash "${SCRIPT_DIR}/run-concurrency-test.sh"

echo "[pg-test] ALL ISOLATED POSTGRESQL SECURITY CHECKS PASSED."
