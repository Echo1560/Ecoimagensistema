#!/usr/bin/env bash
# Parte «base de datos» de respaldar/restaurar (M7-03). Corre en la imagen de Postgres.
#   respaldar : vuelca los DATOS de los esquemas de la aplicación a /trabajo/bd.dump
#   restaurar : vacía esos esquemas y carga /trabajo/bd.dump (los servicios deben estar detenidos)
#   registrar-inicio <diario|semanal>           : abre una corrida en public.respaldo_ejecucion e imprime su id
#   registrar-fin <id> <OK|FALLO> [bytes] [msg] : la cierra (TITA-251: alimenta el aviso de Inicio)
# Solo se respaldan datos: el esquema lo crean las migraciones, igual que en una instalación nueva.
# Vault, pg_cron y pg_net no se respaldan: `migrar` los reconstruye desde .env.
set -euo pipefail
umask 077   # el volcado en claro no debe ser legible por otras cuentas
export PGHOST=db PGPORT=5432 PGDATABASE=postgres
ESQUEMAS=(public app auth storage supabase_migrations)
filtro=(); for e in "${ESQUEMAS[@]}"; do filtro+=(-n "$e"); done
lista="'public','app','auth','storage','supabase_migrations'"
pg() { psql -X -q -v ON_ERROR_STOP=1 -U supabase_admin "$@"; }
# El registro de corridas usa el rol de permiso mínimo `respaldo_registro` (solo esa tabla).
reg() { { echo "set role respaldo_registro;"; cat; } | psql -X -q -At -v ON_ERROR_STOP=1 -U supabase_admin; }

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
  registrar-inicio)
    tipo="${2:-}"
    case "$tipo" in diario|semanal) ;; *) echo "Uso: respaldo-bd.sh registrar-inicio diario|semanal" >&2; exit 2 ;; esac
    # `set role` no imprime nada con -At; el id es la última línea.
    echo "insert into public.respaldo_ejecucion (tipo) values ('$tipo') returning id;" | reg | tail -n 1
    ;;
  registrar-fin)
    id="${2:-}"; res="${3:-}"; bytes="${4:-}"; msg="${5:-}"
    case "$id" in ''|*[!0-9]*) echo "Uso: respaldo-bd.sh registrar-fin <id> OK|FALLO [bytes] [mensaje]" >&2; exit 2 ;; esac
    case "$res" in OK|FALLO) ;; *) echo "Uso: respaldo-bd.sh registrar-fin <id> OK|FALLO [bytes] [mensaje]" >&2; exit 2 ;; esac
    case "$bytes" in ''|*[!0-9]*) bytes=null ;; esac
    msg="${msg//[^[:alnum:] .:,\/_-]/}"; msg="${msg:0:300}"   # solo caracteres seguros: va dentro de un literal SQL
    echo "update public.respaldo_ejecucion set resultado = '$res', fin = now(), tamano_bytes = $bytes, detalle = nullif('$msg', '') where id = $id and resultado = 'EN_CURSO';" | reg
    ;;
  *) echo "Uso: respaldo-bd.sh respaldar|restaurar|registrar-inicio|registrar-fin" >&2; exit 2 ;;
esac
