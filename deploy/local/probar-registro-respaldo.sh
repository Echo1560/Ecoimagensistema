#!/usr/bin/env bash
# Prueba (sin Docker ni base) del registro de corridas de respaldo (TITA-251).
# Simula `docker` y `psql` para comprobar que respaldar.sh abre una corrida y la
# cierra con OK (y tamaño) o con FALLO, y que respaldo-bd.sh arma el SQL con el
# rol de permiso mínimo. Uso: bash deploy/local/probar-registro-respaldo.sh
set -euo pipefail
aqui="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
fallos=0
ok()  { echo "  ok    $1"; }
mal() { echo "  FALLO $1"; fallos=$((fallos + 1)); }

# --- 1. respaldar.sh con un `docker` simulado -------------------------------
mkdir -p "$tmp/bin" "$tmp/paquete"
cp "$aqui/respaldar.sh" "$tmp/paquete/"
echo 'ECO_RESPALDO_CLAVE=prueba' > "$tmp/paquete/.env"
cat > "$tmp/bin/docker" <<'DOCKER'
#!/usr/bin/env bash
# docker compose run --rm -T <servicio> <args...>
shift 4
servicio="$1"; shift
echo "$servicio $*" >> "$LLAMADAS"
case "$servicio $1" in
  "respaldo-bd registrar-inicio") echo 42 ;;
  "respaldo-bd respaldar") [ "${FALLA:-}" = bd ] && { echo "pg_dump: error" >&2; exit 1; } || true ;;
  "respaldo diario"|"respaldo semanal")
    [ "${FALLA:-}" = archivos ] && { echo "[respaldo] sin espacio" >&2; exit 1; }
    echo "[respaldo] Creado x (1M)."; echo "[respaldo] bytes=2048" ;;
esac
exit 0
DOCKER
chmod +x "$tmp/bin/docker"
correr() { # <FALLA> <modo>
  : > "$tmp/llamadas"
  ( cd "$tmp/paquete" && PATH="$tmp/bin:$PATH" LLAMADAS="$tmp/llamadas" FALLA="$1" bash respaldar.sh "$2" > /dev/null 2>&1 )
}

echo "respaldar.sh"
if correr "" diario; then ok "respaldo correcto termina con 0"; else mal "respaldo correcto debía terminar con 0"; fi
grep -qx 'respaldo-bd registrar-inicio diario' "$tmp/llamadas" && ok "abre la corrida (diario)" || mal "no abrió la corrida"
grep -qx 'respaldo-bd registrar-fin 42 OK 2048' "$tmp/llamadas" && ok "la cierra con OK y el tamaño" || mal "no cerró con OK y tamaño"

if correr archivos semanal; then mal "un fallo del respaldo debía terminar con 1"; else ok "fallo de archivos termina con 1"; fi
grep -q '^respaldo-bd registrar-fin 42 FALLO' "$tmp/llamadas" && ok "fallo de archivos: queda FALLO" || mal "fallo de archivos: no quedó FALLO"
grep -qx 'respaldo-bd registrar-inicio semanal' "$tmp/llamadas" && ok "abre la corrida (semanal)" || mal "no abrió la corrida semanal"

if correr bd diario; then mal "un fallo del volcado debía terminar con 1"; else ok "fallo del volcado termina con 1"; fi
grep -q '^respaldo-bd registrar-fin 42 FALLO' "$tmp/llamadas" && ok "fallo del volcado: queda FALLO" || mal "fallo del volcado: no quedó FALLO"
if grep -q 'registrar-fin 42 OK' "$tmp/llamadas"; then mal "un fallo no debe registrarse como OK"; else ok "un fallo nunca queda como OK"; fi
grep -q 'FALLO respaldo diario' "$tmp/paquete/respaldos/respaldo.log" && ok "el log de texto sigue registrando el fallo" || mal "el log de texto no registró el fallo"

# --- 2. respaldo-bd.sh con un `psql` simulado ------------------------------
cat > "$tmp/bin/psql" <<'PSQL'
#!/usr/bin/env bash
cat >> "$SQL_RECIBIDO"
echo 7
PSQL
chmod +x "$tmp/bin/psql"
bd() { PATH="$tmp/bin:$PATH" SQL_RECIBIDO="$tmp/sql" bash "$aqui/scripts/respaldo-bd.sh" "$@"; }

echo "respaldo-bd.sh"
: > "$tmp/sql"
id="$(bd registrar-inicio diario)"
[ "$id" = 7 ] && ok "registrar-inicio devuelve el id" || mal "registrar-inicio devolvió '$id'"
grep -q '^set role respaldo_registro;' "$tmp/sql" && ok "usa el rol de permiso mínimo" || mal "no usa el rol de permiso mínimo"
grep -q "insert into public.respaldo_ejecucion (tipo) values ('diario')" "$tmp/sql" && ok "inserta la corrida" || mal "no inserta la corrida"
: > "$tmp/sql"
bd registrar-fin 7 FALLO "" "disco lleno'; drop table x; -- ver respaldos/respaldo.log" > /dev/null
grep -q "resultado = 'FALLO'" "$tmp/sql" && ok "cierra con FALLO" || mal "no cerró con FALLO"
grep -q "tamano_bytes = null" "$tmp/sql" && ok "sin tamaño: null" || mal "tamaño sin null"
grep -q "nullif('disco lleno drop table x -- ver respaldos/respaldo.log', '')" "$tmp/sql" && ok "el mensaje no puede cerrar el literal SQL" || mal "el mensaje se coló en el SQL"
if bd registrar-fin "7; drop" OK > /dev/null 2>&1; then mal "id no numérico debía rechazarse"; else ok "rechaza un id no numérico"; fi
if bd registrar-inicio mensual > /dev/null 2>&1; then mal "tipo inválido debía rechazarse"; else ok "rechaza un tipo inválido"; fi

if [ "$fallos" -eq 0 ]; then echo "Todo bien."; else echo "$fallos comprobaciones fallaron."; exit 1; fi
