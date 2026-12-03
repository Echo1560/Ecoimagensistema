-- pgTAP — M2-01: arqueo por denominación, cuadre, cierre, bloqueo post-cierre y
-- reapertura (RF-19, RF-20, RF-21, RF-24, RNF-04) + anulación solo del día para
-- Recepción (requisito de la revisión de M1-09).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(75);

-- ---------------------------------------------------------------------------
-- Estructura
-- ---------------------------------------------------------------------------
select has_table('public', 'cierre_caja', 'existe cierre_caja');
select has_table('public', 'conteo_denominacion', 'existe conteo_denominacion');
select has_table('public', 'reapertura_caja', 'existe reapertura_caja');
select has_function('public', 'cerrar_caja', array['bigint', 'jsonb', 'text'], 'existe la RPC cerrar_caja');
select has_function('public', 'reabrir_caja', array['bigint', 'text'], 'existe la RPC reabrir_caja');
select has_function('public', 'cuadre_caja', array['bigint'], 'existe la RPC cuadre_caja');
select is(
  (select bool_and(prosecdef and provolatile = 'v') from pg_proc
   where oid in ('public.cerrar_caja(bigint, jsonb, text)'::regprocedure,
                 'public.reabrir_caja(bigint, text)'::regprocedure,
                 'public.cuadre_caja(bigint)'::regprocedure)),
  true, 'las RPC de cierre son SECURITY DEFINER y VOLATILE'
);
select col_type_is('public', 'cierre_caja', 'diferencia', 'numeric(12,2)', 'diferencia en NUMERIC(12,2)');
select col_type_is('public', 'conteo_denominacion', 'subtotal', 'numeric(12,2)', 'subtotal del conteo en NUMERIC(12,2)');
select is(
  (select bool_and(relrowsecurity) from pg_class
   where oid in ('public.cierre_caja'::regclass, 'public.conteo_denominacion'::regclass, 'public.reapertura_caja'::regclass)),
  true, 'las tablas de cierre tienen RLS'
);
select ok(
  not has_function_privilege('anon', 'public.cerrar_caja(bigint, jsonb, text)', 'execute')
  and not has_function_privilege('anon', 'public.reabrir_caja(bigint, text)', 'execute'),
  'anon no puede cerrar ni reabrir cajas'
);
select ok(
  not has_function_privilege('authenticated', 'app.cuadre_caja(bigint)', 'execute'),
  'el frontend no ejecuta la fórmula interna directamente'
);

-- ---------------------------------------------------------------------------
-- Datos de prueba (ficticios)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-f000-000000000001', 'admin.cierre@ejemplo.test'),
  ('00000000-0000-4000-f000-000000000002', 'recepcion.cierre@ejemplo.test'),
  ('00000000-0000-4000-f000-000000000003', 'recepcion2.cierre@ejemplo.test'),
  ('00000000-0000-4000-f000-000000000004', 'tecnico.cierre@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area) values
  ('00000000-0000-4000-f000-000000000001', 'Admin Cierre Prueba', 'admin', null),
  ('00000000-0000-4000-f000-000000000002', 'Recepción Cierre Prueba', 'recepcion', null),
  ('00000000-0000-4000-f000-000000000003', 'Recepción 2 Cierre Prueba', 'recepcion', null),
  ('00000000-0000-4000-f000-000000000004', 'Técnico Cierre Prueba', 'tecnico', 'LAB');
insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono, direccion) values
  ('PASAPORTE', 'CIERRETEST01', 'Mario', 'Cierre Ficticio', 'M', date '1979-02-11', '0990000303', 'Calle Ficticia 30');
insert into public.servicio (codigo, nombre, area, precio, tiempo_entrega, horas_estimadas) values
  ('TEST-CIERRE-100', 'Servicio de prueba cierre 100', 'LAB', 100.00, 'RUTINA', 24),
  ('TEST-CIERRE-20', 'Servicio de prueba cierre 20', 'LAB', 20.00, 'RUTINA', 24),
  ('TEST-CIERRE-30', 'Servicio de prueba cierre 30', 'ECO', 30.00, 'RUTINA', 24);

create temp table t_ci (n text primary key, r jsonb) on commit drop;
grant select, insert on t_ci to authenticated;

