-- pgTAP — M1-04: apertura de caja, pagos mixtos, descuento autorizado y recibo
-- con adaptador fiscal INTERNO.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(74);

-- ---------------------------------------------------------------------------
-- Estructura
-- ---------------------------------------------------------------------------
select has_table('public', 'sesion_caja', 'existe sesion_caja');
select has_table('public', 'pago', 'existe pago');
select has_table('public', 'recibo', 'existe recibo');
select has_function('public', 'abrir_caja', array['numeric'], 'existe la RPC abrir_caja');
select has_function('public', 'caja_actual', array[]::text[], 'existe la RPC caja_actual');
select has_function('public', 'registrar_pagos', array['bigint', 'jsonb'], 'existe la RPC registrar_pagos');
select has_function('public', 'aplicar_descuento', array['bigint', 'numeric', 'text'], 'existe la RPC aplicar_descuento');
select has_function('app', 'emitir_comprobante', array['bigint', 'bigint'], 'existe app.emitir_comprobante (punto de extensión SRI)');
select is(
  (select bool_and(prosecdef) from pg_proc
   where oid in ('public.abrir_caja(numeric)'::regprocedure, 'public.caja_actual()'::regprocedure,
                 'public.registrar_pagos(bigint, jsonb)'::regprocedure,
                 'public.aplicar_descuento(bigint, numeric, text)'::regprocedure)),
  true, 'las RPC de caja son SECURITY DEFINER'
);
select is(
  (select bool_and(provolatile = 'v') from pg_proc
   where oid in ('public.abrir_caja(numeric)'::regprocedure, 'public.caja_actual()'::regprocedure,
                 'public.registrar_pagos(bigint, jsonb)'::regprocedure,
                 'public.aplicar_descuento(bigint, numeric, text)'::regprocedure,
                 'app.sesion_caja_abierta()'::regprocedure)),
  true, 'las funciones que validan y lanzan errores son VOLATILE'
);
select col_type_is('public', 'pago', 'monto', 'numeric(12,2)', 'monto del pago en NUMERIC(12,2)');
select col_type_is('public', 'sesion_caja', 'fondo_inicial', 'numeric(12,2)', 'fondo inicial en NUMERIC(12,2)');
select col_type_is('public', 'recibo', 'total', 'numeric(12,2)', 'total del recibo en NUMERIC(12,2)');
select is(app.proveedor_fiscal(), 'INTERNO', 'el proveedor fiscal del MVP es INTERNO');
select ok(
  not has_function_privilege('authenticated', 'app.emitir_comprobante(bigint, bigint)', 'execute'),
  'el frontend no puede emitir recibos directamente'
);

-- ---------------------------------------------------------------------------
-- Datos de prueba (ficticios)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-d000-000000000001', 'admin.caja@ejemplo.test'),
  ('00000000-0000-4000-d000-000000000002', 'recepcion.caja@ejemplo.test'),
  ('00000000-0000-4000-d000-000000000003', 'recepcion2.caja@ejemplo.test'),
  ('00000000-0000-4000-d000-000000000004', 'tecnico.caja@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area) values
  ('00000000-0000-4000-d000-000000000001', 'Admin Caja Prueba', 'admin', null),
  ('00000000-0000-4000-d000-000000000002', 'Recepción Caja Prueba', 'recepcion', null),
  ('00000000-0000-4000-d000-000000000003', 'Recepción 2 Caja Prueba', 'recepcion', null),
  ('00000000-0000-4000-d000-000000000004', 'Técnico Caja Prueba', 'tecnico', 'LAB');
insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono, direccion) values
  ('PASAPORTE', 'CAJATEST01', 'Rosa', 'Caja Ficticia', 'F', date '1991-02-03', '0990000101', 'Calle Ficticia 10');
-- Servicios de prueba con precios redondos (ficticios).
insert into public.servicio (codigo, nombre, area, precio, tiempo_entrega, horas_estimadas) values
  ('TEST-CAJA-30', 'Servicio de prueba caja 30', 'LAB', 30.00, 'RUTINA', 24),
  ('TEST-CAJA-25', 'Servicio de prueba caja 25', 'ECO', 25.00, 'RUTINA', 24);

create temp table t_caja (n text primary key, r jsonb) on commit drop;
grant select, insert on t_caja to authenticated;

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-d000-000000000002","role":"authenticated"}';

