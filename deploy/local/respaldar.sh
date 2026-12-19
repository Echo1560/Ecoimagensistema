#!/usr/bin/env bash
# Respaldo cifrado de la base, los archivos de estudios y los certificados (M7-03).
# Uso: ./respaldar.sh [diario|semanal]     (por defecto: diario)
#   diario  -> respaldos/diario/   (se conservan 30 días)
#   semanal -> respaldos/semanal/  o la carpeta ECO_RESPALDO_SEMANAL de .env, p. ej. otro disco (se conservan 8)
# Guía: docs/respaldos.md. Falla (código 1) si el respaldo no quedó verificado.
set -euo pipefail
cd "$(dirname "$0")"
export MSYS_NO_PATHCONV=1
modo="${1:-diario}"
case "$modo" in diario|semanal) ;; *) echo "Uso: ./respaldar.sh [diario|semanal]" >&2; exit 2 ;; esac
[ -f .env ] || { echo "No existe .env: ejecute primero ./instalar.sh" >&2; exit 1; }
mkdir -p respaldos/.tmp
chmod 700 respaldos respaldos/.tmp 2>/dev/null || true   # el volcado en claro pasa por aquí
if [ "$(uname -s)" = Linux ]; then ECO_UID="$(id -u)"; ECO_GID="$(id -g)"; export ECO_UID ECO_GID; fi
log() { printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$1" | tee -a respaldos/respaldo.log; }

if ! grep -q '^ECO_RESPALDO_CLAVE=.' .env; then
  img="$(grep -m1 '&img-functions ' docker-compose.yml | awk '{print $NF}')"
  clave="$(docker run --rm --entrypoint openssl "$img" rand -hex 24 | tr -d '\r\n')"
  ( sed -i '/^ECO_RESPALDO_CLAVE=/d' .env; printf 'ECO_RESPALDO_CLAVE=%s\n' "$clave" >> .env )
  echo "Se creó la clave de cifrado de los respaldos en .env (ECO_RESPALDO_CLAVE)."
  echo "ANÓTELA en papel o guárdela fuera de este equipo: sin ella los respaldos no se pueden abrir."
fi

if docker compose run --rm -T respaldo-bd respaldar >> respaldos/respaldo.log 2>&1 \
   && docker compose run --rm -T respaldo "$modo" 2>&1 | tee -a respaldos/respaldo.log; then
  log "OK respaldo $modo"
else
  rm -rf respaldos/.tmp/* 2>/dev/null || true
  log "FALLO respaldo $modo (revise respaldos/respaldo.log)"
  exit 1
fi
