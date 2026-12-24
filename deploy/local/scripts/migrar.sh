#!/usr/bin/env bash
# Tarea `migrar` del Docker Compose (corre dentro de la imagen de Postgres):
#  1. aplica las migraciones pendientes de supabase/migrations (mismo registro que la CLI),
#  2. guarda en Vault la URL y los secretos de la limpieza de adjuntos y de las notificaciones,
#  3. quita a anon/authenticated el permiso de ejecutar cualquier net.http_* (pg_net),
#  4. con ECO_CARGAR_DEMO=1, carga supabase/seed.sql (SOLO pruebas: usuarios con clave pública).
# Es idempotente: se puede repetir en cada actualización.
set -euo pipefail

export PGHOST=db PGPORT=5432 PGDATABASE=postgres
pg() { psql -X -q -v ON_ERROR_STOP=1 -U postgres "$@"; }
pga() { psql -X -q -v ON_ERROR_STOP=1 -U supabase_admin; }

echo "[migrar] Aplicando migraciones..."
pg <<'SQL'
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (
  version text not null primary key,
  statements text[],
  name text
);
SQL

aplicadas=0
for f in /migraciones/*.sql; do
  base="$(basename "$f" .sql)"
  version="${base%%_*}"
  nombre="${base#*_}"
  ya="$(pg -At -c "select 1 from supabase_migrations.schema_migrations where version = '$version'")"
  if [ -n "$ya" ]; then continue; fi
  echo "[migrar]   $base"
  pg --single-transaction -f "$f" \
    -c "insert into supabase_migrations.schema_migrations (version, name) values ('$version', '$nombre')"
  aplicadas=$((aplicadas + 1))
done
echo "[migrar] Migraciones aplicadas ahora: $aplicadas."

echo "[migrar] Marcando la instalación como local (aviso de respaldos)..."
pg -c "insert into app.instalacion_respaldo (id, local) values (true, true) on conflict (id) do update set local = true"

echo "[migrar] Guardando secretos en Vault..."
LIMPIEZA_ADJUNTOS_URL="http://proxy:8000/functions/v1/limpiar-adjuntos" \
  bash /scripts-repo/sql-vault-limpieza.sh | pg
NOTIFICACIONES_URL="http://proxy:8000/functions/v1/enviar-notificaciones" \
  bash /scripts-repo/sql-vault-notificaciones.sh | pg

echo "[migrar] Ajustando permisos de pg_net..."
pga <<'SQL'
do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as fn
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'net' and p.proname like 'http\_%'
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.fn);
    execute format('grant execute on function %s to postgres', f.fn);
  end loop;
end $$;
SQL

if [ "${ECO_CARGAR_DEMO:-0}" = "1" ] && [ -z "$(pg -At -c 'select 1 from public.perfil_usuario limit 1')" ]; then
  echo "[migrar] ATENCIÓN: cargando datos de demostración (usuarios con clave pública Demo2026!)."
  pg -f /seed/seed.sql
  pg -f /seed/demo/parametros-lab.sql
  echo "[migrar] Cargando 3 meses de actividad ficticia (uno o dos minutos)..."
  pg -f /seed/demo/datos-3-meses.sql
fi
echo "[migrar] Listo."
