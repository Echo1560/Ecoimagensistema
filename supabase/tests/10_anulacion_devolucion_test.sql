-- pgTAP — M1-09: anulación de orden y cobro con devolución (RF-17, RNF-07, P-11, P-15).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(49);

-- ---------------------------------------------------------------------------
-- Estructura
-- ---------------------------------------------------------------------------
select has_table('public', 'devolucion', 'existe devolucion');
select has_function('public', 'anular_orden', array['bigint', 'text'], 'existe la RPC anular_orden');
select has_function('public', 'ordenes_paciente', array['bigint', 'integer'], 'existe la RPC ordenes_paciente');
select is(
  (select bool_and(prosecdef and provolatile = 'v') from pg_proc
   where oid in ('public.anular_orden(bigint, text)'::regprocedure,
                 'public.ordenes_paciente(bigint, int)'::regprocedure)),
  true, 'las RPC de anulación son SECURITY DEFINER y VOLATILE'
);
select col_type_is('public', 'devolucion', 'monto', 'numeric(12,2)', 'monto de la devolución en NUMERIC(12,2)');
select is(
  (select relrowsecurity from pg_class where oid = 'public.devolucion'::regclass),
  true, 'devolucion tiene RLS'
);
select ok(
  not has_function_privilege('anon', 'public.anular_orden(bigint, text)', 'execute'),
  'anon no puede anular órdenes'
);

-- ---------------------------------------------------------------------------
-- Datos de prueba (ficticios)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-e000-000000000001', 'admin.anula@ejemplo.test'),
  ('00000000-0000-4000-e000-000000000002', 'recepcion.anula@ejemplo.test'),
  ('00000000-0000-4000-e000-000000000003', 'recepcion2.anula@ejemplo.test'),
  ('00000000-0000-4000-e000-000000000004', 'tecnico.anula@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area) values
  ('00000000-0000-4000-e000-000000000001', 'Admin Anula Prueba', 'admin', null),
  ('00000000-0000-4000-e000-000000000002', 'Recepción Anula Prueba', 'recepcion', null),
  ('00000000-0000-4000-e000-000000000003', 'Recepción 2 Anula Prueba', 'recepcion', null),
  ('00000000-0000-4000-e000-000000000004', 'Técnico Anula Prueba', 'tecnico', 'LAB');
insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono, direccion) values
  ('PASAPORTE', 'ANULATEST01', 'Lucía', 'Anula Ficticia', 'F', date '1988-05-06', '0990000202', 'Calle Ficticia 20');
insert into public.servicio (codigo, nombre, area, precio, tiempo_entrega, horas_estimadas) values
  ('TEST-ANULA-30', 'Servicio de prueba anulación 30', 'LAB', 30.00, 'RUTINA', 24),
  ('TEST-ANULA-25', 'Servicio de prueba anulación 25', 'ECO', 25.00, 'RUTINA', 24);

create temp table t_an (n text primary key, r jsonb) on commit drop;
grant select, insert on t_an to authenticated;

create function pg_temp.orden(p_n text) returns bigint language sql
as $$ select (r ->> 'orden_id')::bigint from t_an where n = p_n $$;
create function pg_temp.como(p_uid text) returns void language sql
as $$ select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p_uid), true) $$;

set local role authenticated;
select pg_temp.como('00000000-0000-4000-e000-000000000002');

-- A: pagada mixta ($10 efectivo + $20 transferencia). B: pagada, con un estudio
-- que se inicia. C: sin pagos. D: abono parcial de $10. E: para el técnico.
insert into t_an select n, public.crear_orden(
  (select id from public.paciente where identificacion = 'ANULATEST01'),
  array[(select id from public.servicio where codigo = 'TEST-ANULA-30')])
from (values ('A'), ('B'), ('C'), ('D'), ('E')) v (n);

insert into t_an values ('caja', public.abrir_caja(20.00));
insert into t_an values ('pagoA', public.registrar_pagos(pg_temp.orden('A'),
  '[{"metodo":"EFECTIVO","monto":"10.00"},{"metodo":"TRANSFERENCIA","monto":"20.00","referencia":"BCO-FICT-1"}]'));
insert into t_an values ('pagoB', public.registrar_pagos(pg_temp.orden('B'), '[{"metodo":"EFECTIVO","monto":"30.00"}]'));
insert into t_an values ('pagoD', public.registrar_pagos(pg_temp.orden('D'), '[{"metodo":"EFECTIVO","monto":"10.00"}]'));

