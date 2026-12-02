-- pgTAP — M1-10 (seguimiento TITA-193): anulación por rol, motivo, recibo,
-- saldo/estado coherentes y auditoría de public.anular_orden (M1-09).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(20);

insert into auth.users (id, email) values
  ('00000000-0000-4000-e100-000000000001', 'admin.rol@ejemplo.test'),
  ('00000000-0000-4000-e100-000000000002', 'recepcion.rol@ejemplo.test'),
  ('00000000-0000-4000-e100-000000000003', 'tecnico.lab.rol@ejemplo.test'),
  ('00000000-0000-4000-e100-000000000004', 'tecnico.eco.rol@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area) values
  ('00000000-0000-4000-e100-000000000001', 'Admin Rol Prueba', 'admin', null),
  ('00000000-0000-4000-e100-000000000002', 'Recepción Rol Prueba', 'recepcion', null),
  ('00000000-0000-4000-e100-000000000003', 'Técnico Lab Rol Prueba', 'tecnico', 'LAB'),
  ('00000000-0000-4000-e100-000000000004', 'Técnico Eco Rol Prueba', 'tecnico', 'ECO');
insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono) values
  ('PASAPORTE', 'ANULAROL01', 'Marta', 'Rol Ficticia', 'F', date '1990-01-02', '0990000303');
insert into public.servicio (codigo, nombre, area, precio, tiempo_entrega, horas_estimadas) values
  ('TEST-ROL-40', 'Servicio de prueba rol 40', 'LAB', 40.00, 'RUTINA', 24);

create temp table t_rol (n text primary key, r jsonb) on commit drop;
grant select, insert on t_rol to authenticated;
create function pg_temp.orden(p_n text) returns bigint language sql
as $$ select (r ->> 'orden_id')::bigint from t_rol where n = p_n $$;
create function pg_temp.como(p_uid text) returns void language sql
as $$ select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p_uid), true) $$;

set local role authenticated;
select pg_temp.como('00000000-0000-4000-e100-000000000002');

-- R1: pagada (recepción la anula). R2: pagada mixta (admin la anula). R3: para rechazos.
insert into t_rol select n, public.crear_orden(
  (select id from public.paciente where identificacion = 'ANULAROL01'),
  array[(select id from public.servicio where codigo = 'TEST-ROL-40')])
from (values ('R1'), ('R2'), ('R3')) v (n);
insert into t_rol values ('caja', public.abrir_caja(0));
insert into t_rol values ('p1', public.registrar_pagos(pg_temp.orden('R1'), '[{"metodo":"EFECTIVO","monto":"40.00"}]'));
insert into t_rol values ('p2', public.registrar_pagos(pg_temp.orden('R2'),
  '[{"metodo":"EFECTIVO","monto":"15.00"},{"metodo":"TRANSFERENCIA","monto":"25.00","referencia":"BCO-ROL-1"}]'));

-- ---------------------------------------------------------------------------
-- Roles que no pueden anular
-- ---------------------------------------------------------------------------
select pg_temp.como('00000000-0000-4000-e100-000000000003');
select throws_ok(
  format($$ select public.anular_orden(%s, 'Motivo válido') $$, pg_temp.orden('R3')),
  '42501', 'No tiene permisos para realizar esta operación.', 'un técnico de LAB no puede anular'
);
select pg_temp.como('00000000-0000-4000-e100-000000000004');
select throws_ok(
  format($$ select public.anular_orden(%s, 'Motivo válido') $$, pg_temp.orden('R3')),
  '42501', 'No tiene permisos para realizar esta operación.', 'un técnico de ECO no puede anular'
);
select throws_ok(
  format($$ select public.anular_orden(%s, null) $$, pg_temp.orden('R3')),
  '42501', 'No tiene permisos para realizar esta operación.', 'el rol se valida antes que el motivo'
);
reset role;
select is(
  (select estado_pago from public.orden where id = pg_temp.orden('R3')), 'PENDIENTE',
  'los rechazos por rol no cambian la orden'
);
set local role authenticated;

-- ---------------------------------------------------------------------------
-- Admin: motivo obligatorio
-- ---------------------------------------------------------------------------
select pg_temp.como('00000000-0000-4000-e100-000000000001');
select throws_ok(
  format($$ select public.anular_orden(%s, '') $$, pg_temp.orden('R2')),
  '22023', 'Indique el motivo de la anulación.', 'admin: el motivo vacío se rechaza'
);
select throws_ok(
  format($$ select public.anular_orden(%s, ' ' || chr(9) || ' ') $$, pg_temp.orden('R2')),
  '22023', 'Indique el motivo de la anulación.', 'admin: el motivo solo con espacios se rechaza'
);
select is(
  (select estado_pago from public.orden where id = pg_temp.orden('R2')), 'PAGADO',
  'un motivo inválido no anula la orden'
);

