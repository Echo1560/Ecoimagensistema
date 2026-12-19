#!/usr/bin/env bash
# Instala o actualiza el sistema en este servidor (Linux/macOS/Git Bash).
# Uso: ./instalar.sh [--host <IP o nombre>] [--puerto-https 443] [--puerto-http 80] [--demo]
# Requisitos: Docker con Compose v2. No necesita internet si existe imagenes.tar.
set -euo pipefail
cd "$(dirname "$0")"
export MSYS_NO_PATHCONV=1  # Git Bash en Windows: no convertir rutas /scripts de los contenedores
AQUI="$(pwd -W 2>/dev/null || pwd)"

host=""; p_https=443; p_http=80; demo=0
while [ $# -gt 0 ]; do
  case "$1" in
    --host) host="$2"; shift 2 ;;
    --puerto-https) p_https="$2"; shift 2 ;;
    --puerto-http) p_http="$2"; shift 2 ;;
    --demo) demo=1; shift ;;
    *) echo "Opción desconocida: $1" >&2; exit 2 ;;
  esac
done

docker compose version >/dev/null 2>&1 || { echo "Docker con Compose v2 no está instalado o no está en marcha." >&2; exit 1; }
[ -f frontend/index.html ] && [ -d funciones ] || { echo "Falta el paquete compilado (frontend/ y funciones/). Ejecute en una máquina con internet: node deploy/local/preparar-paquete.mjs" >&2; exit 1; }

if [ -f imagenes.tar ]; then
  echo "Cargando imágenes de Docker desde imagenes.tar (sin internet)..."
  docker load -i imagenes.tar
fi

if [ ! -f .env ]; then
  if [ -z "$host" ]; then
    host="$(hostname -I 2>/dev/null | awk '{print $1}')"
    [ -n "$host" ] || { echo "No pude detectar la IP del servidor. Use --host <IP>." >&2; exit 1; }
    echo "IP detectada: $host (use --host para cambiarla)."
  fi
  [[ "$host" =~ ^[A-Za-z0-9.-]+$ ]] || { echo "--host solo admite letras, números, '.' y '-'." >&2; exit 1; }
  origen="https://$host"; [ "$p_https" = 443 ] || origen="$origen:$p_https"
  img="$(grep -m1 '&img-functions ' docker-compose.yml | awk '{print $NF}')"
  docker run --rm -v "$AQUI/scripts:/scripts:ro" -v "$AQUI:/destino" --entrypoint sh "$img" \
    /scripts/generar-env.sh "$host" "$origen" "$p_http" "$p_https"
  chmod 600 .env 2>/dev/null || true
else
  echo ".env existente: se conservan los secretos y la dirección ($(grep '^ECO_ORIGEN=' .env | cut -d= -f2-))."
fi

[ "$demo" = 1 ] && export ECO_CARGAR_DEMO=1
docker compose up -d --remove-orphans --wait --wait-timeout 300
# Caddy genera la CA unos segundos después de arrancar: esperar a root.crt (máx. 60 s).
CA_RUTA=/data/caddy/pki/authorities/local/root.crt
huella=""
for _ in $(seq 1 30); do
  huella="$(docker compose exec -T proxy sha256sum "$CA_RUTA" 2>/dev/null | awk '{print $1}' || true)"
  [[ "$huella" =~ ^[0-9a-f]{64}$ ]] && break
  huella=""; sleep 2
done
if [ -n "$huella" ]; then
  linea_huella="Huella SHA-256 del certificado raíz (compárela en CADA PC con: sha256sum ca.crt / certutil -hashfile ca.crt SHA256):
  $huella"
else
  linea_huella="AVISO: la CA aún no estaba lista tras 60 s; la instalación NO falló. Obtenga la huella en unos minutos con:
  docker compose exec proxy sha256sum $CA_RUTA
y compárela en CADA PC con: sha256sum ca.crt / certutil -hashfile ca.crt SHA256"
fi
origen="$(grep '^ECO_ORIGEN=' .env | cut -d= -f2-)"
cat <<MSG

Listo. Abra $origen desde cualquier PC de la red.
1) Instale el certificado en cada PC: http://$(grep "^ECO_HOST=" .env | cut -d= -f2-):$(grep "^ECO_PUERTO_HTTP=" .env | cut -d= -f2-)/ca.crt (ver docs/instalacion-local.md).
2) Cree el primer Admin: ./crear-admin.sh
3) Respaldos: ./programar-respaldos.sh y anote ECO_RESPALDO_CLAVE de .env fuera del servidor (docs/respaldos.md).

$linea_huella
MSG
