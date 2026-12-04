-- pgTAP — M2-03: tests obligatorios de cuadre de caja y bloqueo post-cierre
-- (RF-20, RF-21, RNF-13, RNF-03). Complementa 11_cierre_caja_test.sql: cuadre
-- exacto / faltante / sobrante con pagos mixtos, devoluciones y céntimos;
-- bloqueo de cada tabla de movimientos y reapertura por el admin.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(50);

-- ---------------------------------------------------------------------------
-- Datos de prueba (ficticios)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-f300-000000000001', 'admin.m203@ejemplo.test'),
  ('00000000-0000-4000-f300-000000000002', 'recepcion.m203@ejemplo.test'),
  ('00000000-0000-4000-f300-000000000003', 'recepcion2.m203@ejemplo.test'),
  ('00000000-0000-4000-f300-000000000004', 'tecnico.m203@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area) values
  ('00000000-0000-4000-f300-000000000001', 'Admin M203 Prueba', 'admin', null),
  ('00000000-0000-4000-f300-000000000002', 'Recepción M203 Prueba', 'recepcion', null),
  ('00000000-0000-4000-f300-000000000003', 'Recepción 2 M203 Prueba', 'recepcion', null),
  ('00000000-0000-4000-f300-000000000004', 'Técnico M203 Prueba', 'tecnico', 'LAB');
insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono, direccion) values
  ('PASAPORTE', 'M203TEST01', 'Lucía', 'Cuadre Ficticio', 'F', date '1985-07-19', '0990000313', 'Calle Ficticia 31');
insert into public.servicio (codigo, nombre, area, precio, tiempo_entrega, horas_estimadas) values
  ('TEST-M203-A', 'Servicio de prueba M203 A', 'LAB', 45.35, 'RUTINA', 24),
  ('TEST-M203-B', 'Servicio de prueba M203 B', 'ECO', 12.10, 'RUTINA', 24),
  ('TEST-M203-C', 'Servicio de prueba M203 C', 'LAB', 0.20, 'RUTINA', 24),
  ('TEST-M203-D', 'Servicio de prueba M203 D', 'LAB', 7.77, 'RUTINA', 24);

create temp table t_m (n text primary key, r jsonb) on commit drop;
grant select, insert on t_m to authenticated, service_role;

create function pg_temp.v(p_n text, p_k text) returns text language sql
as $$ select r ->> p_k from t_m where n = p_n $$;
create function pg_temp.sesion(p_n text) returns bigint language sql
as $$ select (r ->> 'sesion_id')::bigint from t_m where n = p_n $$;
create function pg_temp.orden(p_n text) returns bigint language sql
as $$ select (r ->> 'orden_id')::bigint from t_m where n = p_n $$;
create function pg_temp.nueva_orden(p_n text, p_servicio text) returns void language sql
as $$ insert into t_m values (p_n, public.crear_orden(
        (select id from public.paciente where identificacion = 'M203TEST01'),
        array[(select id from public.servicio where codigo = p_servicio)])) $$;
create function pg_temp.como(p_uid text) returns void language sql
as $$ select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p_uid), true) $$;
-- Resumen del cierre devuelto por cerrar_caja.
create function pg_temp.resumen(p_n text)
returns table (numero int, esperado numeric, contado numeric, diferencia numeric, resultado text) language sql
as $$ select (r ->> 'numero')::int, (r ->> 'efectivo_esperado')::numeric, (r ->> 'efectivo_contado')::numeric,
             (r ->> 'diferencia')::numeric, r ->> 'resultado'
      from t_m where n = p_n $$;
-- Arqueo de $57.00 + las monedas indicadas.
create function pg_temp.conteo_57(p_m50 int, p_m25 int, p_m01 int) returns jsonb language sql
as $$ select format('[{"tipo":"BILLETE","denominacion":"50","cantidad":1},
                      {"tipo":"BILLETE","denominacion":"5","cantidad":1},
                      {"tipo":"BILLETE","denominacion":"2","cantidad":1},
                      {"tipo":"MONEDA","denominacion":"0.50","cantidad":%s},
                      {"tipo":"MONEDA","denominacion":"0.25","cantidad":%s},
                      {"tipo":"MONEDA","denominacion":"0.01","cantidad":%s}]', p_m50, p_m25, p_m01)::jsonb $$;

