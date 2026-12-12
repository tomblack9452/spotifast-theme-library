#!/usr/bin/env bash
# Run the migration and RLS tests against a throwaway database on a local
# PostgreSQL (no Supabase or Docker needed).
#   PGHOST=/path/to/socket PGPORT=5432 PGUSER=postgres npm run test:db
set -euo pipefail
cd "$(dirname "$0")/.."
DB="spotifast_rls_test_$$"
createdb "$DB"
trap 'dropdb --if-exists "$DB"' EXIT
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f supabase/tests/supabase-stub.sql
for f in supabase/migrations/*.sql; do psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$f"; done
psql -q -v ON_ERROR_STOP=1 -d "$DB" -tA -f supabase/tests/rls.test.sql
