#!/usr/bin/env bash
# Prueba de concurrencia de TITA-254: N sesiones simultáneas intentan agendar
# el MISMO cupo sin forzar. Debe entrar exactamente una; las demás reciben
# CUPO_OCUPADO (índice único parcial) y la tabla queda con una sola cita activa.
# pgTAP corre en una sola transacción, por eso esto va aparte.
#
# Uso:  supabase/tests/agenda_concurrencia.sh        (tras `supabase db reset`)
# Variables: DB_URL (por defecto el Postgres local de `supabase start`),
#            SESIONES (por defecto 12),
#            PERMITIR_REMOTO=1 (necesario si DB_URL no apunta a 127.0.0.1 ni localhost).
# Deja datos de prueba ficticios: ejecutar solo en una base desechable.
set -euo pipefail

DB_URL="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
N="${SESIONES:-12}"

host="${DB_URL#*://}"; host="${host##*@}"; host="${host%%[/?]*}"
if [[ "$host" == \[* ]]; then host="${host%%]*}]"; else host="${host%%:*}"; fi
case "$host" in
  127.0.0.1|localhost) ;;
  *)
    if [ "${PERMITIR_REMOTO:-}" != "1" ]; then
      echo "ABORTADO: DB_URL apunta a '$host', que no es 127.0.0.1 ni localhost. Defina PERMITIR_REMOTO=1 solo si es una base desechable." >&2
      exit 1
    fi
    ;;
esac
RECEPCION='00000000-0000-4000-f254-000000000002'
psql_() { psql "$DB_URL" -v ON_ERROR_STOP=1 -q -t -A "$@"; }

# --- Datos de prueba (idempotente) -------------------------------------------
psql_ <<SQL
insert into auth.users (id, email) values ('$RECEPCION', 'recepcion.agenda.concurrencia@ejemplo.test')
  on conflict (id) do nothing;
insert into public.perfil_usuario (id, nombre, rol, area) values ('$RECEPCION', 'Recepción Agenda Prueba', 'recepcion', null)
  on conflict (id) do nothing;
insert into public.servicio (codigo, nombre, area, precio, tiempo_entrega, horas_estimadas)
  select 'TEST-CONC-ECO', 'Ecografía de prueba concurrencia', 'ECO', 20.00, 'RUTINA', 24
  where not exists (select 1 from public.servicio where codigo = 'TEST-CONC-ECO');
-- Horario de ECO todos los días (solo para la prueba; la base es desechable).
insert into public.agenda_horario (area, dia_semana, hora_inicio, hora_fin, duracion_min)
  select 'ECO', d, time '08:00', time '12:00', 30
  from generate_series(1, 7) d
  where not exists (select 1 from public.agenda_horario h where h.area = 'ECO' and h.dia_semana = d and h.activo);
SQL

# Fecha futura única por ejecución (un cupo limpio cada vez).
FECHA="$(psql_ -c "select (app.hoy() + 30 + (extract(epoch from now())::bigint % 3000)::int)::text")"

prologo="begin; set local role authenticated; set local request.jwt.claims = '{\"sub\":\"$RECEPCION\",\"role\":\"authenticated\"}';"

salida="$(mktemp -d)"
trap 'rm -rf "$salida"' EXIT

pids=()
for i in $(seq 1 "$N"); do
  (
    # Cada sesión corre en su propia transacción; un error de negocio sale por stderr.
    psql "$DB_URL" -q -t -A >"$salida/$i.out" 2>"$salida/$i.err" <<SQL || true
$prologo
select public.agendar_cita('ECO', date '$FECHA', time '08:00',
  (select id from public.servicio where codigo = 'TEST-CONC-ECO'),
  null, 'Paciente Rápido $i', '09900000$i')::text;
commit;
SQL
  ) &
  pids+=("$!")
done
for pid in "${pids[@]}"; do wait "$pid" || true; done

exitosas=0; ocupadas=0; otras=0
for i in $(seq 1 "$N"); do
  if [ -s "$salida/$i.out" ]; then
    exitosas=$((exitosas + 1))
  elif grep -q "CUPO_OCUPADO\|ya tiene una cita" "$salida/$i.err"; then
    ocupadas=$((ocupadas + 1))
  else
    otras=$((otras + 1)); echo "sesión $i: $(cat "$salida/$i.err")" >&2
  fi
done

activas="$(psql_ -c "select count(*) from public.cita where area = 'ECO' and fecha = date '$FECHA' and hora = time '08:00' and estado in ('AGENDADA','CONFIRMADA','LLEGO')")"

if [ "$exitosas" -ne 1 ] || [ "$activas" -ne 1 ] || [ "$otras" -ne 0 ] || [ "$ocupadas" -ne $((N - 1)) ]; then
  echo "FALLA: $exitosas exitosas, $ocupadas rechazadas por cupo ocupado, $otras con otro error, $activas citas activas en el cupo (esperado 1, $((N - 1)), 0, 1)" >&2
  exit 1
fi
echo "ok - $N sesiones sobre el mismo cupo: 1 cita, $((N - 1)) rechazadas con CUPO_OCUPADO"
