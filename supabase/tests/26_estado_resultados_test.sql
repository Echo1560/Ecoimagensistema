-- pgTAP — M5-02: estado de resultados en base a caja y reporte de costo de
-- consumo (RF-25, P-26, P-27). Cubre los dos criterios de aceptación
-- (utilidad neta $310.00; el consumo de inventario no es gasto), el corte de
-- jornada en hora Ecuador, los anulados, los roles y el costo con vigencia.
-- Los movimientos se mueven a marzo de 2020 para no mezclarse con el seed.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(38);

-- ---------------------------------------------------------------------------
-- Estructura y permisos
-- ---------------------------------------------------------------------------
select has_table('public', 'costo_insumo', 'existe costo_insumo');
select col_type_is('public', 'costo_insumo', 'costo_unitario', 'numeric(12,4)', 'costo unitario en NUMERIC(12,4)');
select ok((select relrowsecurity from pg_class where oid = 'public.costo_insumo'::regclass), 'costo_insumo tiene RLS');
select is_empty(
  $$ select policyname from pg_policies where schemaname = 'public' and tablename = 'costo_insumo' and cmd <> 'SELECT' $$,
  'costo_insumo: solo política SELECT'
);
select is_empty(
  $$ select p from unnest(array['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) p
     where has_table_privilege('authenticated', 'public.costo_insumo', p) or has_table_privilege('anon', 'public.costo_insumo', p) $$,
  'authenticated y anon no escriben costo_insumo'
);
select ok(
  exists (select 1 from pg_trigger where tgname = 'costo_insumo_auditar')
  and exists (select 1 from pg_trigger where tgname = 'costo_insumo_sin_delete')
  and exists (select 1 from pg_trigger where tgname = 'costo_insumo_sin_update'),
  'costo_insumo: auditada, sin DELETE y sin UPDATE (solo-agregar)'
);
select is(
  (select bool_and(prosecdef and provolatile = 'v') from pg_proc
   where oid in ('public.estado_resultados(date, date)'::regprocedure,
                 'public.costo_consumo(date, date)'::regprocedure,
                 'public.registrar_costo_insumo(bigint, numeric, date, text)'::regprocedure)),
  true, 'las RPC son SECURITY DEFINER y VOLATILE'
);
select is_empty(
  $$ select f from unnest(array['public.estado_resultados(date,date)', 'public.costo_consumo(date,date)',
                                'public.registrar_costo_insumo(bigint,numeric,date,text)']) f
     where has_function_privilege('anon', f, 'execute') or not has_function_privilege('authenticated', f, 'execute') $$,
  'las RPC son solo para authenticated'
);
select is_empty(
  $$ select f, r from unnest(array['app.exigir_rango_fechas(date,date)', 'app.inicio_jornada(date)',
                                   'app.costo_insumo_vigente(bigint,date)']) f,
                     unnest(array['public', 'anon', 'authenticated']) r
     where has_function_privilege(r, f, 'execute') $$,
  'los helpers no se pueden ejecutar desde la API'
);

-- ---------------------------------------------------------------------------
-- Datos de prueba (ficticios)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-f502-000000000001', 'admin.m502@ejemplo.test'),
  ('00000000-0000-4000-f502-000000000002', 'recepcion.m502@ejemplo.test'),
  ('00000000-0000-4000-f502-000000000003', 'tecnico.m502@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area) values
  ('00000000-0000-4000-f502-000000000001', 'Admin M502 Prueba', 'admin', null),
  ('00000000-0000-4000-f502-000000000002', 'Recepción M502 Prueba', 'recepcion', null),
  ('00000000-0000-4000-f502-000000000003', 'Técnico M502 Prueba', 'tecnico', 'LAB');
insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono, direccion) values
  ('PASAPORTE', 'M502TEST01', 'Elena', 'Resultados Ficticia', 'F', date '1990-02-03', '0990000502', 'Calle Ficticia 502');
insert into public.servicio (codigo, nombre, area, precio, tiempo_entrega, horas_estimadas) values
  ('TEST-M502-480', 'Servicio de prueba P&G 480', 'ECO', 480.00, 'RUTINA', 24),
  ('TEST-M502-20',  'Servicio de prueba P&G 20',  'LAB',  20.00, 'RUTINA', 24),
  ('TEST-M502-15',  'Servicio de prueba P&G 15',  'LAB',  15.00, 'RUTINA', 24),
  ('TEST-M502-7',   'Servicio de prueba P&G 7',   'LAB',   7.00, 'RUTINA', 24);
insert into public.proveedor (nombre, ruc) values ('Proveedor M502 (ficticio)', '1799999999502');

create temp table t_m (n text primary key, r jsonb) on commit drop;
grant select, insert on t_m to authenticated;

create function pg_temp.orden(p_n text) returns bigint language sql
as $$ select (r ->> 'orden_id')::bigint from t_m where n = p_n $$;
create function pg_temp.como(p_uid text) returns void language sql
as $$ select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p_uid), true) $$;