set local role authenticated;

-- Recepción 1: fondo $20.35; pagos mixtos y una orden mixta anulada.
--   efectivo: 25.15 + 12.10 + 0.20 + 0.07 = 37.52
--   transferencia: 20.20 + 7.70 = 27.90
--   devoluciones (orden D): 0.07 en efectivo y 7.70 por transferencia
--   esperado: 20.35 + 37.52 − 0.07 = 57.80
select pg_temp.como('00000000-0000-4000-f300-000000000002');
insert into t_m values ('caja1', public.abrir_caja(20.35));
select pg_temp.nueva_orden('A', 'TEST-M203-A');
select pg_temp.nueva_orden('B', 'TEST-M203-B');
select pg_temp.nueva_orden('C', 'TEST-M203-C');
select pg_temp.nueva_orden('D', 'TEST-M203-D');
select public.registrar_pagos(pg_temp.orden('A'),
  '[{"metodo":"EFECTIVO","monto":"25.15"},{"metodo":"TRANSFERENCIA","monto":"20.20","referencia":"BCO-FICT-M203-1"}]');
select public.registrar_pagos(pg_temp.orden('B'), '[{"metodo":"EFECTIVO","monto":"12.10"}]');
select public.registrar_pagos(pg_temp.orden('C'), '[{"metodo":"EFECTIVO","monto":"0.20"}]');
select public.registrar_pagos(pg_temp.orden('D'),
  '[{"metodo":"EFECTIVO","monto":"0.07"},{"metodo":"TRANSFERENCIA","monto":"7.70","referencia":"BCO-FICT-M203-2"}]');
select public.anular_orden(pg_temp.orden('D'), 'Paciente desistió');

-- ---------------------------------------------------------------------------
-- Cuadre con pagos mixtos, devoluciones y céntimos
-- ---------------------------------------------------------------------------
insert into t_m values ('vivo1', public.cuadre_caja(pg_temp.sesion('caja1')));
select results_eq(
  $$ select (r ->> 'fondo_inicial')::numeric, (r ->> 'pagos_efectivo')::numeric, (r ->> 'pagos_transferencia')::numeric,
            (r ->> 'devoluciones_efectivo')::numeric, (r ->> 'devoluciones_transferencia')::numeric,
            (r ->> 'efectivo_esperado')::numeric, (r ->> 'cantidad_pagos')::int, (r ->> 'cantidad_devoluciones')::int
     from t_m where n = 'vivo1' $$,
  $$ values (20.35::numeric, 37.52::numeric, 27.90::numeric, 0.07::numeric, 7.70::numeric, 57.80::numeric, 6, 2) $$,
  'cuadre en vivo al céntimo: ni las transferencias ni su devolución afectan el efectivo'
);

insert into t_m values ('exacto', public.cerrar_caja(pg_temp.sesion('caja1'), pg_temp.conteo_57(1, 1, 5)));
select results_eq(
  $$ select * from pg_temp.resumen('exacto') $$,
  $$ values (1, 57.80::numeric, 57.80::numeric, 0.00::numeric, 'CUADRA'::text) $$,
  'exacto: se cuentan $57.80 y cuadra'
);

select pg_temp.como('00000000-0000-4000-f300-000000000001');
select public.reabrir_caja(pg_temp.sesion('caja1'), 'Recuento 1');
select pg_temp.como('00000000-0000-4000-f300-000000000002');
insert into t_m values ('faltante', public.cerrar_caja(pg_temp.sesion('caja1'), pg_temp.conteo_57(1, 1, 4)));
select results_eq(
  $$ select * from pg_temp.resumen('faltante') $$,
  $$ values (2, 57.80::numeric, 57.79::numeric, -0.01::numeric, 'FALTANTE'::text) $$,
  'faltante de un centavo con pagos mixtos y devoluciones'
);

