-- pgTAP — M5-05: test obligatorio del estado de resultados (RF-25, RNF-13,
-- RNF-03). Complementa 26_estado_resultados_test.sql con rangos que cruzan la
-- medianoche de Ecuador (y el cambio de año), centavos, anulaciones,
-- devoluciones en otro día que el cobro, extraordinarios y las cuatro
-- categorías. Criterio: los totales coinciden al centavo y la suma de los
-- días es igual al total del rango.
-- Jornadas de prueba: 2019-12-31, 2020-01-01 y 2020-01-02 (hora Ecuador, UTC−5).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(27);

-- ---------------------------------------------------------------------------
-- Datos de prueba (ficticios)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-f505-000000000001', 'admin.m505@ejemplo.test'),
  ('00000000-0000-4000-f505-000000000002', 'recepcion.m505@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area) values
  ('00000000-0000-4000-f505-000000000001', 'Admin M505 Prueba', 'admin', null),
  ('00000000-0000-4000-f505-000000000002', 'Recepción M505 Prueba', 'recepcion', null);
insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono, direccion) values
  ('PASAPORTE', 'M505TEST01', 'Marta', 'Medianoche Ficticia', 'F', date '1991-03-04', '0990000505', 'Calle Ficticia 505');
insert into public.servicio (codigo, nombre, area, precio, tiempo_entrega, horas_estimadas) values
  ('TEST-M505-A', 'Servicio de prueba 33.33', 'LAB', 33.33, 'RUTINA', 24),
  ('TEST-M505-B', 'Servicio de prueba 0.01',  'LAB',  0.01, 'RUTINA', 24),
  ('TEST-M505-C', 'Servicio de prueba 10.10', 'LAB', 10.10, 'RUTINA', 24),
  ('TEST-M505-D', 'Servicio de prueba 99.99', 'LAB', 99.99, 'RUTINA', 24),
  ('TEST-M505-E', 'Servicio de prueba 20.20', 'LAB', 20.20, 'RUTINA', 24);

create temp table t_m (n text primary key, r jsonb) on commit drop;
grant select, insert on t_m to authenticated;
create function pg_temp.orden(p_n text) returns bigint language sql
as $$ select (r ->> 'orden_id')::bigint from t_m where n = p_n $$;
create function pg_temp.como(p_uid text) returns void language sql
as $$ select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p_uid), true) $$;

-- Cobros reales por las RPC (admin):
--   A $33.33 efectivo, a las 23:59:59 del 31 → jornada del 31.
--   B $0.01 efectivo, a las 00:00:00 del 1 → jornada del 1 (límite exacto).
--   C $10.10 transferencia, a las 19:00 del 31 (= 00:00 UTC del 1) → jornada
--     del 31, aunque en UTC ya sea el 1.
--   D $99.99 efectivo, el 1; se anula la orden el 2 a las 00:30 → la
--     devolución resta el 2, no el 1.
--   E $20.20 cuyo pago se anula (corrección): no cuenta nunca.
set local role authenticated;
select pg_temp.como('00000000-0000-4000-f505-000000000001');
insert into t_m values ('caja', public.abrir_caja(10.00));
insert into t_m select v.n, public.crear_orden(
  (select id from public.paciente where identificacion = 'M505TEST01'),
  array[(select id from public.servicio where codigo = v.s)])
from (values ('A', 'TEST-M505-A'), ('B', 'TEST-M505-B'), ('C', 'TEST-M505-C'),
             ('D', 'TEST-M505-D'), ('E', 'TEST-M505-E')) v (n, s);
select public.registrar_pagos(pg_temp.orden('A'), '[{"metodo":"EFECTIVO","monto":"33.33"}]');
select public.registrar_pagos(pg_temp.orden('B'), '[{"metodo":"EFECTIVO","monto":"0.01"}]');
select public.registrar_pagos(pg_temp.orden('C'), '[{"metodo":"TRANSFERENCIA","monto":"10.10","referencia":"BCO-M505-1"}]');
select public.registrar_pagos(pg_temp.orden('D'), '[{"metodo":"EFECTIVO","monto":"99.99"}]');
select public.registrar_pagos(pg_temp.orden('E'), '[{"metodo":"EFECTIVO","monto":"20.20"}]');
select public.anular_orden(pg_temp.orden('D'), 'Paciente se retiró (prueba)');
reset role;

update public.pago set anulado_at = now(), anulado_por = '00000000-0000-4000-f505-000000000001',
                       motivo_anulacion = 'Pago mal registrado (prueba)'
 where orden_id = pg_temp.orden('E');
update public.pago set created_at = case o.n
    when 'A' then timestamptz '2019-12-31 23:59:59-05'
    when 'B' then timestamptz '2020-01-01 00:00:00-05'
    when 'C' then timestamptz '2019-12-31 19:00:00-05'
    when 'D' then timestamptz '2020-01-01 10:00:00-05'
    when 'E' then timestamptz '2019-12-31 12:00:00-05' end
  from t_m o where o.n <> 'caja' and pago.orden_id = (o.r ->> 'orden_id')::bigint;