-- ---------------------------------------------------------------------------
-- Seguridad: exigir_rol (requisito de la revisión de M1-03)
-- ---------------------------------------------------------------------------
select pg_temp.como('00000000-0000-4000-e000-000000000004');
select throws_ok(
  format($$ select public.anular_orden(%s, 'Prueba técnico') $$, pg_temp.orden('E')),
  '42501', 'No tiene permisos para realizar esta operación.',
  'un técnico no puede anular una orden (exigir_rol, mensaje en español)'
);
select throws_ok(
  $$ select public.ordenes_paciente((select id from public.paciente_basico where identificacion = 'ANULATEST01')) $$,
  '42501', 'No tiene permisos para realizar esta operación.',
  'un técnico no puede listar las órdenes con sus cobros'
);
select is((select count(*)::int from public.devolucion), 0, 'un técnico no ve devoluciones');

select pg_temp.como('00000000-0000-4000-e000-000000000002');

-- ---------------------------------------------------------------------------
-- Validaciones
-- ---------------------------------------------------------------------------
select throws_ok(
  format($$ select public.anular_orden(%s, '   ') $$, pg_temp.orden('A')),
  '22023', 'Indique el motivo de la anulación.', 'el motivo es obligatorio'
);
select throws_ok(
  format($$ select public.anular_orden(%s, null) $$, pg_temp.orden('A')),
  '22023', 'Indique el motivo de la anulación.', 'el motivo no puede ser nulo'
);
select throws_ok(
  format($$ select public.anular_orden(%s, %L) $$, pg_temp.orden('A'), repeat('x', 301)),
  '22023', null, 'el motivo tiene hasta 300 caracteres'
);
select throws_ok($$ select public.anular_orden(-1, 'No existe') $$, 'P0002', null, 'orden inexistente');

-- Recepción sin caja abierta no anula.
select pg_temp.como('00000000-0000-4000-e000-000000000003');
select throws_ok(
  format($$ select public.anular_orden(%s, 'Sin caja') $$, pg_temp.orden('C')),
  'P0001', 'Abra la caja primero.', 'recepción sin caja abierta no puede anular'
);
select pg_temp.como('00000000-0000-4000-e000-000000000002');

-- ---------------------------------------------------------------------------
-- CA1: orden pagada con estudios pendientes → Recepción la anula
-- ---------------------------------------------------------------------------
insert into t_an values ('anulaA', public.anular_orden(pg_temp.orden('A'), '  Paciente   desistió  '));

select results_eq(
  format($$ select estado_pago, motivo_anulacion, anulado_por, anulado_at is not null
            from public.orden where id = %s $$, pg_temp.orden('A')),
  $$ values ('ANULADO'::text, 'Paciente desistió'::text, '00000000-0000-4000-e000-000000000002'::uuid, true) $$,
  'CA1: la orden queda ANULADA con motivo normalizado, usuario y fecha'
);
select is(
  (select count(*)::int from public.estudio where orden_id = pg_temp.orden('A') and estado <> 'ANULADO'),
  0, 'CA1: sus estudios quedan ANULADOS'
);
select results_eq(
  format($$ select metodo, monto, sesion_id, motivo, created_by from public.devolucion
            where orden_id = %s order by id $$, pg_temp.orden('A')),
  format($$ values ('EFECTIVO'::text, 10.00::numeric, %1$s::bigint, 'Paciente desistió'::text, '00000000-0000-4000-e000-000000000002'::uuid),
                   ('TRANSFERENCIA', 20.00, %1$s, 'Paciente desistió', '00000000-0000-4000-e000-000000000002'::uuid) $$,
         (select (r ->> 'sesion_id') from t_an where n = 'caja')),
  'CA1: una devolución por pago (método y monto) en la sesión abierta de quien anula'
);
select is(
  (select (r ->> 'total_devuelto')::numeric from t_an where n = 'anulaA'), 30.00,
  'CA1: la RPC informa el total devuelto'
);
select is(
  (select count(*)::int from public.pago where orden_id = pg_temp.orden('A') and anulado_at is null),
  2, 'los pagos se conservan: la devolución es el movimiento que los compensa'
);
select results_eq(
  format($$ select numero, anulado_at is not null, motivo_anulacion from public.recibo where orden_id = %s $$, pg_temp.orden('A')),
  format($$ values (%L::text, true, 'Paciente desistió'::text) $$,
         (select r -> 'recibo' ->> 'numero' from t_an where n = 'pagoA')),
  'CA1 / P-15: el recibo queda anulado y conserva su número'
);
select is(
  (select r ->> 'recibo_anulado' from t_an where n = 'anulaA'),
  (select r -> 'recibo' ->> 'numero' from t_an where n = 'pagoA'),
  'la RPC devuelve el número del recibo anulado'
);