-- ---------------------------------------------------------------------------
-- Recepción anula R1 (pagada en efectivo)
-- ---------------------------------------------------------------------------
select pg_temp.como('00000000-0000-4000-e100-000000000002');
insert into t_rol values ('a1', public.anular_orden(pg_temp.orden('R1'), 'Cobro duplicado'));
select is((select r ->> 'estado_pago' from t_rol where n = 'a1'), 'ANULADO', 'recepción anula una orden pagada');
select is(
  (select r ->> 'recibo_anulado' from t_rol where n = 'a1'),
  (select r -> 'recibo' ->> 'numero' from t_rol where n = 'p1'),
  'el recibo anulado es el original, con su número'
);
select is(
  (select count(*)::int from public.recibo where orden_id = pg_temp.orden('R1')), 1,
  'no se crea otro recibo: el anulado se conserva'
);
select is(
  (select (o ->> 'pagado')::numeric - (o ->> 'devuelto')::numeric
   from jsonb_array_elements(public.ordenes_paciente((select id from public.paciente where identificacion = 'ANULAROL01'))) o
   where (o ->> 'orden_id')::bigint = pg_temp.orden('R1')),
  0::numeric, 'saldo coherente: lo pagado menos lo devuelto es 0'
);

-- ---------------------------------------------------------------------------
-- Admin anula R2 (pago mixto, con su propia caja abierta)
-- ---------------------------------------------------------------------------
select pg_temp.como('00000000-0000-4000-e100-000000000001');
insert into t_rol values ('cajaAdmin', public.abrir_caja(0));
insert into t_rol values ('a2', public.anular_orden(pg_temp.orden('R2'), 'Orden errónea'));
select is((select r ->> 'estado_pago' from t_rol where n = 'a2'), 'ANULADO', 'admin anula una orden pagada');
select is((select (r ->> 'total_devuelto')::numeric from t_rol where n = 'a2'), 40.00, 'se devuelve el total del cobro mixto');
select results_eq(
  format($$ select metodo, monto from public.devolucion where orden_id = %s order by monto $$, pg_temp.orden('R2')),
  $$ values ('EFECTIVO'::text, 15.00::numeric), ('TRANSFERENCIA', 25.00) $$,
  'cada devolución conserva el método y el monto de su pago'
);
select is(
  (select sum(d.monto) from public.devolucion d where d.orden_id = pg_temp.orden('R2')),
  (select sum(p.monto) from public.pago p where p.orden_id = pg_temp.orden('R2') and p.anulado_at is null),
  'lo devuelto coincide con lo pagado'
);
select throws_ok(
  format($$ select public.anular_orden(%s, 'Otra vez') $$, pg_temp.orden('R2')),
  'P0001', 'La orden está anulada.', 'el admin tampoco anula dos veces'
);
select is(
  (select count(*)::int from public.devolucion where orden_id = pg_temp.orden('R2')), 2,
  'el segundo intento no duplica devoluciones'
);

-- ---------------------------------------------------------------------------
-- Auditoría
-- ---------------------------------------------------------------------------
reset role;
select ok(
  exists (select 1 from public.audit_log where tabla = 'public.orden' and accion = 'UPDATE'
          and registro_id = pg_temp.orden('R2')::text and despues ->> 'estado_pago' = 'ANULADO'
          and usuario_id = '00000000-0000-4000-e100-000000000001'),
  'la anulación del admin queda auditada con su usuario'
);
select is(
  (select count(*)::int from public.audit_log where tabla = 'public.devolucion' and accion = 'INSERT'
   and usuario_id = '00000000-0000-4000-e100-000000000001'),
  2, 'las devoluciones del admin quedan auditadas'
);
select ok(
  exists (select 1 from public.audit_log where tabla = 'public.orden' and accion = 'UPDATE'
          and registro_id = pg_temp.orden('R1')::text and despues ->> 'motivo_anulacion' = 'Cobro duplicado'
          and usuario_id = '00000000-0000-4000-e100-000000000002'),
  'la anulación de recepción guarda el motivo en la auditoría'
);

select * from finish();
rollback;
