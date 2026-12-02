-- pgTAP — M1-10: reglas de negocio de admisión y cobro (RF-04, RF-06, RF-15, RF-17).
-- Cédula (válidas, inválidas, provincia 30), correlativos sin duplicados ni
-- saltos, pago mixto / parcial / transferencia sin referencia y reglas de
-- anulación (campos completos, recibo vigente único, sin escritura directa por
-- rol). La concurrencia real con sesiones simultáneas está en
-- supabase/tests/concurrencia.sh (pgTAP corre en una sola transacción).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(45);

-- ---------------------------------------------------------------------------
-- Cédula (función pura)
-- ---------------------------------------------------------------------------
select ok(app.cedula_valida('0100000009'), 'provincia 01 (límite inferior) válida');
select ok(app.cedula_valida('2400000002'), 'provincia 24 (límite superior) válida');
select ok(app.cedula_valida('3000000004'), 'provincia 30 (ecuatorianos en el exterior) válida');
select ok(app.cedula_valida('1700000050'), 'dígito verificador 0 (suma múltiplo de 10) válida');
select ok(not app.cedula_valida('1700000051'), 'dígito verificador incorrecto → inválida');
select ok(not app.cedula_valida('3100000003'), 'provincia 31 → inválida');
select ok(not app.cedula_valida('2500000000'), 'provincia 25 → inválida');
select ok(not app.cedula_valida(' 1710034065'), 'con espacio al inicio → inválida');
select ok(not app.cedula_valida(''), 'vacía → inválida');

-- ---------------------------------------------------------------------------
-- Datos de prueba (ficticios)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-e000-000000000001', 'admin.reglas@ejemplo.test'),
  ('00000000-0000-4000-e000-000000000002', 'recepcion.reglas@ejemplo.test'),
  ('00000000-0000-4000-e000-000000000004', 'tecnico.reglas@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area) values
  ('00000000-0000-4000-e000-000000000001', 'Admin Reglas Prueba', 'admin', null),
  ('00000000-0000-4000-e000-000000000002', 'Recepción Reglas Prueba', 'recepcion', null),
  ('00000000-0000-4000-e000-000000000004', 'Técnico Reglas Prueba', 'tecnico', 'LAB');

select lives_ok(
  $$ insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono)
     values ('CEDULA', '3000000004', 'Exterior', 'Provincia Treinta', 'M', date '1980-01-01', '0990000201') $$,
  'un paciente con cédula de provincia 30 se registra'
);
select throws_ok(
  $$ insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono)
     values ('CEDULA', '3000000005', 'Exterior', 'Verificador Malo', 'M', date '1980-01-01', '0990000202') $$,
  '22023', null, 'provincia 30 con verificador incorrecto se rechaza'
);
select throws_ok(
  $$ insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono)
     values ('CEDULA', '3100000003', 'Provincia', 'Inexistente', 'M', date '1980-01-01', '0990000203') $$,
  '22023', null, 'una cédula de provincia 31 se rechaza'
);
insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono) values
  ('PASAPORTE', 'REGLAS0001', 'Rosa', 'Reglas Ficticia', 'F', date '1991-02-03', '0990000204');
insert into public.servicio (codigo, nombre, area, precio, tiempo_entrega, horas_estimadas) values
  ('TEST-REGLAS-30', 'Servicio de prueba reglas 30', 'LAB', 30.00, 'RUTINA', 24);

-- ---------------------------------------------------------------------------
-- Contadores: sin duplicados ni saltos
-- ---------------------------------------------------------------------------
select is(app.siguiente_contador('prueba:reglas'), 1::bigint, 'el contador nuevo empieza en 1');
select is(app.siguiente_contador('prueba:reglas'), 2::bigint, 'el contador sigue correlativo');
do $$
begin
  begin
    perform app.siguiente_contador('prueba:reglas'); -- 3, se revierte
    raise exception 'falla simulada';
  exception when others then
    null;
  end;
end $$;
select is(app.siguiente_contador('prueba:reglas'), 3::bigint, 'un número de una operación revertida no se consume (sin saltos)');
select is(app.siguiente_contador('prueba:otra'), 1::bigint, 'cada clave tiene su propia secuencia');