-- Cobros reales por las RPC (admin): A $480 (mixto), B $20 (luego anulada →
-- devolución $20), C $15 (pago anulado: corrección, no cuenta), D $7 (después
-- de medianoche).
set local role authenticated;
select pg_temp.como('00000000-0000-4000-f502-000000000001');
insert into t_m values ('caja', public.abrir_caja(10.00));
insert into t_m select v.n, public.crear_orden(
  (select id from public.paciente where identificacion = 'M502TEST01'),
  array[(select id from public.servicio where codigo = v.s)])
from (values ('A', 'TEST-M502-480'), ('B', 'TEST-M502-20'), ('C', 'TEST-M502-15'), ('D', 'TEST-M502-7')) v (n, s);
select public.registrar_pagos(pg_temp.orden('A'),
  '[{"metodo":"EFECTIVO","monto":"300.00"},{"metodo":"TRANSFERENCIA","monto":"180.00","referencia":"BCO-M502-1"}]');
select public.registrar_pagos(pg_temp.orden('B'), '[{"metodo":"EFECTIVO","monto":"20.00"}]');
select public.registrar_pagos(pg_temp.orden('C'), '[{"metodo":"EFECTIVO","monto":"15.00"}]');
select public.registrar_pagos(pg_temp.orden('D'), '[{"metodo":"EFECTIVO","monto":"7.00"}]');
select public.anular_orden(pg_temp.orden('B'), 'Paciente no asistió (prueba)');
reset role;

-- Llevar los movimientos a marzo de 2020 (hora Ecuador, UTC−5). El pago
-- efectivo de A a las 23:30 del 10 sigue siendo del 10; D, a las 00:10 del 11.
update public.pago set anulado_at = now(), anulado_por = '00000000-0000-4000-f502-000000000001',
                       motivo_anulacion = 'Pago mal registrado (prueba)'
 where orden_id = pg_temp.orden('C');
update public.pago set created_at = timestamptz '2020-03-10 09:00:00-05'
 where orden_id in (pg_temp.orden('A'), pg_temp.orden('B'), pg_temp.orden('C'));
update public.pago set created_at = timestamptz '2020-03-10 23:30:00-05'
 where orden_id = pg_temp.orden('A') and metodo = 'EFECTIVO';
update public.pago set created_at = timestamptz '2020-03-11 00:10:00-05'
 where orden_id = pg_temp.orden('D');
update public.devolucion set created_at = timestamptz '2020-03-10 15:00:00-05'
 where orden_id = pg_temp.orden('B');

-- Egresos $200 en las cuatro categorías + uno anulado; extraordinario $30 + uno anulado.
insert into public.egreso (categoria, concepto, monto, forma_pago, fecha_pago, sesion_id) values
  ('GASTOS_FIJOS',      'Alquiler M502 (ficticio)',        120.00, 'TRANSFERENCIA', date '2020-03-10', null),
  ('INSUMOS_REACTIVOS', 'Factura reactivos M502 (ficticia)', 50.00, 'TRANSFERENCIA', date '2020-03-10', null),
  ('MANTENIMIENTO',     'Arreglo M502 (ficticio)',          25.00, 'EFECTIVO',      date '2020-03-10', null),
  ('CAJA_CHICA',        'Agua M502 (ficticia)',              5.00, 'EFECTIVO',      date '2020-03-10',
                        (select (r ->> 'sesion_id')::bigint from t_m where n = 'caja'));