-- Cuatro órdenes de la recepcionista: A, B y D de $30, C de $25.
insert into t_caja values ('A', public.crear_orden(
  (select id from public.paciente where identificacion = 'CAJATEST01'),
  array[(select id from public.servicio where codigo = 'TEST-CAJA-30')]));
insert into t_caja values ('B', public.crear_orden(
  (select id from public.paciente where identificacion = 'CAJATEST01'),
  array[(select id from public.servicio where codigo = 'TEST-CAJA-30')]));
insert into t_caja values ('C', public.crear_orden(
  (select id from public.paciente where identificacion = 'CAJATEST01'),
  array[(select id from public.servicio where codigo = 'TEST-CAJA-25')]));
insert into t_caja values ('D', public.crear_orden(
  (select id from public.paciente where identificacion = 'CAJATEST01'),
  array[(select id from public.servicio where codigo = 'TEST-CAJA-30')]));

create function pg_temp.orden(p_n text) returns bigint language sql
as $$ select (r ->> 'orden_id')::bigint from t_caja where n = p_n $$;

-- ---------------------------------------------------------------------------
-- CA3: sin sesión abierta no se cobra
-- ---------------------------------------------------------------------------
select is(public.caja_actual(), null, 'caja_actual devuelve NULL si no abrió la caja');
select throws_ok(
  format($$ select public.registrar_pagos(%s, '[{"metodo":"EFECTIVO","monto":"30.00"}]') $$, pg_temp.orden('A')),
  'P0001', 'Abra la caja primero.', 'CA3: sin caja abierta el cobro se rechaza con "Abra la caja primero"'
);

-- ---------------------------------------------------------------------------
-- Apertura de caja
-- ---------------------------------------------------------------------------
select throws_ok($$ select public.abrir_caja(-1) $$, '22023', null, 'el fondo inicial no puede ser negativo');
select throws_ok($$ select public.abrir_caja(10.555) $$, '22023', null, 'el fondo inicial tiene hasta 2 decimales');
select throws_ok($$ select public.abrir_caja(null) $$, '22023', null, 'el fondo inicial es obligatorio');

insert into t_caja values ('caja', public.abrir_caja(50.00));
select results_eq(
  $$ select s.cajero_id, s.jornada = app.hoy(), s.fondo_inicial, s.estado
     from public.sesion_caja s where s.id = (select (r ->> 'sesion_id')::bigint from t_caja where n = 'caja') $$,
  $$ values ('00000000-0000-4000-d000-000000000002'::uuid, true, 50.00::numeric, 'ABIERTA'::text) $$,
  'abrir_caja crea la sesión ABIERTA del cajero en la jornada de hoy con su fondo inicial'
);
select is(
  (public.caja_actual() ->> 'puede_cobrar')::boolean, true,
  'caja_actual indica que puede cobrar'
);
select throws_ok($$ select public.abrir_caja(20) $$, 'P0001', 'Ya tiene la caja abierta hoy.',
  'una sola sesión por cajero y jornada');

-- ---------------------------------------------------------------------------
-- CA2: transferencia sin referencia → se rechaza
-- ---------------------------------------------------------------------------
select throws_ok(
  format($$ select public.registrar_pagos(%s, '[{"metodo":"TRANSFERENCIA","monto":"30.00"}]') $$, pg_temp.orden('A')),
  '22023', 'Ingrese el número de referencia de la transferencia.', 'CA2: transferencia sin referencia se rechaza'
);
select throws_ok(
  format($$ select public.registrar_pagos(%s, '[{"metodo":"TRANSFERENCIA","monto":"30.00","referencia":"   "}]') $$, pg_temp.orden('A')),
  '22023', 'Ingrese el número de referencia de la transferencia.', 'CA2: una referencia en blanco cuenta como vacía'
);
select is(
  (select count(*)::int from public.pago where orden_id = pg_temp.orden('A')), 0,
  'un cobro rechazado no deja pagos'
);