create temp table t_reglas (n text primary key, r jsonb) on commit drop;
grant select, insert on t_reglas to authenticated;

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-e000-000000000002","role":"authenticated"}';

insert into t_reglas
select l, public.crear_orden(
  (select id from public.paciente where identificacion = 'REGLAS0001'),
  array[(select id from public.servicio where codigo = 'TEST-REGLAS-30')])
from unnest(array['E', 'F', 'G', 'H']) l;
create function pg_temp.orden(p_n text) returns bigint language sql
as $$ select (r ->> 'orden_id')::bigint from t_reglas where n = p_n $$;

select is(
  (select count(distinct r ->> 'codigo')::int from t_reglas), 4,
  'cuatro órdenes seguidas tienen códigos distintos'
);
select is(
  (select max(substr(r ->> 'codigo', 5)::int) - min(substr(r ->> 'codigo', 5)::int) from t_reglas), 3,
  'los códigos de orden son correlativos, sin saltos'
);

select lives_ok($$ select public.abrir_caja(0) $$, 'la recepcionista abre su caja');

-- ---------------------------------------------------------------------------
-- Pago mixto
-- ---------------------------------------------------------------------------
insert into t_reglas values ('pagoE', public.registrar_pagos(pg_temp.orden('E'), $j$[
  {"metodo":"EFECTIVO","monto":"10.00"},
  {"metodo":"TRANSFERENCIA","monto":"12.50","referencia":"TR-REGLAS-1"},
  {"metodo":"EFECTIVO","monto":"7.50"}]$j$));
select is(
  (select r ->> 'estado_pago' from t_reglas where n = 'pagoE'), 'PAGADO',
  'tres pagos mixtos que suman el total dejan la orden PAGADO'
);
select is(
  (select sum(monto) from public.pago where orden_id = pg_temp.orden('E')), 30.00::numeric,
  'la suma de los pagos mixtos es exactamente el total'
);
select is(
  (select count(*)::int from public.recibo where orden_id = pg_temp.orden('E')), 1,
  'el pago mixto emite un solo recibo'
);

-- Atomicidad: un pago inválido en la lista no deja ninguno registrado.
select throws_ok(
  format($$ select public.registrar_pagos(%s, '[{"metodo":"EFECTIVO","monto":"10.00"},{"metodo":"TRANSFERENCIA","monto":"20.00"}]') $$, pg_temp.orden('G')),
  '22023', 'Ingrese el número de referencia de la transferencia.',
  'transferencia sin referencia dentro de un pago mixto se rechaza'
);
select is(
  (select count(*)::int from public.pago where orden_id = pg_temp.orden('G')), 0,
  'el pago válido de la misma lista tampoco se registra (todo o nada)'
);

-- ---------------------------------------------------------------------------
-- Pago parcial
-- ---------------------------------------------------------------------------
insert into t_reglas values ('pagoF1', public.registrar_pagos(pg_temp.orden('F'),
  '[{"metodo":"EFECTIVO","monto":"10.00"}]'));
select is(
  (select r ->> 'estado_pago' from t_reglas where n = 'pagoF1'), 'PENDIENTE',
  'un pago parcial deja la orden PENDIENTE'
);
select is((select (r ->> 'saldo')::numeric from t_reglas where n = 'pagoF1'), 20.00::numeric, 'el saldo es el total menos lo pagado');
select is(
  (select count(*)::int from public.recibo where orden_id = pg_temp.orden('F')), 0,
  'un pago parcial no emite recibo'
);
select throws_ok(
  format($$ select public.registrar_pagos(%s, '[{"metodo":"EFECTIVO","monto":"20.01"}]') $$, pg_temp.orden('F')),
  'P0001', null, 'un pago que excede el saldo se rechaza'
);
insert into t_reglas values ('pagoF2', public.registrar_pagos(pg_temp.orden('F'),
  '[{"metodo":"TRANSFERENCIA","monto":"20.00","referencia":"TR-REGLAS-2"}]'));