insert into public.egreso (categoria, concepto, monto, forma_pago, fecha_pago, anulado_at, anulado_por, motivo_anulacion) values
  ('GASTOS_FIJOS', 'Duplicado M502 (ficticio)', 99.00, 'TRANSFERENCIA', date '2020-03-10',
   now(), '00000000-0000-4000-f502-000000000001', 'Registrado dos veces (prueba)');
insert into public.ingreso_extraordinario (concepto, monto, forma_pago, referencia, fecha) values
  ('Venta de reciclaje M502 (ficticia)', 30.00, 'TRANSFERENCIA', 'BCO-M502-2', date '2020-03-10');
insert into public.ingreso_extraordinario (concepto, monto, forma_pago, referencia, fecha, anulado_at, anulado_por, motivo_anulacion) values
  ('Anulado M502 (ficticio)', 44.00, 'TRANSFERENCIA', 'BCO-M502-3', date '2020-03-10',
   now(), '00000000-0000-4000-f502-000000000001', 'Error (prueba)');

-- Inventario: un insumo con consumo, reversión, merma, salida manual y ajuste
-- el 10, y un consumo el 11 (después del cambio de costo).
insert into public.insumo (codigo, nombre, categoria, unidad, area, controla_caducidad)
values ('TEST-M502-REA', 'Reactivo de prueba M502', 'REACTIVO', 'prueba', 'LAB', false),
       ('TEST-M502-SIN', 'Insumo sin costo M502',  'ASEO_GENERAL', 'unidad', null, false);
insert into public.lote (insumo_id, numero_lote, generico, proveedor_id)
select i.id, 'GENERICO', true, (select id from public.proveedor where ruc = '1799999999502')
from public.insumo i where i.codigo in ('TEST-M502-REA', 'TEST-M502-SIN');
-- El kardex fija created_at = now() al insertar y es solo-agregar; para
-- llevar los movimientos a 2020 se desactiva, solo dentro de esta transacción
-- de prueba, el bloqueo de UPDATE (el ALTER se deshace con el rollback).
insert into public.movimiento_inventario (lote_id, insumo_id, tipo, cantidad, saldo_lote, proveedor_id, motivo)
select l.id, l.insumo_id, 'ENTRADA', 100, 0, l.proveedor_id, 'Ingreso de prueba'
from public.lote l join public.insumo i on i.id = l.insumo_id where i.codigo in ('TEST-M502-REA', 'TEST-M502-SIN');
create temp table t_mov (motivo text primary key, at timestamptz not null) on commit drop;
insert into t_mov values
  ('M502-1', timestamptz '2020-03-10 10:00:00-05'),
  ('M502-2', timestamptz '2020-03-10 11:00:00-05'),
  ('M502-3', timestamptz '2020-03-10 12:00:00-05'),
  ('M502-4', timestamptz '2020-03-10 13:00:00-05'),
  ('M502-5', timestamptz '2020-03-10 14:00:00-05'),
  ('M502-6', timestamptz '2020-03-11 00:10:00-05'),
  ('M502-7', timestamptz '2020-03-10 16:00:00-05');
insert into public.movimiento_inventario (lote_id, insumo_id, tipo, cantidad, saldo_lote, motivo)
select l.id, l.insumo_id, m.tipo, m.cantidad, 0, m.motivo
from public.lote l join public.insumo i on i.id = l.insumo_id
join (values
  ('TEST-M502-REA', 'CONSUMO',       -10.000, 'M502-1'),
  ('TEST-M502-REA', 'REVERSION',       2.000, 'M502-2'),
  ('TEST-M502-REA', 'MERMA',          -1.000, 'M502-3'),
  ('TEST-M502-REA', 'SALIDA_MANUAL',  -3.000, 'M502-4'),
  ('TEST-M502-REA', 'AJUSTE',         -1.000, 'M502-5'),
  ('TEST-M502-REA', 'CONSUMO',        -4.000, 'M502-6'),
  ('TEST-M502-SIN', 'SALIDA_MANUAL',  -2.000, 'M502-7')
) as m (codigo, tipo, cantidad, motivo) on m.codigo = i.codigo;
alter table public.movimiento_inventario disable trigger movimiento_inventario_sin_update;
update public.movimiento_inventario m set created_at = t.at from t_mov t where m.motivo = t.motivo;
alter table public.movimiento_inventario enable trigger movimiento_inventario_sin_update;