create function pg_temp.v(p_n text, p_k text) returns text language sql
as $$ select r ->> p_k from t_ci where n = p_n $$;
create function pg_temp.orden(p_n text) returns bigint language sql
as $$ select (r ->> 'orden_id')::bigint from t_ci where n = p_n $$;
create function pg_temp.nueva_orden(p_n text, p_servicio text) returns void language sql
as $$ insert into t_ci values (p_n, public.crear_orden(
        (select id from public.paciente where identificacion = 'CIERRETEST01'),
        array[(select id from public.servicio where codigo = p_servicio)])) $$;
create function pg_temp.como(p_uid text) returns void language sql
as $$ select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p_uid), true) $$;

set local role authenticated;

-- Recepción 1: fondo $50, cobros en efectivo $100 + $20, transferencia $30;
-- anula la orden de $20 → devolución en efectivo de $20.
select pg_temp.como('00000000-0000-4000-f000-000000000002');
insert into t_ci values ('caja1', public.abrir_caja(50.00));
select pg_temp.nueva_orden('A', 'TEST-CIERRE-100');
select pg_temp.nueva_orden('B', 'TEST-CIERRE-20');
select pg_temp.nueva_orden('C', 'TEST-CIERRE-30');
select pg_temp.nueva_orden('D', 'TEST-CIERRE-20');
select public.registrar_pagos(pg_temp.orden('A'), '[{"metodo":"EFECTIVO","monto":"100.00"}]');
select public.registrar_pagos(pg_temp.orden('B'), '[{"metodo":"EFECTIVO","monto":"20.00"}]');
select public.registrar_pagos(pg_temp.orden('C'), '[{"metodo":"TRANSFERENCIA","monto":"30.00","referencia":"BCO-FICT-9"}]');
select public.anular_orden(pg_temp.orden('B'), 'Paciente desistió');

-- Recepción 2: su propia caja con $10.
select pg_temp.como('00000000-0000-4000-f000-000000000003');
insert into t_ci values ('caja2', public.abrir_caja(10.00));

select pg_temp.como('00000000-0000-4000-f000-000000000002');

-- ---------------------------------------------------------------------------
-- Cuadre en vivo
-- ---------------------------------------------------------------------------
insert into t_ci values ('cuadre1', public.cuadre_caja(pg_temp.v('caja1', 'sesion_id')::bigint));
select results_eq(
  $$ select (r ->> 'fondo_inicial')::numeric, (r ->> 'pagos_efectivo')::numeric, (r ->> 'pagos_transferencia')::numeric,
            (r ->> 'devoluciones_efectivo')::numeric, (r ->> 'egresos_efectivo')::numeric,
            (r ->> 'ingresos_efectivo')::numeric, (r ->> 'efectivo_esperado')::numeric
     from t_ci where n = 'cuadre1' $$,
  $$ values (50.00::numeric, 120.00::numeric, 30.00::numeric, 20.00::numeric, 0::numeric, 0::numeric, 150.00::numeric) $$,
  'cuadre en vivo: fondo + efectivo − devoluciones en efectivo (la transferencia no cuenta)'
);

-- ---------------------------------------------------------------------------
-- Seguridad
-- ---------------------------------------------------------------------------
select pg_temp.como('00000000-0000-4000-f000-000000000004');
select throws_ok(
  format($$ select public.cerrar_caja(%s, '[]') $$, pg_temp.v('caja1', 'sesion_id')),
  '42501', 'No tiene permisos para realizar esta operación.', 'un técnico no puede cerrar una caja'
);
select throws_ok(
  format($$ select public.cuadre_caja(%s) $$, pg_temp.v('caja1', 'sesion_id')),
  '42501', 'No tiene permisos para realizar esta operación.', 'un técnico no puede ver el cuadre'
);

select pg_temp.como('00000000-0000-4000-f000-000000000003');
select throws_ok(
  format($$ select public.cuadre_caja(%s) $$, pg_temp.v('caja1', 'sesion_id')),
  'P0002', 'No se encontró la sesión de caja.', 'recepción no ve el cuadre de otra cajera'
);
select throws_ok(
  format($$ select public.cerrar_caja(%s, '[]') $$, pg_temp.v('caja1', 'sesion_id')),
  'P0002', 'No se encontró la sesión de caja.', 'recepción no cierra la caja de otra cajera'
);
select throws_ok(
  format($$ select public.reabrir_caja(%s, 'Sin permiso') $$, pg_temp.v('caja2', 'sesion_id')),
  '42501', 'No tiene permisos para realizar esta operación.', 'recepción no puede reabrir (ni su propia caja)'
);
select throws_ok(
  $$ insert into public.cierre_caja (sesion_id, numero, fondo_inicial, pagos_efectivo, pagos_transferencia,
       devoluciones_efectivo, devoluciones_transferencia, egresos_efectivo, ingresos_efectivo,
       efectivo_esperado, efectivo_contado, diferencia)
     values (1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0) $$,
  '42501', null, 'nadie escribe cierre_caja directamente'
);