select pg_temp.como('00000000-0000-4000-f300-000000000001');
select public.reabrir_caja(pg_temp.sesion('caja1'), 'Recuento 2');
select pg_temp.como('00000000-0000-4000-f300-000000000002');
insert into t_m values ('sobrante', public.cerrar_caja(pg_temp.sesion('caja1'), pg_temp.conteo_57(1, 1, 6)));
select results_eq(
  $$ select * from pg_temp.resumen('sobrante') $$,
  $$ values (3, 57.80::numeric, 57.81::numeric, 0.01::numeric, 'SOBRANTE'::text) $$,
  'sobrante de un centavo con pagos mixtos y devoluciones'
);
select results_eq(
  format($$ select numero::int, pagos_efectivo, pagos_transferencia, devoluciones_efectivo, devoluciones_transferencia,
                   efectivo_esperado, efectivo_contado, diferencia
            from public.cierre_caja where sesion_id = %s order by numero $$, pg_temp.sesion('caja1')),
  $$ values (1, 37.52::numeric, 27.90::numeric, 0.07::numeric, 7.70::numeric, 57.80::numeric, 57.80::numeric, 0.00::numeric),
            (2, 37.52::numeric, 27.90::numeric, 0.07::numeric, 7.70::numeric, 57.80::numeric, 57.79::numeric, -0.01::numeric),
            (3, 37.52::numeric, 27.90::numeric, 0.07::numeric, 7.70::numeric, 57.80::numeric, 57.81::numeric, 0.01::numeric) $$,
  'cada cierre queda guardado con su resumen por método y su diferencia exacta'
);

-- 0.10 + 0.20 = 0.30 exacto (en coma flotante no cuadraría).
select pg_temp.como('00000000-0000-4000-f300-000000000003');
insert into t_m values ('caja2', public.abrir_caja(0.10));
select pg_temp.nueva_orden('E', 'TEST-M203-C');
select public.registrar_pagos(pg_temp.orden('E'), '[{"metodo":"EFECTIVO","monto":"0.20"}]');
select is(
  (public.cuadre_caja(pg_temp.sesion('caja2')) ->> 'efectivo_esperado')::numeric, 0.30,
  'fondo $0.10 + cobro $0.20 = $0.30 exactos'
);
-- Orden F: sin cobrar. Orden G: cobrada en la caja 2 y sin devolver.
select pg_temp.nueva_orden('F', 'TEST-M203-B');
select pg_temp.nueva_orden('G', 'TEST-M203-D');
select public.registrar_pagos(pg_temp.orden('G'), '[{"metodo":"EFECTIVO","monto":"7.77"}]');

-- El admin devuelve la orden B (cobrada en la caja 1, ya cerrada) desde su caja:
-- el esperado queda negativo y se reporta tal cual.
select pg_temp.como('00000000-0000-4000-f300-000000000001');
insert into t_m values ('cajaAdmin', public.abrir_caja(1.05));
select public.anular_orden(pg_temp.orden('B'), 'Cobro duplicado');
select is(
  (public.cuadre_caja(pg_temp.sesion('cajaAdmin')) ->> 'efectivo_esperado')::numeric, -11.05,
  'devolver más efectivo del que hay deja el esperado negativo: $1.05 − $12.10'
);

-- ---------------------------------------------------------------------------
-- Bloqueo post-cierre: estructura
-- ---------------------------------------------------------------------------
reset role;
-- Toda tabla con movimientos de una sesión debe tener el trigger activo, por
-- fila, BEFORE INSERT OR UPDATE. Falla si M5-01 agrega egresos o ingresos sin
-- él. recibo, cierre_caja y reapertura_caja no son movimientos de dinero.
select is_empty(
  $$ select distinct k.conrelid::regclass::text
     from pg_constraint k
     where k.contype = 'f' and k.confrelid = 'public.sesion_caja'::regclass
       and k.conrelid not in ('public.recibo'::regclass, 'public.cierre_caja'::regclass, 'public.reapertura_caja'::regclass)
       and not exists (
         select 1 from pg_trigger t
         where t.tgrelid = k.conrelid and t.tgenabled <> 'D'
           and t.tgfoid = 'app.tg_bloquear_sesion_cerrada()'::regprocedure
           and t.tgtype & 23 = 23  -- ROW (1) + BEFORE (2) + INSERT (4) + UPDATE (16)
       ) $$,
  'toda tabla de movimientos de caja tiene el bloqueo de sesión cerrada'
);

