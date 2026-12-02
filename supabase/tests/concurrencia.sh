#!/usr/bin/env bash
# Prueba de concurrencia de M1-10: N sesiones simultáneas crean una orden y la
# cobran. Los códigos de orden, los turnos del área y los recibos deben salir
# sin duplicados y sin saltos, y ninguna sesión debe fallar (ni deadlock).
# pgTAP corre en una sola transacción, por eso esto va aparte.
#
# Uso:  supabase/tests/concurrencia.sh        (tras `supabase db reset`)
# Variables: DB_URL (por defecto el Postgres local de `supabase start`),
#            SESIONES (por defecto 20).
# Deja datos de prueba ficticios en la base: ejecutar solo en una base
# desechable (local o CI), nunca en la nube.
set -euo pipefail

DB_URL="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
N="${SESIONES:-20}"
RECEPCION='00000000-0000-4000-f000-000000000002'
psql_() { psql "$DB_URL" -v ON_ERROR_STOP=1 -q -t -A "$@"; }

# --- Datos de prueba (idempotente) -------------------------------------------
psql_ <<SQL
insert into auth.users (id, email) values ('$RECEPCION', 'recepcion.concurrencia@ejemplo.test')
  on conflict (id) do nothing;
insert into public.perfil_usuario (id, nombre, rol, area) values ('$RECEPCION', 'Recepción Concurrencia Prueba', 'recepcion', null)
  on conflict (id) do nothing;
insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono)
  select 'PASAPORTE', 'CONC0001', 'Rosa', 'Concurrencia Ficticia', 'F', date '1991-02-03', '0990000301'
  where not exists (select 1 from public.paciente where identificacion = 'CONC0001');
insert into public.servicio (codigo, nombre, area, precio, tiempo_entrega, horas_estimadas)
  select 'TEST-CONC-10', 'Servicio de prueba concurrencia', 'LAB', 10.00, 'RUTINA', 24
  where not exists (select 1 from public.servicio where codigo = 'TEST-CONC-10');
SQL

# Prólogo común de cada sesión: rol authenticated con el JWT de la recepcionista.
prologo="begin; set local role authenticated; set local request.jwt.claims = '{\"sub\":\"$RECEPCION\",\"role\":\"authenticated\"}';"

# La caja se abre una vez (una sesión por cajero y día); si ya estaba abierta, sigue.
psql_ -c "$prologo select case when public.caja_actual() is null then public.abrir_caja(0)::text end; commit;" >/dev/null

salida="$(mktemp -d)"
trap 'rm -rf "$salida"' EXIT

for i in $(seq 1 "$N"); do
  (
    psql_ >"$salida/$i.out" 2>"$salida/$i.err" <<SQL
$prologo
select public.crear_orden(
  (select id from public.paciente where identificacion = 'CONC0001'),
  array[(select id from public.servicio where codigo = 'TEST-CONC-10')])::text as r \gset
select public.registrar_pagos((:'r'::jsonb ->> 'orden_id')::bigint,
  '[{"metodo":"EFECTIVO","monto":"10.00"}]')::text as c \gset
select substr(:'r'::jsonb ->> 'codigo', 5) || '|' || substr(:'c'::jsonb -> 'recibo' ->> 'numero', 5)
  || '|' || (:'r'::jsonb -> 'turnos' -> 0 ->> 'numero');
commit;
SQL
  ) &
done
wait

fallos=0
for i in $(seq 1 "$N"); do
  if [ ! -s "$salida/$i.out" ]; then
    echo "FALLA: la sesión $i no devolvió resultado: $(cat "$salida/$i.err")" >&2
    fallos=$((fallos + 1))
  fi
done
[ "$fallos" -eq 0 ] || { echo "$fallos sesiones fallaron" >&2; exit 1; }

# Cada columna (orden, recibo, turno) debe ser N valores distintos y consecutivos.
verificar() {
  local nombre="$1" col="$2" valores
  valores="$(cat "$salida"/*.out | cut -d'|' -f"$col" | sed 's/^0*//' | sort -n)"
  local distintos minimo maximo
  distintos="$(printf '%s\n' "$valores" | sort -un | wc -l)"
  minimo="$(printf '%s\n' "$valores" | head -n1)"
  maximo="$(printf '%s\n' "$valores" | tail -n1)"
  if [ "$distintos" -ne "$N" ] || [ $((maximo - minimo + 1)) -ne "$N" ]; then
    echo "FALLA ($nombre): $distintos distintos de $N, rango $minimo..$maximo" >&2
    return 1
  fi
  echo "ok - $nombre: $N distintos y consecutivos ($minimo..$maximo)"
}
verificar 'códigos de orden' 1
verificar 'números de recibo' 2
verificar 'turnos LAB' 3