-- Otras validaciones
select throws_ok(
  format($$ select public.registrar_pagos(%s, '[{"metodo":"TARJETA","monto":"30.00"}]') $$, pg_temp.orden('A')),
  '22023', null, 'solo efectivo o transferencia'
);
select throws_ok(
  format($$ select public.registrar_pagos(%s, '[{"metodo":"EFECTIVO","monto":"0"}]') $$, pg_temp.orden('A')),
  '22023', null, 'el monto debe ser mayor que cero'
);
select throws_ok(
  format($$ select public.registrar_pagos(%s, '[{"metodo":"EFECTIVO","monto":"-5"}]') $$, pg_temp.orden('A')),
  '22023', null, 'el monto no puede ser negativo'
);
select throws_ok(
  format($$ select public.registrar_pagos(%s, '[{"metodo":"EFECTIVO","monto":"10.001"}]') $$, pg_temp.orden('A')),
  '22023', null, 'el monto tiene hasta 2 decimales'
);
select throws_ok(
  format($$ select public.registrar_pagos(%s, '[]') $$, pg_temp.orden('A')),
  '22023', null, 'sin pagos no se registra nada'
);
select throws_ok(
  format($$ select public.registrar_pagos(%s, '{"metodo":"EFECTIVO"}') $$, pg_temp.orden('A')),
  '22023', null, 'p_pagos debe ser una lista'
);
select throws_ok(
  format($$ select public.registrar_pagos(%s, '[{"metodo":"EFECTIVO","monto":"20.00"},{"metodo":"EFECTIVO","monto":"10.01"}]') $$, pg_temp.orden('A')),
  'P0001', 'Los pagos superan el saldo pendiente de la orden ($30.00).', 'no se cobra más que el saldo'
);
select throws_ok(
  $$ select public.registrar_pagos(999999999, '[{"metodo":"EFECTIVO","monto":"1.00"}]') $$,
  'P0002', null, 'orden inexistente'
);

-- ---------------------------------------------------------------------------
-- CA1: $30 = $10 efectivo + $20 transferencia → PAGADO + recibo
-- ---------------------------------------------------------------------------
insert into t_caja values ('pagoA', public.registrar_pagos(pg_temp.orden('A'),
  '[{"metodo":"efectivo","monto":"10.00"},{"metodo":"TRANSFERENCIA","monto":20,"referencia":" BCO-123456 "}]'));

select is(
  (select estado_pago from public.orden where id = pg_temp.orden('A')), 'PAGADO',
  'CA1: la orden pagada con efectivo + transferencia queda PAGADO'
);
select results_eq(
  $$ select metodo, monto, referencia, sesion_id = (select (r ->> 'sesion_id')::bigint from t_caja where n = 'caja'), created_by
     from public.pago where orden_id = pg_temp.orden('A') order by id $$,
  $$ values ('EFECTIVO'::text, 10.00::numeric, null::text, true, '00000000-0000-4000-d000-000000000002'::uuid),
            ('TRANSFERENCIA', 20.00, 'BCO-123456', true, '00000000-0000-4000-d000-000000000002'::uuid) $$,
  'CA1: se guardan los dos pagos en la sesión del cajero (método en mayúsculas, referencia sin espacios)'
);
select results_eq(
  $$ select r.numero ~ '^REC-[0-9]{6}$', r.total, r.proveedor_fiscal, r.ref_fiscal, r.emitido_por, r.anulado_at
     from public.recibo r where r.orden_id = pg_temp.orden('A') $$,
  $$ values (true, 30.00::numeric, 'INTERNO'::text, null::text, '00000000-0000-4000-d000-000000000002'::uuid, null::timestamptz) $$,
  'CA1: se emite un recibo REC-000001 por $30 con el proveedor INTERNO'
);
select is(
  (select r -> 'recibo' ->> 'numero' from t_caja where n = 'pagoA'),
  (select numero from public.recibo where orden_id = pg_temp.orden('A')),
  'registrar_pagos devuelve el número de recibo'
);
select is(
  (select (r ->> 'saldo')::numeric from t_caja where n = 'pagoA'), 0.00,
  'registrar_pagos devuelve saldo 0'
);
select throws_ok(
  format($$ select public.registrar_pagos(%s, '[{"metodo":"EFECTIVO","monto":"1.00"}]') $$, pg_temp.orden('A')),
  'P0001', 'La orden ya está pagada.', 'una orden pagada no se vuelve a cobrar'
);

-- ---------------------------------------------------------------------------
-- CA4: pagos que suman menos del total → PENDIENTE (sin recibo); luego se completa
-- ---------------------------------------------------------------------------
insert into t_caja values ('pagoB1', public.registrar_pagos(pg_temp.orden('B'),
  '[{"metodo":"EFECTIVO","monto":"12.50"}]'));
