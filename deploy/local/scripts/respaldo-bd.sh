#!/usr/bin/env bash
# Parte «base de datos» de respaldar/restaurar (M7-03). Corre en la imagen de Postgres.
#   respaldar : vuelca los DATOS de los esquemas de la aplicación a /trabajo/bd.dump
#   restaurar : vacía esos esquemas y carga /trabajo/bd.dump (los servicios deben estar detenidos)
# Solo se respaldan datos: el esquema lo crean las migraciones, igual que en una instalación nueva.
# Vault, pg_cron y pg_net no se respaldan: `migrar` los reconstruye desde .env.
set -euo pipefail
umask 077   # el volcado en claro no debe ser legible por otras cuentas
export PGHOST=db PGPORT=5432 PGDATABASE=postgres
ESQUEMAS=(public app auth storage supabase_migrations)
filtro=(); for e in "${ESQUEMAS[@]}"; do filtro+=(-n "$e"); done
lista="'public','app','auth','storage','supabase_migrations'"
pg() { psql -X -q -v ON_ERROR_STOP=1 -U supabase_admin "$@"; }

case "${1:-}" in
  respaldar)
    pg_dump -U supabase_admin --data-only --format=custom --no-owner "${filtro[@]}" -f /trabajo/bd.dump
    pg -At -c "select version from supabase_migrations.schema_migrations order by version" > /trabajo/migraciones.txt
    pg_restore -l /trabajo/bd.dump > /dev/null   # el volcado se puede leer
    echo "[respaldo-bd] Volcado listo ($(du -h /trabajo/bd.dump | cut -f1))."
    ;;
  restaurar)
    [ -f /trabajo/bd.dump ] && [ -f /trabajo/migraciones.txt ] || { echo "[restaurar-bd] No hay volcado en /trabajo." >&2; exit 1; }
    # El respaldo no puede traer migraciones que este paquete no conoce (sería de una versión más nueva).
    for v in $(cat /trabajo/migraciones.txt); do
      ls /migraciones/"${v}"_*.sql > /dev/null 2>&1 || { echo "[restaurar-bd] El respaldo tiene la migración $v, que este paquete no incluye. Use el paquete de la misma versión o más nuevo." >&2; exit 1; }
    done
    echo "[restaurar-bd] Vaciando tablas..."
    # replica: los triggers que prohíben borrar (auditoría) no deben impedir reemplazar los datos.
    pg <<SQL
set session_replication_role = replica;
do \$\$
declare t text;
begin
  for t in
    select format('%I.%I', schemaname, tablename) from pg_tables
    where schemaname in ($lista)
  loop
    execute 'truncate table ' || t || ' restart identity cascade';
  end loop;
end \$\$;
SQL
    echo "[restaurar-bd] Cargando datos..."
    pg_restore -U supabase_admin -d postgres --data-only --disable-triggers --no-owner --exit-on-error /trabajo/bd.dump
    echo "[restaurar-bd] Listo."
    ;;
  *) echo "Uso: respaldo-bd.sh respaldar|restaurar" >&2; exit 2 ;;
esac
