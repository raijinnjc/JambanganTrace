#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
ctx="${1:-live}"
case "$ctx" in live|history|history_receipt|history_usage) ;; *) echo "Konteks tidak sah." >&2; exit 1 ;; esac
[[ -r ".runtime/$ctx.app.env" ]] || { echo "Konfigurasi DB lokal belum tersedia." >&2; exit 1; }
set -a
# shellcheck disable=SC1090
source ".runtime/$ctx.app.env"
set +a
export JT_DEBUG=0
exec .venv/bin/python manage.py runserver 127.0.0.1:8017 --noreload --insecure