select pg_temp.como('00000000-0000-4000-f000-000000000002');

-- ---------------------------------------------------------------------------
-- Validaciones del conteo
-- ---------------------------------------------------------------------------
select throws_ok(
  format($$ select public.cerrar_caja(%s, null) $$, pg_temp.v('caja1', 'sesion_id')),
  '22023', 'El conteo de billetes y monedas no es válido.', 'el conteo es obligatorio'
);
select throws_ok(
  format($$ select public.cerrar_caja(%s, '[{"tipo":"BILLETE","denominacion":"3","cantidad":1}]') $$, pg_temp.v('caja1', 'sesion_id')),
  '22023', 'Denominación no válida en el conteo: billete de $3.00.', 'no existe el billete de $3'
);
select throws_ok(
  format($$ select public.cerrar_caja(%s, '[{"tipo":"MONEDA","denominacion":"0.02","cantidad":1}]') $$, pg_temp.v('caja1', 'sesion_id')),
  '22023', 'Denominación no válida en el conteo: moneda de $0.02.', 'no existe la moneda de 2 centavos'
);
select throws_ok(
  format($$ select public.cerrar_caja(%s, '[{"tipo":"BILLETE","denominacion":"20","cantidad":1},{"tipo":"BILLETE","denominacion":"20.00","cantidad":2}]') $$,
         pg_temp.v('caja1', 'sesion_id')),
  '22023', 'La denominación billete de $20.00 está repetida en el conteo.', 'una denominación no se repite'
);
select throws_ok(
  format($$ select public.cerrar_caja(%s, '[{"tipo":"BILLETE","denominacion":"20","cantidad":-1}]') $$, pg_temp.v('caja1', 'sesion_id')),
  '22023', 'La cantidad de cada billete o moneda debe ser un número entero entre 0 y 100000.', 'la cantidad no es negativa'
);
select throws_ok(
  format($$ select public.cerrar_caja(%s, '[{"tipo":"MONEDA","denominacion":"0.25","cantidad":"1.5"}]') $$, pg_temp.v('caja1', 'sesion_id')),
  '22023', 'La cantidad de cada billete o moneda debe ser un número entero entre 0 y 100000.', 'la cantidad es entera'
);
select throws_ok(
  format($$ select public.cerrar_caja(%s, '[{"denominacion":"20","cantidad":5}]') $$, pg_temp.v('caja1', 'sesion_id')),
  '22023', 'Tipo no válido en el conteo (BILLETE o MONEDA).', 'un ítem sin tipo se rechaza (no se suma al contado)'
);
select throws_ok(
  format($$ select public.cerrar_caja(%s, '[{"tipo":null,"denominacion":"20","cantidad":5}]') $$, pg_temp.v('caja1', 'sesion_id')),
  '22023', 'Tipo no válido en el conteo (BILLETE o MONEDA).', 'un ítem con tipo null se rechaza'
);
select throws_ok(
  format($$ select public.cerrar_caja(%s, '[{"tipo":"CHEQUE","denominacion":"20","cantidad":5}]') $$, pg_temp.v('caja1', 'sesion_id')),
  '22023', 'Tipo no válido en el conteo (BILLETE o MONEDA).', 'un tipo desconocido se rechaza'
);
select is(
  (select estado from public.sesion_caja where id = pg_temp.v('caja1', 'sesion_id')::bigint),
  'ABIERTA', 'un conteo inválido no cierra la caja'
);