select is(
  (select estado_pago from public.orden where id = pg_temp.orden('B')), 'PENDIENTE',
  'CA4: con pagos menores al total la orden queda PENDIENTE'
);
select is(
  (select count(*)::int from public.recibo where orden_id = pg_temp.orden('B')), 0,
  'CA4: una orden pendiente no tiene recibo'
);
select results_eq(
  $$ select (r ->> 'pagado')::numeric, (r ->> 'saldo')::numeric, r -> 'recibo' from t_caja where n = 'pagoB1' $$,
  $$ values (12.50::numeric, 17.50::numeric, 'null'::jsonb) $$,
  'CA4: registrar_pagos devuelve lo pagado, el saldo y recibo null'
);
select throws_ok(
  format($$ select public.registrar_pagos(%s, '[{"metodo":"EFECTIVO","monto":"17.51"}]') $$, pg_temp.orden('B')),
  'P0001', 'Los pagos superan el saldo pendiente de la orden ($17.50).', 'el segundo pago no puede superar el saldo'
);

-- Otra recepcionista, con su propia caja, completa el pago.
set local request.jwt.claims = '{"sub":"00000000-0000-4000-d000-000000000003","role":"authenticated"}';
select throws_ok(
  format($$ select public.registrar_pagos(%s, '[{"metodo":"EFECTIVO","monto":"17.50"}]') $$, pg_temp.orden('B')),
  'P0001', 'Abra la caja primero.', 'la caja de otro cajero no sirve para cobrar'
);
select lives_ok($$ select public.abrir_caja(0) $$, 'la segunda recepcionista abre su caja con fondo 0');
insert into t_caja values ('pagoB2', public.registrar_pagos(pg_temp.orden('B'),
  '[{"metodo":"TRANSFERENCIA","monto":"17.50","referencia":"TRF-0001"}]'));
select is(
  (select estado_pago from public.orden where id = pg_temp.orden('B')), 'PAGADO',
  'al completar el total la orden pasa a PAGADO'
);
select is(
  (select count(distinct sesion_id)::int from public.pago where orden_id = pg_temp.orden('B')), 2,
  'cada pago queda en la sesión de quien lo cobró'
);
select is(
  (select count(*)::int from public.sesion_caja), 1,
  'recepción solo ve su propia sesión de caja'
);

-- Recibos correlativos sin saltos
select is(
  (select substr(rb.numero, 5)::int - substr(ra.numero, 5)::int
   from public.recibo ra, public.recibo rb
   where ra.orden_id = pg_temp.orden('A') and rb.orden_id = pg_temp.orden('B')),
  1, 'los recibos son correlativos (REC-000001, REC-000002)'
);

-- ---------------------------------------------------------------------------
-- Descuento: solo admin, con motivo, antes del primer pago
-- ---------------------------------------------------------------------------
set local request.jwt.claims = '{"sub":"00000000-0000-4000-d000-000000000002","role":"authenticated"}';
select throws_ok(
  format($$ select public.aplicar_descuento(%s, 5, 'Promoción') $$, pg_temp.orden('C')),
  '42501', null, 'recepción no aplica descuentos'
);

set local request.jwt.claims = '{"sub":"00000000-0000-4000-d000-000000000001","role":"authenticated"}';
select throws_ok(
  format($$ select public.aplicar_descuento(%s, 5, '  ') $$, pg_temp.orden('C')),
  '22023', 'Indique el motivo del descuento.', 'el descuento exige motivo'
);
select throws_ok(
  format($$ select public.aplicar_descuento(%s, 25.01, 'Demasiado') $$, pg_temp.orden('C')),
  '22023', null, 'el descuento no supera el subtotal'
);
select throws_ok(
  format($$ select public.aplicar_descuento(%s, 5, 'Tarde') $$, pg_temp.orden('A')),
  'P0001', 'La orden ya está pagada.', 'no se descuenta una orden pagada'
);
select lives_ok(
  format($$ select public.aplicar_descuento(%s, 5, 'Paciente   de la tercera edad') $$, pg_temp.orden('C')),
  'el admin aplica un descuento con motivo'
);
select results_eq(
  $$ select descuento, total, descuento_motivo, descuento_autorizado_por from public.orden where id = pg_temp.orden('C') $$,
  $$ values (5.00::numeric, 20.00::numeric, 'Paciente de la tercera edad'::text, '00000000-0000-4000-d000-000000000001'::uuid) $$,
  'el descuento baja el total y registra motivo y autorizador (admin)'
);

