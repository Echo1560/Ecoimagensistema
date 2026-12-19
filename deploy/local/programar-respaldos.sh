#!/usr/bin/env bash
# Programa los respaldos con cron (Linux): diario 02:00, semanal domingo 03:00. Idempotente.
set -euo pipefail
cd "$(dirname "$0")"
dir="$(pwd)"
actual="$(crontab -l 2>/dev/null | grep -v 'ecoimagen-respaldo' || true)"
{
  [ -n "$actual" ] && echo "$actual"
  echo "0 2 * * * cd '$dir' && ./respaldar.sh diario >/dev/null 2>&1 # ecoimagen-respaldo"
  echo "0 3 * * 0 cd '$dir' && ./respaldar.sh semanal >/dev/null 2>&1 # ecoimagen-respaldo"
} | crontab -
echo "Respaldos programados (crontab -l para verlos). El resultado queda en respaldos/respaldo.log."