-- ---------------------------------------------------------------------------
-- Bloqueo post-cierre: pago (caja 1 cerrada, caja 2 y admin abiertas)
-- ---------------------------------------------------------------------------
select throws_ok(
  format($$ insert into public.pago (orden_id, sesion_id, metodo, monto) values (%s, %s, 'EFECTIVO', 12.10) $$,
         pg_temp.orden('F'), pg_temp.sesion('caja1')),
  'P0001', 'La caja de esta sesión ya se cerró. Pida al administrador que la reabra.',
  'pago: no se inserta efectivo en una sesión cerrada'
);
select throws_ok(
  format($$ insert into public.pago (orden_id, sesion_id, metodo, monto, referencia)
            values (%s, %s, 'TRANSFERENCIA', 12.10, 'BCO-FICT-M203-3') $$,
         pg_temp.orden('F'), pg_temp.sesion('caja1')),
  'P0001', 'La caja de esta sesión ya se cerró. Pida al administrador que la reabra.',
  'pago: tampoco una transferencia'
);
select throws_ok(
  format($$ update public.pago set monto = 25.14 where orden_id = %s and metodo = 'EFECTIVO' $$, pg_temp.orden('A')),
  'P0001', 'La caja de esta sesión ya se cerró. Pida al administrador que la reabra.',
  'pago: no se modifica el monto'
);
select throws_ok(
  format($$ update public.pago set anulado_at = now(), motivo_anulacion = 'Intento' where orden_id = %s $$, pg_temp.orden('C')),
  'P0001', 'La caja de esta sesión ya se cerró. Pida al administrador que la reabra.',
  'pago: no se anula'
);
select throws_ok(
  format($$ update public.pago set sesion_id = %s where orden_id = %s $$, pg_temp.sesion('caja2'), pg_temp.orden('C')),
  'P0001', 'La caja de esta sesión ya se cerró. Pida al administrador que la reabra.',
  'pago: no se saca de una sesión cerrada'
);
select throws_ok(
  format($$ update public.pago set sesion_id = %s where orden_id = %s $$, pg_temp.sesion('caja1'), pg_temp.orden('G')),
  'P0001', 'La caja de esta sesión ya se cerró. Pida al administrador que la reabra.',
  'pago: no se mete en una sesión cerrada desde una abierta'
);

-- ---------------------------------------------------------------------------
-- Bloqueo post-cierre: devolución
-- ---------------------------------------------------------------------------
select throws_ok(
  format($$ insert into public.devolucion (orden_id, pago_id, sesion_id, metodo, monto, motivo)
            select p.orden_id, p.id, %s, p.metodo, p.monto, 'Intento' from public.pago p where p.orden_id = %s $$,
         pg_temp.sesion('caja1'), pg_temp.orden('G')),
  'P0001', 'La caja de esta sesión ya se cerró. Pida al administrador que la reabra.',
  'devolución: no se inserta en una sesión cerrada'
);
select throws_ok(
  format($$ update public.devolucion set monto = 0.06 where orden_id = %s and metodo = 'EFECTIVO' $$, pg_temp.orden('D')),
  'P0001', 'La caja de esta sesión ya se cerró. Pida al administrador que la reabra.',
  'devolución: no se modifica'
);
select throws_ok(
  format($$ update public.devolucion set sesion_id = %s where orden_id = %s $$,
         pg_temp.sesion('cajaAdmin'), pg_temp.orden('D')),
  'P0001', 'La caja de esta sesión ya se cerró. Pida al administrador que la reabra.',
  'devolución: no se saca de una sesión cerrada'
);
select throws_ok(
  format($$ update public.devolucion set sesion_id = %s where orden_id = %s $$,
         pg_temp.sesion('caja1'), pg_temp.orden('B')),
  'P0001', 'La caja de esta sesión ya se cerró. Pida al administrador que la reabra.',
  'devolución: no se mete en una sesión cerrada desde una abierta'
);