-- ---------------------------------------------------------------------------
-- CA1: fondo $50, cobros en efectivo $120, devolución $20, se cuentan $148
--      → esperado $150, diferencia −$2.00 (faltante)
-- ---------------------------------------------------------------------------
-- $148.00 = 1×100 + 2×20 + 1×5 + 2 billetes de $1 + 3×0.25 + 2×0.10 + 1×0.05
insert into t_ci values ('cierre1', public.cerrar_caja(
  pg_temp.v('caja1', 'sesion_id')::bigint,
  '[{"tipo":"BILLETE","denominacion":"100","cantidad":1},
    {"tipo":"BILLETE","denominacion":"20","cantidad":2},
    {"tipo":"BILLETE","denominacion":"5","cantidad":1},
    {"tipo":"billete","denominacion":"1","cantidad":"2"},
    {"tipo":"MONEDA","denominacion":"0.25","cantidad":3},
    {"tipo":"MONEDA","denominacion":"0.10","cantidad":2},
    {"tipo":"MONEDA","denominacion":"0.05","cantidad":1},
    {"tipo":"MONEDA","denominacion":"1","cantidad":0}]',
  '  Faltan   dos dólares '));

select results_eq(
  $$ select (r ->> 'efectivo_esperado')::numeric, (r ->> 'efectivo_contado')::numeric,
            (r ->> 'diferencia')::numeric, r ->> 'resultado', r ->> 'estado', (r ->> 'numero')::int, r ->> 'observacion'
     from t_ci where n = 'cierre1' $$,
  $$ values (150.00::numeric, 148.00::numeric, -2.00::numeric, 'FALTANTE'::text, 'CERRADA'::text, 1, 'Faltan dos dólares'::text) $$,
  'CA1: esperado $150, contado $148, diferencia −$2.00 (FALTANTE)'
);
select results_eq(
  format($$ select fondo_inicial, pagos_efectivo, pagos_transferencia, devoluciones_efectivo,
                   efectivo_esperado, efectivo_contado, diferencia, created_by
            from public.cierre_caja where sesion_id = %s $$, pg_temp.v('caja1', 'sesion_id')),
  $$ values (50.00::numeric, 120.00::numeric, 30.00::numeric, 20.00::numeric,
             150.00::numeric, 148.00::numeric, -2.00::numeric, '00000000-0000-4000-f000-000000000002'::uuid) $$,
  'CA1: el cierre guarda el cuadre, el contado y la diferencia'
);
select is(
  (select count(*)::int from public.conteo_denominacion where cierre_id = pg_temp.v('cierre1', 'cierre_id')::bigint),
  13, 'el arqueo guarda las 13 denominaciones (las no contadas en 0)'
);
select is(
  (select sum(subtotal) from public.conteo_denominacion where cierre_id = pg_temp.v('cierre1', 'cierre_id')::bigint),
  148.00, 'la suma de los subtotales del arqueo es el contado (exacta con céntimos)'
);
select results_eq(
  format($$ select cantidad, subtotal from public.conteo_denominacion
            where cierre_id = %s and tipo = 'BILLETE' and denominacion = 1 $$, pg_temp.v('cierre1', 'cierre_id')),
  $$ values (2, 2.00::numeric) $$,
  'el billete de $1 y la moneda de $1 se cuentan por separado'
);
select is(
  jsonb_array_length((select r -> 'conteo' from t_ci where n = 'cierre1')), 13,
  'la RPC devuelve el conteo para el reporte'
);
select results_eq(
  format($$ select estado, cerrada_at is not null, cerrada_por from public.sesion_caja where id = %s $$, pg_temp.v('caja1', 'sesion_id')),
  $$ values ('CERRADA'::text, true, '00000000-0000-4000-f000-000000000002'::uuid) $$,
  'la sesión queda CERRADA con fecha y usuario'
);
select throws_ok(
  format($$ select public.cerrar_caja(%s, '[]') $$, pg_temp.v('caja1', 'sesion_id')),
  'P0001', 'Esta caja ya está cerrada.', 'una caja cerrada no se vuelve a cerrar'
);
select is(
  (select (public.caja_actual() ->> 'puede_cobrar')::boolean), false,
  'caja_actual: con la caja cerrada no puede cobrar'
);