-- Con el descuento, la orden C se paga con $20 (el admin también necesita caja abierta).
select throws_ok(
  format($$ select public.registrar_pagos(%s, '[{"metodo":"EFECTIVO","monto":"20.00"}]') $$, pg_temp.orden('C')),
  'P0001', 'Abra la caja primero.', 'el admin también necesita su caja abierta para cobrar'
);
select lives_ok($$ select public.abrir_caja(10) $$, 'el admin abre su caja');
select lives_ok(
  format($$ select public.registrar_pagos(%s, '[{"metodo":"EFECTIVO","monto":"5.00"}]') $$, pg_temp.orden('C')),
  'pago parcial de la orden con descuento'
);
select throws_ok(
  format($$ select public.aplicar_descuento(%s, 0) $$, pg_temp.orden('C')),
  'P0001', 'No se puede cambiar el descuento de una orden que ya tiene pagos registrados.',
  'con pagos registrados el descuento ya no cambia'
);
select lives_ok(
  format($$ select public.registrar_pagos(%s, '[{"metodo":"EFECTIVO","monto":"15.00"}]') $$, pg_temp.orden('C')),
  'se completa el total con descuento'
);
select results_eq(
  $$ select o.estado_pago, r.total from public.orden o join public.recibo r on r.orden_id = o.id where o.id = pg_temp.orden('C') $$,
  $$ values ('PAGADO'::text, 20.00::numeric) $$,
  'el recibo lleva el total con descuento'
);

-- Descuento del 100 %: se registra el pago con lista vacía y sale recibo de $0.
select lives_ok(
  format($$ select public.aplicar_descuento(%s, 30, 'Cortesía autorizada') $$, pg_temp.orden('D')),
  'descuento total'
);
select lives_ok(
  format($$ select public.registrar_pagos(%s, '[]') $$, pg_temp.orden('D')),
  'una orden con total 0 se cierra sin pagos'
);
select results_eq(
  $$ select o.estado_pago, r.total from public.orden o join public.recibo r on r.orden_id = o.id where o.id = pg_temp.orden('D') $$,
  $$ values ('PAGADO'::text, 0.00::numeric) $$,
  'orden con total 0 queda PAGADO con recibo de $0'
);
select is((select count(*)::int from public.sesion_caja), 3, 'el admin ve todas las sesiones de caja');

-- ---------------------------------------------------------------------------
-- Permisos y RLS
-- ---------------------------------------------------------------------------
set local request.jwt.claims = '{"sub":"00000000-0000-4000-d000-000000000004","role":"authenticated"}';
select throws_ok($$ select public.abrir_caja(10) $$, '42501', null, 'un técnico no abre caja');
select throws_ok(
  format($$ select public.registrar_pagos(%s, '[]') $$, pg_temp.orden('A')),
  '42501', null, 'un técnico no cobra'
);
select is(
  (select count(*)::int from public.pago) + (select count(*)::int from public.recibo) + (select count(*)::int from public.sesion_caja),
  0, 'un técnico no ve pagos, recibos ni sesiones de caja'
);

set local request.jwt.claims = '{"sub":"00000000-0000-4000-d000-000000000002","role":"authenticated"}';
select throws_ok(
  $$ insert into public.pago (orden_id, sesion_id, metodo, monto) values (1, 1, 'EFECTIVO', 1) $$,
  '42501', null, 'nadie inserta pagos directo'
);
select throws_ok(
  $$ update public.recibo set total = 0 $$,
  '42501', null, 'nadie modifica recibos directo'
);

set local role anon;
select throws_ok($$ select * from public.pago $$, '42501', null, 'anon no lee pagos');
reset role;

-- Integridad en la tabla (red de seguridad)
select throws_ok(
  format($$ insert into public.pago (orden_id, sesion_id, metodo, monto) values (%s, (select min(id) from public.sesion_caja), 'TRANSFERENCIA', 1) $$, pg_temp.orden('B')),
  '23514', null, 'CHECK: una transferencia sin referencia no entra ni por SQL directo'
);
select throws_ok($$ delete from public.recibo $$, '42501', null, 'los recibos no se borran');

select * from finish();
rollback;