reset role;
select ok(
  exists (select 1 from public.audit_log where tabla = 'public.orden' and accion = 'UPDATE'
          and registro_id = pg_temp.orden('A')::text and despues ->> 'estado_pago' = 'ANULADO'
          and usuario_id = '00000000-0000-4000-e000-000000000002'),
  'CA1: la anulación de la orden queda en audit_log con la recepcionista'
);
select is(
  (select count(*)::int from public.audit_log where tabla = 'public.devolucion' and accion = 'INSERT'
   and usuario_id = '00000000-0000-4000-e000-000000000002'),
  2, 'CA1: las devoluciones quedan en audit_log'
);
select ok(
  exists (select 1 from public.audit_log where tabla = 'public.recibo' and accion = 'UPDATE'
          and despues ->> 'anulado_at' is not null),
  'CA1: la anulación del recibo queda en audit_log'
);
select ok(
  exists (select 1 from public.audit_log where tabla = 'public.estudio' and accion = 'UPDATE'
          and despues ->> 'estado' = 'ANULADO'),
  'CA1: la anulación de los estudios queda en audit_log'
);
set local role authenticated;
select pg_temp.como('00000000-0000-4000-e000-000000000002');

select throws_ok(
  format($$ select public.anular_orden(%s, 'Otra vez') $$, pg_temp.orden('A')),
  'P0001', 'La orden está anulada.', 'una orden anulada no se vuelve a anular'
);
select throws_ok(
  format($$ select public.registrar_pagos(%s, '[{"metodo":"EFECTIVO","monto":"1.00"}]') $$, pg_temp.orden('A')),
  'P0001', 'La orden está anulada.', 'una orden anulada no se cobra'
);

-- Abono parcial: se devuelve lo cobrado; no hay recibo que anular.
insert into t_an values ('anulaD', public.anular_orden(pg_temp.orden('D'), 'Error de digitación'));
select is((select r -> 'devoluciones' -> 0 ->> 'monto' from t_an where n = 'anulaD')::numeric, 10.00,
  'orden con abono parcial: se devuelve lo abonado');
select is((select r ->> 'recibo_anulado' from t_an where n = 'anulaD'), null,
  'orden con abono parcial: no había recibo que anular');

-- ---------------------------------------------------------------------------
-- CA2: estudio EN_PROCESO → Recepción no; Admin sí
-- ---------------------------------------------------------------------------
reset role;
update public.estudio set estado = 'EN_PROCESO' where orden_id = pg_temp.orden('B');
set local role authenticated;
select pg_temp.como('00000000-0000-4000-e000-000000000002');

select throws_ok(
  format($$ select public.anular_orden(%s, 'Paciente se fue') $$, pg_temp.orden('B')),
  'P0001', 'No se puede anular: la orden tiene estudios en proceso o terminados. Pida al administrador que la anule.',
  'CA2: Recepción no anula una orden con un estudio EN_PROCESO'
);
select is(
  (select estado_pago from public.orden where id = pg_temp.orden('B')), 'PAGADO',
  'CA2: el rechazo no cambia nada'
);

-- Admin sin pagos ni caja: anula C (no hay dinero que devolver).
select pg_temp.como('00000000-0000-4000-e000-000000000001');
insert into t_an values ('anulaC', public.anular_orden(pg_temp.orden('C'), 'Orden duplicada'));
select results_eq(
  format($$ select estado_pago, anulado_por from public.orden where id = %s $$, pg_temp.orden('C')),
  $$ values ('ANULADO'::text, '00000000-0000-4000-e000-000000000001'::uuid) $$,
  'el admin anula una orden sin pagos aunque no tenga caja abierta'
);
select is((select r -> 'devoluciones' from t_an where n = 'anulaC'), '[]'::jsonb,
  'sin pagos no hay devoluciones');