-- ---------------------------------------------------------------------------
-- CA2: con la sesión cerrada, Recepción no registra pagos en ella
-- ---------------------------------------------------------------------------
select throws_ok(
  format($$ select public.registrar_pagos(%s, '[{"metodo":"EFECTIVO","monto":"20.00"}]') $$, pg_temp.orden('D')),
  'P0001', 'Abra la caja primero.', 'CA2: Recepción no puede cobrar con su caja cerrada'
);
select throws_ok(
  $$ select public.abrir_caja(10.00) $$,
  'P0001', 'Su caja de hoy ya se cerró. Pida al administrador que la reabra.',
  'CA2: tampoco puede abrir otra caja el mismo día'
);
select throws_ok(
  format($$ select public.anular_orden(%s, 'Intento tras el cierre') $$, pg_temp.orden('A')),
  'P0001', 'Abra la caja primero.', 'CA2: Recepción no anula nada con su caja cerrada'
);

-- Red de seguridad: el trigger bloquea cualquier escritura en la sesión cerrada,
-- aunque se salte las RPC (postgres/service_role).
reset role;
select throws_ok(
  format($$ insert into public.pago (orden_id, sesion_id, metodo, monto) values (%s, %s, 'EFECTIVO', 20.00) $$,
         pg_temp.orden('D'), pg_temp.v('caja1', 'sesion_id')),
  'P0001', 'La caja de esta sesión ya se cerró. Pida al administrador que la reabra.',
  'CA2: el trigger rechaza un pago en una sesión cerrada'
);
select throws_ok(
  format($$ update public.pago set monto = 99.00 where sesion_id = %s $$, pg_temp.v('caja1', 'sesion_id')),
  'P0001', 'La caja de esta sesión ya se cerró. Pida al administrador que la reabra.',
  'CA2: el trigger rechaza modificar un pago de una sesión cerrada'
);
select throws_ok(
  format($$ update public.pago set sesion_id = %s where sesion_id = %s $$,
         pg_temp.v('caja2', 'sesion_id'), pg_temp.v('caja1', 'sesion_id')),
  'P0001', 'La caja de esta sesión ya se cerró. Pida al administrador que la reabra.',
  'CA2: un pago no se saca de una sesión cerrada'
);
select throws_ok(
  format($$ update public.devolucion set monto = 1.00 where sesion_id = %s $$, pg_temp.v('caja1', 'sesion_id')),
  'P0001', 'La caja de esta sesión ya se cerró. Pida al administrador que la reabra.',
  'CA2: el trigger rechaza modificar una devolución de una sesión cerrada'
);
select throws_ok(
  format($$ delete from public.pago where sesion_id = %s $$, pg_temp.v('caja1', 'sesion_id')),
  '42501', null, 'un pago de una sesión cerrada tampoco se borra'
);
select throws_ok(
  format($$ delete from public.devolucion where sesion_id = %s $$, pg_temp.v('caja1', 'sesion_id')),
  '42501', null, 'una devolución de una sesión cerrada tampoco se borra'
);
select throws_ok(
  format($$ update public.conteo_denominacion set cantidad = 5 where cierre_id = %s $$, pg_temp.v('cierre1', 'cierre_id')),
  '42501', 'Este registro es histórico y no se puede modificar.', 'el arqueo es histórico: no se edita'
);
select ok(
  exists (select 1 from public.audit_log where tabla = 'public.cierre_caja' and accion = 'INSERT'
          and usuario_id = '00000000-0000-4000-f000-000000000002'),
  'el cierre queda en audit_log con la cajera'
);
select ok(
  exists (select 1 from public.audit_log where tabla = 'public.sesion_caja' and accion = 'UPDATE'
          and registro_id = pg_temp.v('caja1', 'sesion_id') and despues ->> 'estado' = 'CERRADA'),
  'el cambio de la sesión a CERRADA queda en audit_log'
);

-- ---------------------------------------------------------------------------
-- Anulación (revisión de M1-09): Recepción solo lo del día y nada de una caja
-- cerrada; el admin sí puede.
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.como('00000000-0000-4000-f000-000000000003');
select throws_ok(
  format($$ select public.anular_orden(%s, 'Cobro en caja cerrada') $$, pg_temp.orden('A')),
  'P0001', 'No se puede anular: el cobro de esta orden está en una caja ya cerrada. Pida al administrador que la anule.',
  'Recepción (con su caja abierta) no anula una orden cobrada en una caja cerrada'
);