-- ---------------------------------------------------------------------------
-- Roles y validación
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.como('00000000-0000-4000-f502-000000000002');
select throws_ok($$ select public.estado_resultados(date '2020-03-10', date '2020-03-10') $$,
  '42501', null, 'recepción no ve el estado de resultados');
select throws_ok($$ select public.costo_consumo(date '2020-03-10', date '2020-03-10') $$,
  '42501', null, 'recepción no ve el costo de consumo');
select is_empty($$ select 1 from public.costo_insumo $$, 'recepción no ve costos de insumos (RLS)');
select pg_temp.como('00000000-0000-4000-f502-000000000003');
select throws_ok($$ select public.estado_resultados(date '2020-03-10', date '2020-03-10') $$,
  '42501', null, 'un técnico no ve el estado de resultados');
select throws_ok(
  $$ select public.registrar_costo_insumo((select id from public.insumo where codigo = 'TEST-M502-REA'), 1) $$,
  '42501', null, 'un técnico no registra costos');

select pg_temp.como('00000000-0000-4000-f502-000000000001');
select throws_ok($$ select public.estado_resultados(date '2020-03-11', date '2020-03-10') $$,
  '22023', 'La fecha desde no puede ser posterior a la fecha hasta.', 'rango invertido → DATO_INVALIDO');
select throws_ok($$ select public.costo_consumo(null, date '2020-03-10') $$,
  '22023', 'Indique las fechas desde y hasta.', 'fecha faltante → DATO_INVALIDO');

-- ---------------------------------------------------------------------------
-- Criterio 1: cobros $500, devolución $20, extraordinario $30, egresos $200
-- ---------------------------------------------------------------------------
create temp table t_pg on commit drop as
  select public.estado_resultados(date '2020-03-10', date '2020-03-10') as r;
select is((select (r -> 'ingresos' ->> 'cobros')::numeric from t_pg), 500.00,
  'cobros = $500.00 (sin el pago anulado ni el de después de medianoche)');
select is((select (r -> 'ingresos' ->> 'devoluciones')::numeric from t_pg), 20.00, 'devoluciones = $20.00');
select is((select (r -> 'ingresos' ->> 'extraordinarios')::numeric from t_pg), 30.00,
  'extraordinarios = $30.00 (sin el anulado)');
select is((select (r -> 'ingresos' ->> 'total')::numeric from t_pg), 510.00, 'ingresos = 500 − 20 + 30 = $510.00');
select is(
  (select r -> 'egresos' from t_pg),
  '{"GASTOS_FIJOS": 120.00, "INSUMOS_REACTIVOS": 50.00, "MANTENIMIENTO": 25.00, "CAJA_CHICA": 5.00, "total": 200.00}'::jsonb,
  'egresos por categoría (sin el anulado) = $200.00'
);
select is((select r ->> 'utilidad_neta' from t_pg), '310.00', 'criterio 1: utilidad neta = $310.00 exactos');
select is((select (r ->> 'cantidad_cobros')::int from t_pg), 3, 'tres pagos en el rango (A efectivo, A transferencia, B)');

-- Criterio 2: el consumo de inventario del rango no aparece como gasto.
select is((select (r -> 'egresos' ->> 'total')::numeric from t_pg), 200.00,
  'criterio 2: con consumos y mermas en el rango, los egresos siguen en $200.00');

-- Corte de jornada en hora Ecuador.
select is((public.estado_resultados(date '2020-03-11', date '2020-03-11') -> 'ingresos' ->> 'cobros')::numeric, 7.00,
  'el pago de las 00:10 del 11 (05:10 UTC) es del 11');
select is(public.estado_resultados(date '2020-03-10', date '2020-03-11') ->> 'utilidad_neta', '317.00',
  'rango de dos jornadas: 310 + 7 = $317.00');