-- Admin con pagos que devolver necesita su caja abierta.
select throws_ok(
  format($$ select public.anular_orden(%s, 'Equipo dañado') $$, pg_temp.orden('B')),
  'P0001', 'Abra la caja primero: la orden tiene pagos que se deben devolver.',
  'el admin necesita su caja abierta si hay pagos que devolver'
);
insert into t_an values ('cajaAdmin', public.abrir_caja(0));
insert into t_an values ('anulaB', public.anular_orden(pg_temp.orden('B'), 'Equipo dañado'));
select results_eq(
  format($$ select o.estado_pago, (select count(*)::int from public.estudio e where e.orden_id = o.id and e.estado = 'ANULADO')
            from public.orden o where o.id = %s $$, pg_temp.orden('B')),
  $$ values ('ANULADO'::text, 1) $$,
  'CA2: el admin sí anula la orden con un estudio EN_PROCESO'
);
select is(
  (select sesion_id from public.devolucion where orden_id = pg_temp.orden('B')),
  (select (r ->> 'sesion_id')::bigint from t_an where n = 'cajaAdmin'),
  'CA2: la devolución sale de la caja del admin'
);

-- ---------------------------------------------------------------------------
-- CA3: una orden anulada sigue visible con el motivo y el usuario
-- ---------------------------------------------------------------------------
select pg_temp.como('00000000-0000-4000-e000-000000000002');
insert into t_an values ('lista', public.ordenes_paciente((select id from public.paciente where identificacion = 'ANULATEST01')));
select is(jsonb_array_length((select r from t_an where n = 'lista')), 5, 'CA3: se listan todas las órdenes, incluidas las anuladas');
select results_eq(
  format($$ select o ->> 'estado_pago', o -> 'anulacion' ->> 'motivo', o -> 'anulacion' ->> 'anulado_por',
                   (o ->> 'devuelto')::numeric, o ->> 'recibo'
            from jsonb_array_elements((select r from t_an where n = 'lista')) o
            where (o ->> 'orden_id')::bigint = %s $$, pg_temp.orden('A')),
  format($$ values ('ANULADO'::text, 'Paciente desistió'::text, 'Recepción Anula Prueba'::text, 30.00::numeric, %L::text) $$,
         (select r -> 'recibo' ->> 'numero' from t_an where n = 'pagoA')),
  'CA3: la orden anulada muestra motivo, nombre de quien anuló, devuelto y su recibo'
);
select is(
  (select o -> 'anulacion' ->> 'anulado_por' from jsonb_array_elements((select r from t_an where n = 'lista')) o
   where (o ->> 'orden_id')::bigint = pg_temp.orden('B')),
  'Admin Anula Prueba', 'CA3: recepción ve el nombre del admin que anuló'
);
select is(
  (select o -> 'anulacion' from jsonb_array_elements((select r from t_an where n = 'lista')) o
   where (o ->> 'orden_id')::bigint = pg_temp.orden('E')),
  'null'::jsonb, 'una orden vigente no trae anulación'
);
select is(
  (select count(*)::int from public.orden where paciente_id = (select id from public.paciente where identificacion = 'ANULATEST01') and estado_pago = 'ANULADO'),
  4, 'CA3: las anuladas siguen en la tabla (nada se borra)'
);
select throws_ok(
  $$ select public.ordenes_paciente(1, 0) $$, '22023', null, 'el límite está entre 1 y 100'
);

-- ---------------------------------------------------------------------------
-- Sin escritura directa y sin borrado
-- ---------------------------------------------------------------------------
select throws_ok(
  format($$ insert into public.devolucion (orden_id, pago_id, sesion_id, metodo, monto, motivo)
            select orden_id, id, sesion_id, metodo, monto, 'x' from public.pago where orden_id = %s $$, pg_temp.orden('B')),
  '42501', null, 'recepción no crea devoluciones por escritura directa'
);
select throws_ok(
  format($$ update public.orden set estado_pago = 'ANULADO' where id = %s $$, pg_temp.orden('E')),
  '42501', null, 'recepción no anula órdenes por escritura directa'
);
select pg_temp.como('00000000-0000-4000-e000-000000000001');
select throws_ok(
  $$ delete from public.devolucion $$, '42501', null, 'ni el admin borra devoluciones'
);
reset role;
select throws_ok(
  $$ delete from public.devolucion $$, '42501', null, 'el trigger impide borrar devoluciones incluso al dueño'
);
select throws_ok(
  format($$ insert into public.devolucion (orden_id, pago_id, sesion_id, metodo, monto, motivo)
            select orden_id, id, sesion_id, metodo, monto, 'x' from public.pago where orden_id = %s $$, pg_temp.orden('A')),
  '23505', null, 'un pago se devuelve una sola vez'
);
select is(
  (select count(*)::int from public.orden where id = pg_temp.orden('E') and estado_pago = 'PENDIENTE'),
  1, 'la orden E sigue vigente'
);

select * from finish();
rollback;