-- Orden E creada "ayer" (se simula moviendo su jornada).
select pg_temp.nueva_orden('E', 'TEST-CIERRE-30');
reset role;
update public.orden set fecha = app.hoy() - 1 where id = pg_temp.orden('E');
set local role authenticated;
select throws_ok(
  format($$ select public.anular_orden(%s, 'Orden de ayer') $$, pg_temp.orden('E')),
  'P0001', 'Solo el administrador puede anular órdenes de días anteriores.',
  'Recepción recibe el error en español al anular una orden de ayer'
);
select is(
  (select estado_pago from public.orden where id = pg_temp.orden('E')), 'PENDIENTE',
  'la orden de ayer sigue vigente tras el rechazo'
);

select pg_temp.como('00000000-0000-4000-f000-000000000001');
insert into t_ci values ('anulaE', public.anular_orden(pg_temp.orden('E'), 'Orden de ayer duplicada'));
select is(pg_temp.v('anulaE', 'estado_pago'), 'ANULADO', 'el admin sí anula la orden de ayer');

-- Orden A (cobrada en la caja cerrada de Recepción 1): el admin la anula desde
-- su propia caja; la sesión cerrada no se toca.
insert into t_ci values ('cajaAdmin', public.abrir_caja(200.00));
insert into t_ci values ('anulaA', public.anular_orden(pg_temp.orden('A'), 'Error de registro'));
select results_eq(
  format($$ select sesion_id, metodo, monto from public.devolucion where orden_id = %s $$, pg_temp.orden('A')),
  format($$ values (%s::bigint, 'EFECTIVO'::text, 100.00::numeric) $$, pg_temp.v('cajaAdmin', 'sesion_id')),
  'el admin anula una orden de una caja cerrada; la devolución sale de su caja'
);
select is(
  (select efectivo_esperado from public.cierre_caja where sesion_id = pg_temp.v('caja1', 'sesion_id')::bigint),
  150.00, 'el cierre de la caja cerrada no cambia'
);

-- ---------------------------------------------------------------------------
-- CA3: el admin reabre con motivo y queda auditado
-- ---------------------------------------------------------------------------
select throws_ok(
  format($$ select public.reabrir_caja(%s, '   ') $$, pg_temp.v('caja1', 'sesion_id')),
  '22023', 'Indique el motivo de la reapertura.', 'la reapertura exige motivo'
);
select throws_ok(
  format($$ select public.reabrir_caja(%s, 'No está cerrada') $$, pg_temp.v('caja2', 'sesion_id')),
  'P0001', 'Solo se puede reabrir una caja cerrada.', 'solo se reabre una caja cerrada'
);
insert into t_ci values ('reap1', public.reabrir_caja(pg_temp.v('caja1', 'sesion_id')::bigint, ' Recontar   el efectivo '));
select results_eq(
  $$ select r ->> 'estado', r ->> 'motivo', (r ->> 'cierre_id')::bigint from t_ci where n = 'reap1' $$,
  format($$ values ('REABIERTA'::text, 'Recontar el efectivo'::text, %s::bigint) $$, pg_temp.v('cierre1', 'cierre_id')),
  'CA3: la sesión pasa a REABIERTA con el motivo normalizado'
);
select results_eq(
  format($$ select motivo, created_by from public.reapertura_caja where sesion_id = %s $$, pg_temp.v('caja1', 'sesion_id')),
  $$ values ('Recontar el efectivo'::text, '00000000-0000-4000-f000-000000000001'::uuid) $$,
  'CA3: la reapertura queda registrada con motivo y admin'
);

reset role;
select ok(
  exists (select 1 from public.audit_log where tabla = 'public.reapertura_caja' and accion = 'INSERT'
          and usuario_id = '00000000-0000-4000-f000-000000000001'
          and despues ->> 'motivo' = 'Recontar el efectivo'),
  'CA3: la reapertura queda en audit_log con el admin'
);
select ok(
  exists (select 1 from public.audit_log where tabla = 'public.sesion_caja' and accion = 'UPDATE'
          and registro_id = pg_temp.v('caja1', 'sesion_id') and antes ->> 'estado' = 'CERRADA'
          and despues ->> 'estado' = 'REABIERTA' and usuario_id = '00000000-0000-4000-f000-000000000001'),
  'CA3: el cambio CERRADA → REABIERTA queda en audit_log'
);
set local role authenticated;

