#!/usr/bin/env bash
# Restaura un respaldo en esta instalación (M7-03). REEMPLAZA la base, los archivos y los certificados.
# Uso: ./restaurar.sh <archivo.tar.enc> [--si]
# En un servidor nuevo: copie el paquete (deploy/local, supabase/migrations, scripts), el respaldo y
# ejecute esto. Si no hay .env, se recupera del respaldo; la clave sale de ECO_RESPALDO_CLAVE (variable de entorno), de .env o se pide (no se admite por
# parámetro: quedaría en el historial y en la lista de procesos).
# Guía: docs/respaldos.md.
set -euo pipefail
cd "$(dirname "$0")"
export MSYS_NO_PATHCONV=1
AQUI="$(pwd -W 2>/dev/null || pwd)"

archivo=""; clave="${ECO_RESPALDO_CLAVE:-}"; si=0
umask 077
while [ $# -gt 0 ]; do
  case "$1" in
    --si) si=1; shift ;;
    -*) echo "Opción desconocida: $1" >&2; exit 2 ;;
    *) archivo="$1"; shift ;;
  esac
done
[ -n "$archivo" ] && [ -f "$archivo" ] || { echo "Uso: ./restaurar.sh <archivo.tar.enc> [--si]" >&2; exit 2; }
if [ -z "$clave" ] && [ -f .env ]; then clave="$(grep '^ECO_RESPALDO_CLAVE=' .env | cut -d= -f2- || true)"; fi
if [ -z "$clave" ]; then read -r -s -p "Clave de cifrado de los respaldos: " clave; echo; fi
export ECO_RESPALDO_CLAVE="$clave"

nombre="$(basename "$archivo")"
mkdir -p respaldos/restaurar respaldos/.tmp
chmod 700 respaldos respaldos/.tmp respaldos/restaurar 2>/dev/null || true
if [ "$(uname -s)" = Linux ]; then ECO_UID="$(id -u)"; ECO_GID="$(id -g)"; export ECO_UID ECO_GID; fi
cp -f "$archivo" respaldos/restaurar/"$nombre"
[ -f "$archivo.sha256" ] && cp -f "$archivo.sha256" respaldos/restaurar/"$nombre.sha256" || true
trap 'rm -rf respaldos/restaurar respaldos/.tmp/* 2>/dev/null || true' EXIT
img="$(grep -m1 '&img-functions ' docker-compose.yml | awk '{print $NF}')"

# Antes de tocar nada: la clave debe abrir el respaldo.
docker run --rm -e ECO_RESPALDO_CLAVE -v "$AQUI/scripts:/scripts:ro" -v "$AQUI/respaldos/restaurar:/r:ro"   --entrypoint sh "$img" /scripts/respaldo.sh comprobar "/r/$nombre"

if [ ! -f .env ]; then
  echo "No hay .env: se recupera del respaldo."
  docker run --rm -e ECO_RESPALDO_CLAVE -e ECO_UID -e ECO_GID -v "$AQUI/scripts:/scripts:ro" -v "$AQUI/respaldos/restaurar:/r:ro" -v "$AQUI:/destino" \
    --entrypoint sh "$img" /scripts/respaldo.sh extraer-env "/r/$nombre"
fi

if [ "$si" != 1 ]; then
  echo "Esto REEMPLAZA todos los datos de este servidor por los del respaldo $nombre."
  read -r -p "Escriba SI para continuar: " r; [ "$r" = "SI" ] || { echo "Cancelado."; exit 1; }
fi

./instalar.sh
docker compose stop proxy functions rest auth storage
docker compose run --rm -T restaurar-archivos restaurar "/respaldos/restaurar/$nombre"
docker compose run --rm -T respaldo-bd restaurar
docker compose up -d --remove-orphans --wait --wait-timeout 300
echo
echo "Restauración terminada. Compruebe con: bash verificar.sh"
