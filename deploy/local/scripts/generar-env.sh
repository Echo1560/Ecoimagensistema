#!/bin/sh
# Genera deploy/local/.env con secretos nuevos. Corre dentro de la imagen de
# Edge Runtime (trae openssl), así no hace falta instalar nada en el PC del centro.
# Uso: generar-env.sh <host> <origen> <puerto_http> <puerto_https>
# No sobrescribe un .env existente (los secretos no deben cambiar entre actualizaciones).
set -eu
host="$1"; origen="$2"; p_http="$3"; p_https="$4"
destino=/destino/.env
if [ -f "$destino" ]; then echo "[env] Ya existe .env: se conserva."; exit 0; fi

hex() { openssl rand -hex "$1"; }
b64url() { openssl base64 -A | tr '+/' '-_' | tr -d '='; }
jwt() { # $1 = rol
  h="$(printf '{"alg":"HS256","typ":"JWT"}' | b64url)"
  p="$(printf '{"role":"%s","iss":"ecoimagen","iat":1700000000,"exp":4852000000}' "$1" | b64url)"
  s="$(printf '%s.%s' "$h" "$p" | openssl dgst -sha256 -hmac "$JWT_SECRET" -binary | b64url)"
  printf '%s.%s.%s' "$h" "$p" "$s"
}
JWT_SECRET="$(hex 32)"
umask 077
cat > "$destino" <<ENV
# Generado por instalar. CONTIENE SECRETOS: no lo copie a correos ni al repositorio.
# Guarde una copia en un lugar seguro: sin ella no se pueden recuperar los respaldos cifrados.
ECO_HOST=$host
ECO_ORIGEN=$origen
ECO_PUERTO_HTTP=$p_http
ECO_PUERTO_HTTPS=$p_https
POSTGRES_PASSWORD=$(hex 24)
JWT_SECRET=$JWT_SECRET
ANON_KEY=$(jwt anon)
SERVICE_ROLE_KEY=$(jwt service_role)
LIMPIEZA_ADJUNTOS_SECRETO=$(hex 32)
NOTIFICACIONES_SECRETO=$(hex 32)
# Clave que cifra los respaldos (docs/respaldos.md). ANÓTELA fuera del servidor: sin ella no se abren.
ECO_RESPALDO_CLAVE=$(hex 24)
# Carpeta de la copia semanal (opcional, p. ej. otro disco: D:/Respaldos o /mnt/disco2/ecoimagen). Por defecto ./respaldos/semanal
# ECO_RESPALDO_SEMANAL=
# Correo (opcional; ver docs/notificaciones.md). Sin esto los avisos quedan NO_CONFIGURADA.
CORREO_PROVEEDOR=resend
CORREO_API_KEY=
CORREO_REMITENTE=
ENV
echo "[env] Secretos generados."
