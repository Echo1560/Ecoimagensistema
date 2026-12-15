#!/usr/bin/env bash
# Comprobaciones de seguridad y de funcionamiento del servidor instalado
# (también valida la configuración sin arrancar nada: --estatico).
# Falla (código 1) si algo no cumple.
set -uo pipefail
cd "$(dirname "$0")" || exit
export MSYS_NO_PATHCONV=1
fallos=0
ok()  { echo "  OK    $1"; }
mal() { echo "  FALLA $1"; fallos=$((fallos + 1)); }

echo "Configuración:"
esquemas="$(docker compose config 2>/dev/null | grep -E 'PGRST_DB_SCHEMAS:' | head -1 | sed 's/.*PGRST_DB_SCHEMAS: *//; s/"//g')"
if [ -z "$esquemas" ]; then mal "no encontré PGRST_DB_SCHEMAS"
elif echo ",$esquemas," | grep -Eq ',(net|auth|storage|vault|extensions|cron|pgsodium|app|supabase_migrations),'; then mal "PGRST_DB_SCHEMAS expone un esquema interno: $esquemas"
else ok "PGRST_DB_SCHEMAS = $esquemas (sin esquemas internos)"; fi
if docker compose config 2>/dev/null | grep -Eq '^\s+- *"?(published: )?5432|published: "?5432'; then mal "Postgres está publicado en la red"; else ok "Postgres no se publica en la red"; fi

[ "${1:-}" = "--estatico" ] && { [ "$fallos" -eq 0 ] && exit 0 || exit 1; }

echo "Base de datos:"
psqlc() { docker compose exec -T db psql -U postgres -At -c "$1" 2>/dev/null; }
r="$(psqlc "select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'net' and p.proname in ('http_get','http_post') and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('public'::name, p.oid, 'execute'))" | tr -d '[:space:]')"
[ "$r" = "0" ] && ok "anon y authenticated no pueden ejecutar net.http_*" || mal "anon/authenticated pueden ejecutar net.http_* ($r)"
r="$(psqlc "select count(*) from cron.job where jobname in ('limpiar-adjuntos-huerfanos','enviar-notificaciones')" | tr -d '[:space:]')"
[ "$r" = "2" ] && ok "tareas de pg_cron programadas" || mal "faltan tareas de pg_cron"
r="$(psqlc "select count(*) from vault.secrets where name in ('limpieza_adjuntos_url','limpieza_adjuntos_secreto','notificaciones_url','notificaciones_secreto')" | tr -d '[:space:]')"
[ "$r" = "4" ] && ok "secretos de Vault cargados y descifrables" || mal "faltan secretos de Vault"
r="$(psqlc "select count(*) from vault.decrypted_secrets where name like 'limpieza%' and decrypted_secret is not null" | tr -d '[:space:]')"
[ "$r" = "2" ] || mal "Vault no puede descifrar (¿se perdió el volumen db-config?)"

echo "Limpieza de adjuntos (pg_cron -> pg_net -> Edge Function):"
id="$(psqlc "select app.solicitar_limpieza_adjuntos()" | tr -d '[:space:]')"
sleep 4
r="$(psqlc "select status_code from net._http_response where id = ${id:-0}" | tr -d '[:space:]')"
[ "$r" = "200" ] && ok "la función respondió 200" || mal "la función respondió '$r' (esperado 200)"

[ "$fallos" -eq 0 ] && { echo "Todo en orden."; exit 0; }
echo "$fallos comprobación(es) fallaron."; exit 1