set local role service_role;
select throws_ok(
  format($$ insert into public.pago (orden_id, sesion_id, metodo, monto) values (%s, %s, 'EFECTIVO', 12.10) $$,
         pg_temp.orden('F'), pg_temp.sesion('caja1')),
  'P0001', 'La caja de esta sesión ya se cerró. Pida al administrador que la reabra.',
  'service_role tampoco escribe en una sesión cerrada'
);
reset role;

-- ---------------------------------------------------------------------------
-- Bloqueo post-cierre: cuadre guardado y escrituras directas
-- ---------------------------------------------------------------------------
select throws_ok(
  format($$ update public.cierre_caja set efectivo_contado = 57.80, diferencia = 0 where sesion_id = %s $$, pg_temp.sesion('caja1')),
  '42501', 'Este registro es histórico y no se puede modificar.', 'cierre_caja: no se maquilla un cierre'
);
select throws_ok(
  format($$ update public.reapertura_caja set motivo = 'Otro' where sesion_id = %s $$, pg_temp.sesion('caja1')),
  '42501', 'Este registro es histórico y no se puede modificar.', 'reapertura_caja: el motivo no se reescribe'
);
select throws_ok(
  format($$ delete from public.cierre_caja where sesion_id = %s $$, pg_temp.sesion('caja1')),
  '42501', null, 'cierre_caja: no se borra'
);

set local role authenticated;
select pg_temp.como('00000000-0000-4000-f300-000000000002');
select throws_ok(
  format($$ update public.sesion_caja set estado = 'ABIERTA' where id = %s $$, pg_temp.sesion('caja1')),
  '42501', null, 'la cajera no se reabre la caja escribiendo la tabla'
);
select throws_ok(
  format($$ insert into public.pago (orden_id, sesion_id, metodo, monto) values (%s, %s, 'EFECTIVO', 12.10) $$,
         pg_temp.orden('F'), pg_temp.sesion('caja1')),
  '42501', null, 'la cajera no inserta pagos directamente'
);
select throws_ok(
  format($$ update public.devolucion set monto = 0.01 where orden_id = %s $$, pg_temp.orden('D')),
  '42501', null, 'la cajera no edita devoluciones directamente'
);
select throws_ok(
  format($$ select public.registrar_pagos(%s, '[{"metodo":"TRANSFERENCIA","monto":"12.10","referencia":"BCO-FICT-M203-4"}]') $$,
         pg_temp.orden('F')),
  'P0001', 'Abra la caja primero.', 'por RPC: con la caja cerrada no se cobra ni por transferencia'
);
select throws_ok(
  format($$ select public.anular_orden(%s, 'Intento') $$, pg_temp.orden('C')),
  'P0001', 'Abra la caja primero.', 'por RPC: con la caja cerrada no se devuelve'
);

-- El admin con SU caja cerrada tampoco puede meter una devolución en ella.
select pg_temp.como('00000000-0000-4000-f300-000000000001');
select public.cerrar_caja(pg_temp.sesion('cajaAdmin'), '[]');
select throws_ok(
  format($$ select public.anular_orden(%s, 'Sin caja') $$, pg_temp.orden('C')),
  'P0001', 'Abra la caja primero: la orden tiene pagos que se deben devolver.',
  'el admin con su caja cerrada no puede devolver'
);
select results_eq(
  format($$ select diferencia, efectivo_esperado from public.cierre_caja where sesion_id = %s $$, pg_temp.sesion('cajaAdmin')),
  $$ values (11.05::numeric, -11.05::numeric) $$,
  'cierre con esperado negativo y arqueo vacío: diferencia $11.05'
);
select results_eq(
  format($$ select (c ->> 'pagos_efectivo')::numeric, (c ->> 'devoluciones_efectivo')::numeric, (c ->> 'efectivo_esperado')::numeric
            from (select public.cuadre_caja(%s) c) x $$, pg_temp.sesion('caja1')),
  $$ values (37.52::numeric, 0.07::numeric, 57.80::numeric) $$,
  'tras todos los intentos el cuadre de la caja cerrada no cambió'
);

