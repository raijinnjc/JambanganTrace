#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
if [[ -n "${JT_PG_BIN:-}" ]]; then
    export PATH="$JT_PG_BIN:$PATH"
elif command -v brew >/dev/null && [[ -x "$(brew --prefix postgresql@17)/bin/postgres" ]]; then
    export PATH="$(brew --prefix postgresql@17)/bin:$PATH"
fi
for tool in postgres initdb pg_ctl psql; do
    command -v "$tool" >/dev/null || { printf 'Perintah %s tidak tersedia. Sediakan PostgreSQL 17.\n' "$tool" >&2; exit 1; }
done
postgres --version | grep -Eq ' 17\.' || { printf 'PostgreSQL 17 diperlukan.\n' >&2; exit 1; }
root="$(pwd -P)"
mkdir -p .runtime/socket
port=55417
cluster="$root/.runtime/postgres17"
socket="$root/.runtime/socket"
if [[ ! -e "$cluster/PG_VERSION" ]]; then
    initdb --pgdata "$cluster" --locale=C --encoding=UTF8 --auth-local=peer --auth-host=scram-sha-256
fi
[[ "$(< "$cluster/PG_VERSION")" == 17 ]]
if ! pg_ctl status -D "$cluster" >/dev/null 2>&1; then
    pg_ctl -D "$cluster" -l "$root/.runtime/postgres.log" -o "-p $port -h 127.0.0.1 -k '$socket'" -w start
fi
python="$root/.venv/bin/python"
"$python" - <<'PY'
from pathlib import Path
from secrets import token_hex
from os import chmod
runtime = Path(".runtime")
secret = runtime / "db-secrets"
if not secret.exists():
    with secret.open("x") as handle:
        print(f"JT_OWNER_PASSWORD={token_hex(24)}", file=handle)
        print(f"JT_APP_PASSWORD={token_hex(24)}", file=handle)
        print(f"JT_TEST_PASSWORD={token_hex(24)}", file=handle)
        print(f"JT_SECRET_KEY={token_hex(32)}", file=handle)
    chmod(secret, 0o600)
PY
set -a
# shellcheck disable=SC1091
source .runtime/db-secrets
set +a
psql -X -q -v ON_ERROR_STOP=1 -h "$socket" -p "$port" -d postgres <<'SQL'
\getenv owner_secret JT_OWNER_PASSWORD
\getenv app_secret JT_APP_PASSWORD
\getenv test_secret JT_TEST_PASSWORD
SELECT format('CREATE ROLE jt_owner LOGIN PASSWORD %L', :'owner_secret')
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname='jt_owner') \gexec
SELECT format('CREATE ROLE jt_app LOGIN PASSWORD %L', :'app_secret')
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname='jt_app') \gexec
SELECT format('CREATE ROLE jt_test LOGIN CREATEDB PASSWORD %L', :'test_secret')
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname='jt_test') \gexec
SELECT format('CREATE DATABASE %I OWNER jt_owner', db)
FROM (VALUES ('jambangan_live'),('jambangan_history'),('jambangan_history_receipt'),('jambangan_history_usage')) seed(db)
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname=seed.db) \gexec
SQL
for ctx in live history history_receipt history_usage; do
    db="jambangan_$ctx"
    psql -X -q -v ON_ERROR_STOP=1 -h "$socket" -p "$port" -d "$db" <<'SQL'
REVOKE ALL ON DATABASE :DBNAME FROM PUBLIC;
GRANT CONNECT ON DATABASE :DBNAME TO jt_app;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO jt_app;
ALTER DEFAULT PRIVILEGES FOR ROLE jt_owner IN SCHEMA public GRANT SELECT, INSERT, UPDATE ON TABLES TO jt_app;
ALTER DEFAULT PRIVILEGES FOR ROLE jt_owner IN SCHEMA public GRANT USAGE ON SEQUENCES TO jt_app;
SQL
    for role in app owner; do
        secret_name="JT_$(printf '%s' "$role" | tr '[:lower:]' '[:upper:]')_PASSWORD"
        cat > ".runtime/$ctx.$role.env" <<ENV
JT_DB_HOST=127.0.0.1
JT_DB_PORT=$port
JT_DB_NAME=$db
JT_DB_USER=jt_$role
JT_DB_PASSWORD=${!secret_name}
JT_EVIDENCE_ROOT=private_evidence/$ctx
JT_SECRET_KEY=$JT_SECRET_KEY
ENV
    done
done
cat > .runtime/test.env <<ENV
JT_DB_HOST=127.0.0.1
JT_DB_PORT=$port
JT_DB_NAME=postgres
JT_DB_USER=jt_test
JT_DB_PASSWORD=$JT_TEST_PASSWORD
JT_SECRET_KEY=$JT_SECRET_KEY
ENV
printf 'Klaster demo lokal siap. Konfigurasi privat disimpan dalam .runtime/.\n'
