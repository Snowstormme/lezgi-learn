#!/usr/bin/env bash
set -euo pipefail

# Single-command runner for isolated PostgreSQL migration + RLS + RPC + concurrency tests.
# Supports either Docker Compose (postgres:15-alpine) OR local PostgreSQL (initdb/pg_ctl)
# using an ephemeral disposable cluster in /tmp (never connects to production/staging).

export PATH="/Library/PostgreSQL/18/bin:/opt/homebrew/opt/libpq/bin:/opt/homebrew/bin:$PATH"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
COMPOSE_FILE="${SCRIPT_DIR}/docker-compose.pg-test.yml"

MODE=""
TMPDIR_PG=""
PG_URL=""

if command -v docker >/dev/null 2>&1 && command -v psql >/dev/null 2>&1; then
  MODE="docker"
  PG_URL="postgresql://postgres:lezgi_test_password@127.0.0.1:55432/lezgi_test"
elif command -v initdb >/dev/null 2>&1 && command -v pg_ctl >/dev/null 2>&1 && command -v psql >/dev/null 2>&1; then
  MODE="local-pg"
  PG_URL="postgresql://postgres@127.0.0.1:55432/lezgi_test"
else
  echo "ERROR: Neither (docker + psql) nor local (initdb + pg_ctl + psql) is available."
  echo "See docs/database-verification-runbook.md for installation instructions."
  exit 1
fi

cleanup() {
  if [[ "$MODE" == "docker" ]]; then
    echo "[pg-test] Tearing down disposable PostgreSQL Docker container..."
    docker compose -f "$COMPOSE_FILE" down -v >/dev/null 2>&1 || true
  elif [[ "$MODE" == "local-pg" && -n "$TMPDIR_PG" ]]; then
    echo "[pg-test] Stopping and deleting disposable local PostgreSQL cluster..."
    pg_ctl -D "$TMPDIR_PG/data" -m immediate stop >/dev/null 2>&1 || true
    rm -rf "$TMPDIR_PG"
  fi
}
trap cleanup EXIT

if [[ "$MODE" == "docker" ]]; then
  echo "[pg-test] Starting disposable PostgreSQL 15 container (Docker)..."
  docker compose -f "$COMPOSE_FILE" up -d --wait
else
  TMPDIR_PG=$(mktemp -d /tmp/lezgi-pg-isolated.XXXXXX)
  mkdir -p "$TMPDIR_PG/sock"
  echo "[pg-test] Initializing disposable isolated local PostgreSQL cluster in $TMPDIR_PG..."
  initdb -D "$TMPDIR_PG/data" -U postgres --auth=trust --locale=en_US.UTF-8 --encoding=UTF8 >/dev/null 2>&1 \
    || initdb -D "$TMPDIR_PG/data" -U postgres --auth=trust --locale=C.UTF-8 --encoding=UTF8 >/dev/null
  pg_ctl -D "$TMPDIR_PG/data" -l "$TMPDIR_PG/pg.log" -o "-h 127.0.0.1 -p 55432 -k $TMPDIR_PG/sock" start >/dev/null
  createdb -h 127.0.0.1 -p 55432 -U postgres lezgi_test
fi

echo "[pg-test] PostgreSQL version:"
psql "$PG_URL" -v ON_ERROR_STOP=1 -tAc "SELECT version();"

echo "[pg-test] Applying Supabase role & auth shims..."
psql "$PG_URL" -v ON_ERROR_STOP=1 -q -f "${SCRIPT_DIR}/bootstrap-supabase-shims.sql"

echo "[pg-test] Applying migrations 0001..0006..."
for m in \
  "${REPO_ROOT}/supabase/migrations/0001_initial_v0.sql" \
  "${REPO_ROOT}/supabase/migrations/0002_stage4_srs_translator.sql" \
  "${REPO_ROOT}/supabase/migrations/0003_profile_pinned_medal.sql" \
  "${REPO_ROOT}/supabase/migrations/0004_profile_avatar.sql" \
  "${REPO_ROOT}/supabase/migrations/0005_multilingual_nlp_platform.sql" \
  "${REPO_ROOT}/supabase/migrations/0006_unicode_normalization_fix.sql"
do
  echo "  -> $(basename "$m")"
  psql "$PG_URL" -v ON_ERROR_STOP=1 -q -f "$m" 2>/dev/null
done

echo "[pg-test] Verifying SQL normalize_lezgi_answer NFC & context-aware palochka parity (0006)..."
psql "$PG_URL" -v ON_ERROR_STOP=1 -q <<'SQL'
do $$
begin
  if public.normalize_lezgi_answer('К1ВАЛ') <> 'кӀвал' then
    raise exception 'FAIL [0006]: expected canonical U+04C0 кӀвал, got %', public.normalize_lezgi_answer('К1ВАЛ');
  end if;
  if public.normalize_lezgi_answer('10') <> '10' then
    raise exception 'FAIL [0006]: numeric 10 was corrupted to %', public.normalize_lezgi_answer('10');
  end if;
  if public.normalize_lezgi_answer('Hello') <> 'hello' then
    raise exception 'FAIL [0006]: English Hello was corrupted to %', public.normalize_lezgi_answer('Hello');
  end if;
  if public.normalize_lezgi_answer(normalize('йиф', NFD)) <> 'йиф' then
    raise exception 'FAIL [0006]: NFD йиф failed NFC normalization: %', public.normalize_lezgi_answer(normalize('йиф', NFD));
  end if;
  raise notice 'PASS [0006]: SQL normalize_lezgi_answer NFC + context-aware palochka parity verified';
end $$;
SQL

echo "[pg-test] Seeding deterministic test fixtures..."
psql "$PG_URL" -v ON_ERROR_STOP=1 -q -f "${SCRIPT_DIR}/seed-fixtures.sql"

echo "[pg-test] Running security verification suite..."
psql "$PG_URL" -v ON_ERROR_STOP=1 -f "${SCRIPT_DIR}/security-verification.sql"

echo "[pg-test] Running concurrency verification..."
PG_TEST_URL="$PG_URL" bash "${SCRIPT_DIR}/run-concurrency-test.sh"

echo "[pg-test] ALL ISOLATED POSTGRESQL SECURITY CHECKS PASSED."