-- ---------------------------------------------------------------------------
-- Reapertura (solo admin)
-- ---------------------------------------------------------------------------
select pg_temp.como('00000000-0000-4000-f300-000000000002');
select throws_ok(
  format($$ select public.reabrir_caja(%s, 'Quiero seguir cobrando') $$, pg_temp.sesion('caja1')),
  '42501', 'No tiene permisos para realizar esta operación.', 'recepción no reabre su caja'
);
select pg_temp.como('00000000-0000-4000-f300-000000000004');
select throws_ok(
  format($$ select public.reabrir_caja(%s, 'Sin permiso') $$, pg_temp.sesion('caja1')),
  '42501', 'No tiene permisos para realizar esta operación.', 'un técnico no reabre cajas'
);
select pg_temp.como('00000000-0000-4000-f300-000000000001');
select throws_ok(
  $$ select public.reabrir_caja(-1, 'No existe') $$,
  'P0002', 'No se encontró la sesión de caja.', 'no se reabre una sesión inexistente'
);
select throws_ok(
  format($$ select public.reabrir_caja(%s, null) $$, pg_temp.sesion('caja1')),
  '22023', 'Indique el motivo de la reapertura.', 'el motivo no puede ser nulo'
);
select throws_ok(
  format($$ select public.reabrir_caja(%s, repeat('x', 301)) $$, pg_temp.sesion('caja1')),
  '22023', 'El motivo de la reapertura puede tener hasta 300 caracteres.', 'el motivo tiene hasta 300 caracteres'
);
select is(
  (select estado from public.sesion_caja where id = pg_temp.sesion('caja1')), 'CERRADA',
  'los intentos rechazados dejan la caja cerrada'
);
select lives_ok(
  format($$ select public.reabrir_caja(%s, repeat('x', 300)) $$, pg_temp.sesion('caja1')),
  'el admin reabre con un motivo de 300 caracteres'
);
select results_eq(
  format($$ select estado, cerrada_at is null, cerrada_por is null from public.sesion_caja where id = %s $$, pg_temp.sesion('caja1')),
  $$ values ('REABIERTA'::text, true, true) $$,
  'la sesión reabierta queda sin fecha ni usuario de cierre'
);

-- Reabierta: vuelven a entrar pagos, devoluciones y modificaciones.
select pg_temp.como('00000000-0000-4000-f300-000000000002');
select lives_ok(
  format($$ select public.registrar_pagos(%s, '[{"metodo":"EFECTIVO","monto":"12.10"}]') $$, pg_temp.orden('F')),
  'reabierta: se registra un pago'
);
select lives_ok(
  format($$ select public.anular_orden(%s, 'Devolución tras reabrir') $$, pg_temp.orden('C')),
  'reabierta: se registra una devolución'
);
reset role;
select lives_ok(
  format($$ update public.pago set referencia = 'BCO-FICT-M203-5' where orden_id = %s and metodo = 'TRANSFERENCIA' $$,
         pg_temp.orden('A')),
  'reabierta: el trigger ya no bloquea modificaciones de pago'
);
select lives_ok(
  format($$ update public.devolucion set motivo = 'Motivo corregido' where orden_id = %s $$, pg_temp.orden('D')),
  'reabierta: el trigger ya no bloquea modificaciones de devolución'
);
set local role authenticated;