select is(
  (select r ->> 'estado_pago' from t_reglas where n = 'pagoF2'), 'PAGADO',
  'el pago que completa el saldo deja la orden PAGADO'
);
select is(
  (select count(*)::int from public.recibo where orden_id = pg_temp.orden('F')), 1,
  'al completar el saldo se emite el recibo'
);
select is(
  (select substr(rf.numero, 5)::int - substr(re.numero, 5)::int
   from public.recibo re, public.recibo rf
   where re.orden_id = pg_temp.orden('E') and rf.orden_id = pg_temp.orden('F')),
  1, 'los recibos consecutivos no tienen saltos'
);

-- ---------------------------------------------------------------------------
-- Anulación: sin escritura directa y con campos completos
-- ---------------------------------------------------------------------------
select throws_ok(
  format($$ update public.pago set anulado_at = now(), motivo_anulacion = 'x' where orden_id = %s $$, pg_temp.orden('E')),
  '42501', null, 'recepción no anula pagos por escritura directa'
);
select throws_ok(
  format($$ update public.recibo set anulado_at = now(), motivo_anulacion = 'x' where orden_id = %s $$, pg_temp.orden('E')),
  '42501', null, 'recepción no anula recibos por escritura directa'
);
select throws_ok($$ delete from public.pago $$, '42501', null, 'recepción no borra pagos');

set local request.jwt.claims = '{"sub":"00000000-0000-4000-e000-000000000001","role":"authenticated"}';
select throws_ok(
  format($$ update public.recibo set anulado_at = now(), motivo_anulacion = 'x' where orden_id = %s $$, pg_temp.orden('E')),
  '42501', null, 'ni siquiera el admin anula recibos por escritura directa (solo por RPC)'
);
select throws_ok($$ delete from public.recibo $$, '42501', null, 'el admin tampoco borra recibos');
select is((select count(*)::int from public.pago where orden_id = pg_temp.orden('E')), 3, 'el admin ve los pagos de la orden');

set local request.jwt.claims = '{"sub":"00000000-0000-4000-e000-000000000004","role":"authenticated"}';
select is((select count(*)::int from public.pago), 0, 'un técnico no ve pagos');
select is((select count(*)::int from public.recibo), 0, 'un técnico no ve recibos');

-- Reglas de integridad (como dueño de las tablas, p. ej. la RPC de anulación M1-09).
reset role;
select throws_ok(
  format($$ update public.pago set anulado_at = now() where orden_id = %s $$, pg_temp.orden('E')),
  '23514', null, 'anular un pago exige el motivo'
);
select throws_ok(
  format($$ update public.recibo set motivo_anulacion = 'Error de digitación' where orden_id = %s $$, pg_temp.orden('E')),
  '23514', null, 'el motivo de anulación sin fecha de anulación se rechaza'
);
select throws_ok(
  format($$ insert into public.recibo (numero, orden_id, sesion_id, total, proveedor_fiscal)
            select 'REC-999999', orden_id, sesion_id, total, proveedor_fiscal from public.recibo where orden_id = %s $$, pg_temp.orden('E')),
  '23505', null, 'no puede haber dos recibos vigentes para la misma orden'
);
select throws_ok(
  format($$ insert into public.recibo (numero, orden_id, sesion_id, total, proveedor_fiscal)
            select numero, %s, sesion_id, total, proveedor_fiscal from public.recibo where orden_id = %s $$,
         pg_temp.orden('H'), pg_temp.orden('E')),
  '23505', null, 'el número de recibo no se repite'
);
update public.recibo set anulado_at = now(), motivo_anulacion = 'Error de digitación'
where orden_id = pg_temp.orden('E');
select lives_ok(
  format($$ insert into public.recibo (numero, orden_id, sesion_id, total, proveedor_fiscal)
            select 'REC-999998', orden_id, sesion_id, total, proveedor_fiscal from public.recibo where orden_id = %s $$, pg_temp.orden('E')),
  'anulado el recibo, la orden admite uno nuevo'
);
select is(
  (select count(*)::int from public.recibo where orden_id = pg_temp.orden('E') and anulado_at is not null),
  1, 'el recibo anulado se conserva con su número'
);

select * from finish();
rollback;