-- Reabierta: la cajera vuelve a cobrar y cierra de nuevo (segundo cierre).
select pg_temp.como('00000000-0000-4000-f000-000000000002');
select is((select (public.caja_actual() ->> 'puede_cobrar')::boolean), true, 'con la caja reabierta puede cobrar');
select public.registrar_pagos(pg_temp.orden('D'), '[{"metodo":"EFECTIVO","monto":"20.00"}]');
insert into t_ci values ('cierre2', public.cerrar_caja(
  pg_temp.v('caja1', 'sesion_id')::bigint,
  '[{"tipo":"BILLETE","denominacion":"100","cantidad":1},{"tipo":"BILLETE","denominacion":"50","cantidad":1},{"tipo":"BILLETE","denominacion":"20","cantidad":1}]'));
select results_eq(
  $$ select (r ->> 'numero')::int, (r ->> 'efectivo_esperado')::numeric, (r ->> 'diferencia')::numeric, r ->> 'resultado'
     from t_ci where n = 'cierre2' $$,
  $$ values (2, 170.00::numeric, 0.00::numeric, 'CUADRA'::text) $$,
  'segundo cierre tras reabrir: esperado $170 (incluye el nuevo cobro), CUADRA'
);
select is(
  (select count(*)::int from public.cierre_caja where sesion_id = pg_temp.v('caja1', 'sesion_id')::bigint),
  2, 'el primer cierre se conserva como historial'
);

-- Sobrante con céntimos; el admin cierra la caja de otra cajera.
select pg_temp.como('00000000-0000-4000-f000-000000000001');
insert into t_ci values ('cierreR2', public.cerrar_caja(
  pg_temp.v('caja2', 'sesion_id')::bigint,
  '[{"tipo":"BILLETE","denominacion":"10","cantidad":1},{"tipo":"MONEDA","denominacion":"0.01","cantidad":1}]'));
select results_eq(
  $$ select (r ->> 'efectivo_esperado')::numeric, (r ->> 'efectivo_contado')::numeric,
            (r ->> 'diferencia')::numeric, r ->> 'resultado', r ->> 'cajero'
     from t_ci where n = 'cierreR2' $$,
  $$ values (10.00::numeric, 10.01::numeric, 0.01::numeric, 'SOBRANTE'::text, 'Recepción 2 Cierre Prueba'::text) $$,
  'sobrante de un centavo, exacto'
);
select is(
  (select cerrada_por from public.sesion_caja where id = pg_temp.v('caja2', 'sesion_id')::bigint),
  '00000000-0000-4000-f000-000000000001'::uuid, 'el admin puede cerrar la caja de otra cajera y queda como quien cerró'
);

-- La devolución de una orden de otra caja resta del efectivo de quien la hace.
select results_eq(
  format($$ select (c ->> 'efectivo_esperado')::numeric, (c ->> 'devoluciones_efectivo')::numeric
            from (select public.cuadre_caja(%s) c) x $$, pg_temp.v('cajaAdmin', 'sesion_id')),
  $$ values (100.00::numeric, 100.00::numeric) $$,
  'cuadre del admin: fondo $200 − devolución $100 = $100'
);

-- ---------------------------------------------------------------------------
-- RLS de lectura
-- ---------------------------------------------------------------------------
select is((select count(*)::int from public.cierre_caja where sesion_id in
          (pg_temp.v('caja1', 'sesion_id')::bigint, pg_temp.v('caja2', 'sesion_id')::bigint)),
          3, 'el admin ve todos los cierres');
select pg_temp.como('00000000-0000-4000-f000-000000000002');
select is((select count(*)::int from public.cierre_caja), 2, 'Recepción ve solo los cierres de sus sesiones');
select is((select count(*)::int from public.conteo_denominacion), 26, 'Recepción ve solo el arqueo de sus cierres');
select is((select count(*)::int from public.reapertura_caja), 1, 'Recepción ve las reaperturas de sus sesiones');
select pg_temp.como('00000000-0000-4000-f000-000000000003');
select is((select count(*)::int from public.cierre_caja), 1, 'la otra cajera solo ve el suyo');
select is((select count(*)::int from public.reapertura_caja), 0, 'la otra cajera no ve reaperturas ajenas');
select pg_temp.como('00000000-0000-4000-f000-000000000004');
select is((select count(*)::int from public.cierre_caja) + (select count(*)::int from public.conteo_denominacion),
          0, 'un técnico no ve cierres ni arqueos');

select * from finish();
rollback;
