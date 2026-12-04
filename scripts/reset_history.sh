#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
ctx="${1:-}"
confirm="${2:-}"
case "$ctx" in
    history|history_receipt|history_usage) ;;
    *) echo "Hanya basis data regresi history atau variannya dapat direset." >&2; exit 1 ;;
esac
name="jambangan_$ctx"
[[ "$confirm" == "$name" ]] || { printf 'Konfirmasi dengan nama: %s\n' "$name" >&2; exit 1; }
[[ -e .runtime/postgres17/PG_VERSION && -d .runtime/socket ]] || { echo "Klaster lokal proyek tidak ditemukan." >&2; exit 1; }
if [[ -n "${JT_PG_BIN:-}" ]]; then export PATH="$JT_PG_BIN:$PATH"; fi
command -v dropdb >/dev/null || { echo "dropdb tidak tersedia." >&2; exit 1; }
[[ -f ".runtime/$ctx.owner.env" ]] || { echo "Database regresi belum dipersiapkan." >&2; exit 1; }
# No --force: an active connection causes PostgreSQL to reject the reset.
dropdb -h "$PWD/.runtime/socket" -p 55417 "$name"
scripts/init_local_db.sh
set -a
# shellcheck disable=SC1090
source ".runtime/$ctx.owner.env"
set +a
.venv/bin/python manage.py migrate
if [[ "$ctx" == history ]]; then
    .venv/bin/python manage.py seed_demo history
else
    .venv/bin/python manage.py seed_demo history --variant "${ctx#history_}"
fi
