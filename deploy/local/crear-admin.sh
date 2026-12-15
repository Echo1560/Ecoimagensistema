#!/usr/bin/env bash
# Crea el primer usuario Admin (una sola vez, con la base vacía de usuarios).
set -euo pipefail
cd "$(dirname "$0")"
export MSYS_NO_PATHCONV=1  # Git Bash en Windows: no convertir rutas /scripts de los contenedores
AQUI="$(pwd -W 2>/dev/null || pwd)"
read -r -p "Correo del Admin: " ADMIN_EMAIL
read -r -p "Nombre completo: " ADMIN_NOMBRE
read -r -s -p "Clave (mínimo 10 caracteres): " ADMIN_CLAVE; echo
[ "${#ADMIN_CLAVE}" -ge 10 ] || { echo "La clave debe tener al menos 10 caracteres." >&2; exit 1; }
PGPASSWORD="$(grep '^POSTGRES_PASSWORD=' .env | cut -d= -f2-)"
export ADMIN_EMAIL ADMIN_NOMBRE ADMIN_CLAVE PGPASSWORD
docker compose run --rm -T --no-deps \
  -e ADMIN_EMAIL -e ADMIN_NOMBRE -e ADMIN_CLAVE -e PGPASSWORD \
  -v "$AQUI/scripts:/scripts:ro" --entrypoint sh migrar /scripts/crear-admin.sh