update public.devolucion set created_at = timestamptz '2020-01-02 00:30:00-05'
 where orden_id = pg_temp.orden('D');

-- Egresos (las cuatro categorías, con centavos) y un anulado; extraordinarios
-- en efectivo y por transferencia y un anulado.
insert into public.egreso (categoria, concepto, monto, forma_pago, fecha_pago, sesion_id) values
  ('GASTOS_FIJOS',      'Alquiler M505 (ficticio)',  12.34, 'TRANSFERENCIA', date '2019-12-31', null),
  ('INSUMOS_REACTIVOS', 'Reactivos M505 (ficticio)',  0.66, 'TRANSFERENCIA', date '2019-12-31', null),
  ('MANTENIMIENTO',     'Arreglo M505 (ficticio)',    7.07, 'TRANSFERENCIA', date '2020-01-01', null),
  ('CAJA_CHICA',        'Agua M505 (ficticia)',       1.11, 'EFECTIVO',      date '2020-01-01',
                        (select (r ->> 'sesion_id')::bigint from t_m where n = 'caja'));
insert into public.egreso (categoria, concepto, monto, forma_pago, fecha_pago, anulado_at, anulado_por, motivo_anulacion) values
  ('MANTENIMIENTO', 'Duplicado M505 (ficticio)', 88.88, 'TRANSFERENCIA', date '2020-01-01',
   now(), '00000000-0000-4000-f505-000000000001', 'Registrado dos veces (prueba)');
insert into public.ingreso_extraordinario (concepto, monto, forma_pago, referencia, fecha) values
  ('Reciclaje M505 (ficticio)',  5.55, 'TRANSFERENCIA', 'BCO-M505-2', date '2019-12-31'),
  ('Donación M505 (ficticia)',   0.45, 'TRANSFERENCIA', 'BCO-M505-3', date '2020-01-01');
insert into public.ingreso_extraordinario (concepto, monto, forma_pago, referencia, fecha, anulado_at, anulado_por, motivo_anulacion) values
  ('Anulado M505 (ficticio)', 77.77, 'TRANSFERENCIA', 'BCO-M505-4', date '2019-12-31',
   now(), '00000000-0000-4000-f505-000000000001', 'Error (prueba)');

set local role authenticated;
select pg_temp.como('00000000-0000-4000-f505-000000000001');

create temp table t_d on commit drop as
  select d::date as d, public.estado_resultados(d::date, d::date) as r
  from generate_series(date '2019-12-31', date '2020-01-02', interval '1 day') d;
create temp table t_rango on commit drop as
  select public.estado_resultados(date '2019-12-31', date '2020-01-02') as r;
create temp table t_rango2 on commit drop as
  select public.estado_resultados(date '2019-12-31', date '2020-01-01') as r;

-- ---------------------------------------------------------------------------
-- Jornada del 31/12: A + C; extraordinario 5.55; egresos 12.34 + 0.66
-- ---------------------------------------------------------------------------
select is((select (r -> 'ingresos' ->> 'cobros')::numeric from t_d where d = '2019-12-31'), 43.43,
  '31/12: cobros = 33.33 (23:59:59) + 10.10 (19:00, ya 1/1 en UTC) = $43.43');
select is((select (r -> 'ingresos' ->> 'devoluciones')::numeric from t_d where d = '2019-12-31'), 0.00,
  '31/12: sin devoluciones');
select is((select (r -> 'ingresos' ->> 'extraordinarios')::numeric from t_d where d = '2019-12-31'), 5.55,
  '31/12: extraordinarios = $5.55 (sin el anulado de 77.77)');
select is(
  (select r -> 'egresos' from t_d where d = '2019-12-31'),
  '{"GASTOS_FIJOS": 12.34, "INSUMOS_REACTIVOS": 0.66, "MANTENIMIENTO": 0.00, "CAJA_CHICA": 0.00, "total": 13.00}'::jsonb,
  '31/12: egresos por categoría, las cuatro presentes, total $13.00'
);
select is((select r ->> 'utilidad_neta' from t_d where d = '2019-12-31'), '35.98',
  '31/12: utilidad = 43.43 + 5.55 − 13.00 = $35.98');
select is((select (r ->> 'cantidad_cobros')::int from t_d where d = '2019-12-31'), 2,
  '31/12: dos cobros (el pago anulado no cuenta)');

-- ---------------------------------------------------------------------------
-- Jornada del 1/1: B (00:00:00 exacto) + D; extraordinario 0.45; egresos 7.07 + 1.11
-- ---------------------------------------------------------------------------
select is((select (r -> 'ingresos' ->> 'cobros')::numeric from t_d where d = '2020-01-01'), 100.00,
  '1/1: cobros = 0.01 (00:00:00 exacto) + 99.99 = $100.00');