-- 57.80 + 12.10 − 0.20 = 69.70
select pg_temp.como('00000000-0000-4000-f300-000000000002');
insert into t_m values ('cierre4', public.cerrar_caja(pg_temp.sesion('caja1'),
  '[{"tipo":"BILLETE","denominacion":"50","cantidad":1},
    {"tipo":"BILLETE","denominacion":"10","cantidad":1},
    {"tipo":"BILLETE","denominacion":"5","cantidad":1},
    {"tipo":"BILLETE","denominacion":"2","cantidad":2},
    {"tipo":"MONEDA","denominacion":"0.50","cantidad":1},
    {"tipo":"MONEDA","denominacion":"0.10","cantidad":2}]'));
select results_eq(
  $$ select * from pg_temp.resumen('cierre4') $$,
  $$ values (4, 69.70::numeric, 69.70::numeric, 0.00::numeric, 'CUADRA'::text) $$,
  'nuevo cierre tras reabrir: incluye el pago y la devolución nuevos'
);
reset role;
select throws_ok(
  format($$ update public.pago set monto = 12.11 where orden_id = %s $$, pg_temp.orden('F')),
  'P0001', 'La caja de esta sesión ya se cerró. Pida al administrador que la reabra.',
  'al volver a cerrar, el bloqueo vuelve a aplicar'
);

-- ---------------------------------------------------------------------------
-- Reapertura de una caja de un día anterior
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.como('00000000-0000-4000-f300-000000000003');
-- 0.10 + 0.20 + 7.77 = 8.07; se cuentan $8.00.
insert into t_m values ('cierreR2', public.cerrar_caja(pg_temp.sesion('caja2'),
  '[{"tipo":"BILLETE","denominacion":"5","cantidad":1},
    {"tipo":"BILLETE","denominacion":"2","cantidad":1},
    {"tipo":"MONEDA","denominacion":"1","cantidad":1}]'));
select results_eq(
  $$ select * from pg_temp.resumen('cierreR2') $$,
  $$ values (1, 8.07::numeric, 8.00::numeric, -0.07::numeric, 'FALTANTE'::text) $$,
  'faltante de $0.07 en la segunda caja'
);
reset role;
update public.sesion_caja set jornada = app.hoy() - 1 where id = pg_temp.sesion('caja2');
set local role authenticated;
select pg_temp.como('00000000-0000-4000-f300-000000000001');
select lives_ok(
  format($$ select public.reabrir_caja(%s, 'Revisar el faltante de ayer') $$, pg_temp.sesion('caja2')),
  'el admin reabre una caja de un día anterior'
);
select pg_temp.como('00000000-0000-4000-f300-000000000003');
select pg_temp.nueva_orden('H', 'TEST-M203-C');
select throws_ok(
  format($$ select public.registrar_pagos(%s, '[{"metodo":"EFECTIVO","monto":"0.20"}]') $$, pg_temp.orden('H')),
  'P0001', 'Abra la caja primero.', 'una caja de ayer reabierta no recibe cobros de hoy'
);
insert into t_m values ('recierreR2', public.cerrar_caja(pg_temp.sesion('caja2'),
  '[{"tipo":"BILLETE","denominacion":"5","cantidad":1},
    {"tipo":"BILLETE","denominacion":"2","cantidad":1},
    {"tipo":"MONEDA","denominacion":"1","cantidad":1},
    {"tipo":"MONEDA","denominacion":"0.05","cantidad":1},
    {"tipo":"MONEDA","denominacion":"0.01","cantidad":2}]'));
select results_eq(
  $$ select * from pg_temp.resumen('recierreR2') $$,
  $$ values (2, 8.07::numeric, 8.07::numeric, 0.00::numeric, 'CUADRA'::text) $$,
  'la caja de ayer se vuelve a cerrar y cuadra'
);

-- ---------------------------------------------------------------------------
-- El arqueo guardado sustenta cada cierre
-- ---------------------------------------------------------------------------
reset role;
select is_empty(
  $$ select c.id from public.cierre_caja c
     join public.sesion_caja s on s.id = c.sesion_id
     where s.cajero_id::text like '00000000-0000-4000-f300-%'
       and c.efectivo_contado is distinct from
           (select sum(d.subtotal) from public.conteo_denominacion d where d.cierre_id = c.id) $$,
  'en todos los cierres el contado es la suma exacta de su arqueo'
);
select is(
  (select count(*)::int from public.cierre_caja c join public.sesion_caja s on s.id = c.sesion_id
   where s.cajero_id::text like '00000000-0000-4000-f300-%'),
  7, 'se conservan los 7 cierres: 4 de la caja 1, 2 de la caja 2 y 1 del admin'
);

select * from finish();
rollback;