select is(
  public.estado_resultados(date '2020-03-12', date '2020-03-12'),
  '{"desde": "2020-03-12", "hasta": "2020-03-12",
    "ingresos": {"cobros": 0.00, "devoluciones": 0.00, "extraordinarios": 0.00, "total": 0.00},
    "egresos": {"GASTOS_FIJOS": 0.00, "INSUMOS_REACTIVOS": 0.00, "MANTENIMIENTO": 0.00, "CAJA_CHICA": 0.00, "total": 0.00},
    "utilidad_neta": 0.00, "cantidad_cobros": 0, "cantidad_devoluciones": 0, "cantidad_extraordinarios": 0}'::jsonb,
  'jornada sin movimientos: todo en 0 y las cuatro categorías presentes'
);

-- ---------------------------------------------------------------------------
-- Costo de consumo
-- ---------------------------------------------------------------------------
select lives_ok(
  $$ select public.registrar_costo_insumo((select id from public.insumo where codigo = 'TEST-M502-REA'), 0.5000, date '2020-03-01', 'FAC-M502-1') $$,
  'el admin registra un costo'
);
select lives_ok(
  $$ select public.registrar_costo_insumo((select id from public.insumo where codigo = 'TEST-M502-REA'), 0.7, date '2020-03-11') $$,
  'y luego otro desde el 11 (no sobrescribe)'
);
select lives_ok(
  $$ select public.registrar_costo_insumo((select id from public.insumo where codigo = 'TEST-M502-REA'), 0.6, date '2020-03-11', 'Corrección') $$,
  'una corrección a igual fecha es otra fila'
);
select throws_ok(
  $$ select public.registrar_costo_insumo((select id from public.insumo where codigo = 'TEST-M502-REA'), 0.12345) $$,
  '22023', 'El costo unitario debe ser mayor que 0 y tener hasta 4 decimales.', 'más de 4 decimales → DATO_INVALIDO');
select throws_ok(
  $$ select public.registrar_costo_insumo((select id from public.insumo where codigo = 'TEST-M502-REA'), 1, app.hoy() + 1) $$,
  '22023', 'La fecha de vigencia no puede ser futura.', 'vigencia futura → DATO_INVALIDO');

create temp table t_cc on commit drop as
  select public.costo_consumo(date '2020-03-10', date '2020-03-10') as r;
select is(
  (select l from t_cc, jsonb_array_elements(r -> 'lineas') l where l ->> 'codigo' = 'TEST-M502-REA')
    - 'insumo_id' - 'nombre',
  '{"codigo": "TEST-M502-REA", "unidad": "prueba", "categoria": "REACTIVO",
    "cantidad_consumo": 8.000, "cantidad_merma": 1.000, "cantidad_salida_manual": 3.000,
    "costo_consumo": 4.00, "costo_merma": 0.50, "costo_salida_manual": 1.50, "costo_total": 6.00,
    "sin_costo": false}'::jsonb,
  'consumo neto 10 − 2 = 8, merma 1, salida 3, a $0.50 → $6.00 (el AJUSTE no cuenta)'
);
select is(
  (select l ->> 'sin_costo' from t_cc, jsonb_array_elements(r -> 'lineas') l where l ->> 'codigo' = 'TEST-M502-SIN'),
  'true', 'un insumo sin costo registrado se marca sin_costo'
);
select is((select (r ->> 'insumos_sin_costo')::int from t_cc), 1, 'insumos_sin_costo = 1');
select is((select (r ->> 'costo_total')::numeric from t_cc), 6.00, 'costo_total del 10 = $6.00');
select is(
  (select l ->> 'costo_consumo' from jsonb_array_elements(public.costo_consumo(date '2020-03-11', date '2020-03-11') -> 'lineas') l
   where l ->> 'codigo' = 'TEST-M502-REA'),
  '2.40', 'el consumo del 11 se valora al costo vigente del 11 (la corrección): 4 × 0.60 = $2.40'
);
select is(public.estado_resultados(date '2020-03-10', date '2020-03-11') ->> 'utilidad_neta', '317.00',
  'registrar costos no cambia el estado de resultados (P-27)');

select * from finish();
rollback;