select is((select (r -> 'ingresos' ->> 'devoluciones')::numeric from t_d where d = '2020-01-01'), 0.00,
  '1/1: la devolución de la orden anulada NO resta aquí (se hizo el 2/1)');
select is(
  (select r -> 'egresos' from t_d where d = '2020-01-01'),
  '{"GASTOS_FIJOS": 0.00, "INSUMOS_REACTIVOS": 0.00, "MANTENIMIENTO": 7.07, "CAJA_CHICA": 1.11, "total": 8.18}'::jsonb,
  '1/1: egresos por categoría (sin el anulado de 88.88), total $8.18'
);
select is((select r ->> 'utilidad_neta' from t_d where d = '2020-01-01'), '92.27',
  '1/1: utilidad = 100.00 + 0.45 − 8.18 = $92.27');

-- ---------------------------------------------------------------------------
-- Jornada del 2/1: solo la devolución (pérdida del día)
-- ---------------------------------------------------------------------------
select is((select (r -> 'ingresos' ->> 'devoluciones')::numeric from t_d where d = '2020-01-02'), 99.99,
  '2/1: devolución de $99.99 hecha a las 00:30');
select is((select (r -> 'ingresos' ->> 'cobros')::numeric from t_d where d = '2020-01-02'), 0.00, '2/1: sin cobros');
select is((select r ->> 'utilidad_neta' from t_d where d = '2020-01-02'), '-99.99',
  '2/1: utilidad negativa = −$99.99');
select is((select (r ->> 'cantidad_devoluciones')::int from t_d where d = '2020-01-02'), 1, '2/1: una devolución');

-- ---------------------------------------------------------------------------
-- Rangos que cruzan la medianoche y el cambio de año
-- ---------------------------------------------------------------------------
select is((select (r -> 'ingresos' ->> 'cobros')::numeric from t_rango), 143.43, 'rango 31/12–2/1: cobros = $143.43');
select is((select (r -> 'ingresos' ->> 'devoluciones')::numeric from t_rango), 99.99, 'rango 31/12–2/1: devoluciones = $99.99');
select is((select (r -> 'ingresos' ->> 'extraordinarios')::numeric from t_rango), 6.00, 'rango 31/12–2/1: extraordinarios = $6.00');
select is((select (r -> 'ingresos' ->> 'total')::numeric from t_rango), 49.44, 'rango 31/12–2/1: ingresos = $49.44');
select is((select (r -> 'egresos' ->> 'total')::numeric from t_rango), 21.18, 'rango 31/12–2/1: egresos = $21.18');
select is((select r ->> 'utilidad_neta' from t_rango), '28.26', 'rango 31/12–2/1: utilidad neta = $28.26 exactos');
select is((select r ->> 'utilidad_neta' from t_rango2), '128.25',
  'rango 31/12–1/1 (sin el día de la devolución): utilidad = $128.25');
select is(
  (select sum((r ->> 'utilidad_neta')::numeric) from t_d),
  (select (r ->> 'utilidad_neta')::numeric from t_rango),
  'la suma de las utilidades diarias es igual a la del rango, al centavo'
);
select is(
  (select sum((r -> 'egresos' ->> 'total')::numeric) from t_d),
  (select (r -> 'egresos' ->> 'total')::numeric from t_rango),
  'la suma de los egresos diarios es igual a la del rango'
);
select is(
  (select (r -> 'ingresos' ->> 'total')::numeric from t_rango),
  (select (r -> 'ingresos' ->> 'cobros')::numeric - (r -> 'ingresos' ->> 'devoluciones')::numeric
          + (r -> 'ingresos' ->> 'extraordinarios')::numeric from t_rango),
  'ingresos = cobros − devoluciones + extraordinarios'
);
select is(
  (select (r -> 'egresos' ->> 'GASTOS_FIJOS')::numeric + (r -> 'egresos' ->> 'INSUMOS_REACTIVOS')::numeric
        + (r -> 'egresos' ->> 'MANTENIMIENTO')::numeric + (r -> 'egresos' ->> 'CAJA_CHICA')::numeric from t_rango),
  (select (r -> 'egresos' ->> 'total')::numeric from t_rango),
  'el total de egresos es la suma de las cuatro categorías'
);

-- Fuera de los movimientos: un día antes y uno después no traen nada.
select is((public.estado_resultados(date '2019-12-30', date '2019-12-30') ->> 'utilidad_neta')::numeric, 0.00,
  '30/12: sin movimientos');
select is((public.estado_resultados(date '2020-01-03', date '2020-01-03') ->> 'utilidad_neta')::numeric, 0.00,
  '3/1: sin movimientos');

select * from finish();
rollback;
