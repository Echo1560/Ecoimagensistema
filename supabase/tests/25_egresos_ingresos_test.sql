-- pgTAP — M5-01: egresos categorizados, ingresos extraordinarios y caja chica
-- ligada a la sesión (RF-22, RF-23, RF-24). Cubre los criterios de aceptación
-- (caja chica de $5.00 baja el esperado; nómina por transferencia no toca la
-- caja), los roles, la anulación con motivo y las tres notas de seguridad de
-- M2-01: bloqueo post-cierre (también DELETE), RLS de solo SELECT y revoke de
-- las funciones del cuadre.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(57);

-- ---------------------------------------------------------------------------
-- Datos de prueba (ficticios)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-f501-000000000001', 'admin.m501@ejemplo.test'),
  ('00000000-0000-4000-f501-000000000002', 'recepcion.m501@ejemplo.test'),
  ('00000000-0000-4000-f501-000000000003', 'recepcion2.m501@ejemplo.test'),
  ('00000000-0000-4000-f501-000000000004', 'tecnico.m501@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area) values
  ('00000000-0000-4000-f501-000000000001', 'Admin M501 Prueba', 'admin', null),
  ('00000000-0000-4000-f501-000000000002', 'Recepción M501 Prueba', 'recepcion', null),
  ('00000000-0000-4000-f501-000000000003', 'Recepción 2 M501 Prueba', 'recepcion', null),
  ('00000000-0000-4000-f501-000000000004', 'Técnico M501 Prueba', 'tecnico', 'LAB');
insert into public.proveedor (nombre, ruc) values
  ('Proveedor M501 (ficticio)', '1799999999501');
insert into public.proveedor (nombre, activo) values
  ('Proveedor M501 inactivo (ficticio)', false);

create temp table t_m (n text primary key, r jsonb) on commit drop;
grant select, insert on t_m to authenticated, service_role;

create function pg_temp.id(p_n text) returns bigint language sql
as $$ select (r ->> 'id')::bigint from t_m where n = p_n $$;
create function pg_temp.sesion(p_n text) returns bigint language sql
as $$ select (r ->> 'sesion_id')::bigint from t_m where n = p_n $$;
create function pg_temp.esperado(p_n text) returns numeric language sql
as $$ select (public.cuadre_caja((select (r ->> 'sesion_id')::bigint from t_m where n = p_n)) ->> 'efectivo_esperado')::numeric $$;
create function pg_temp.como(p_uid text) returns void language sql
as $$ select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p_uid), true) $$;

-- ---------------------------------------------------------------------------
-- Estructura y permisos (notas de seguridad de M2-01)
-- ---------------------------------------------------------------------------
select ok(
  (select bool_and(relrowsecurity) from pg_class
   where oid in ('public.egreso'::regclass, 'public.ingreso_extraordinario'::regclass)),
  'egreso e ingreso_extraordinario tienen RLS'
);
select is_empty(
  $$ select tablename, cmd from pg_policies
     where schemaname = 'public' and tablename in ('egreso', 'ingreso_extraordinario') and cmd <> 'SELECT' $$,
  'RLS de solo SELECT: no hay políticas de escritura'
);
select is_empty(
  $$ select t, p from unnest(array['public.egreso', 'public.ingreso_extraordinario']) t,
                     unnest(array['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) p
     where has_table_privilege('authenticated', t, p) or has_table_privilege('anon', t, p) $$,
  'authenticated y anon no tienen privilegios de escritura'
);
select is_empty(
  $$ select f, r from unnest(array['app.egresos_efectivo_sesion(bigint)', 'app.ingresos_efectivo_sesion(bigint)',
                                   'app.tg_bloquear_sesion_cerrada()']) f,
                     unnest(array['public', 'anon', 'authenticated']) r
     where has_function_privilege(r, f, 'execute') $$,
  'las funciones del cuadre y el trigger no se pueden ejecutar desde la API'
);
select is_empty(
  $$ select f from unnest(array['public.registrar_egreso(text,text,numeric,text,date,bigint,text,text)',
                                'public.anular_egreso(bigint,text)',
                                'public.registrar_ingreso_extraordinario(text,numeric,text,date,text)',
                                'public.anular_ingreso_extraordinario(bigint,text)']) f
     where has_function_privilege('anon', f, 'execute') or not has_function_privilege('authenticated', f, 'execute') $$,
  'las RPC son solo para authenticated'
);
select is(
  (select string_agg(c.relname || ':' || (t.tgtype & 31), ',' order by c.relname)
   from pg_trigger t join pg_class c on c.oid = t.tgrelid
   where t.tgfoid = 'app.tg_bloquear_sesion_cerrada()'::regprocedure
     and c.relname in ('egreso', 'ingreso_extraordinario') and t.tgenabled <> 'D'),
  -- ROW (1) + BEFORE (2) + INSERT (4) + DELETE (8) + UPDATE (16)
  'egreso:31,ingreso_extraordinario:31',
  'bloqueo post-cierre por fila en INSERT, UPDATE y DELETE'
);
select ok(
  exists (select 1 from pg_trigger where tgname = 'egreso_auditar')
  and exists (select 1 from pg_trigger where tgname = 'egreso_sin_delete')
  and exists (select 1 from pg_trigger where tgname = 'ingreso_extraordinario_auditar')
  and exists (select 1 from pg_trigger where tgname = 'ingreso_extraordinario_sin_delete'),
  'auditoría y sin DELETE en ambas tablas'
);

-- ---------------------------------------------------------------------------
-- Caja chica (criterio 1)
-- ---------------------------------------------------------------------------
set local role authenticated;

select pg_temp.como('00000000-0000-4000-f501-000000000002');
insert into t_m values ('caja1', public.abrir_caja(20.00));
select is(pg_temp.esperado('caja1'), 20.00, 'caja recién abierta: esperado = fondo $20.00');

insert into t_m values ('cc1', public.registrar_egreso('CAJA_CHICA', 'Agua para sala de espera', 5.00));
select is(pg_temp.esperado('caja1'), 15.00, 'criterio 1: caja chica de $5.00 baja el efectivo esperado $5.00');
select results_eq(
  format($$ select categoria, forma_pago, sesion_id, fecha_pago = app.hoy() from public.egreso where id = %s $$, pg_temp.id('cc1')),
  format($$ values ('CAJA_CHICA'::text, 'EFECTIVO'::text, %s::bigint, true) $$, pg_temp.sesion('caja1')),
  'la caja chica queda en la sesión de quien la registra, en efectivo y con fecha de hoy'
);
select is(
  (public.cuadre_caja(pg_temp.sesion('caja1')) ->> 'egresos_efectivo')::numeric, 5.00,
  'el cuadre informa egresos_efectivo'
);

insert into t_m values ('cc2', public.registrar_egreso('CAJA_CHICA', '  Útiles   de oficina ', 0.35));
select is(pg_temp.esperado('caja1'), 14.65, 'dos cajas chicas: 20.00 − 5.00 − 0.35 = 14.65 exactos');
select is((select concepto from public.egreso where id = pg_temp.id('cc2')), 'Útiles de oficina', 'el concepto se normaliza');

select throws_ok(
  $$ select public.registrar_egreso('CAJA_CHICA', 'Taxi', 3.00, 'TRANSFERENCIA') $$,
  '22023', 'La caja chica solo se paga en efectivo.',
  'caja chica por transferencia: rechazada'
);
select throws_ok(
  $$ select public.registrar_egreso('CAJA_CHICA', 'Taxi', 0) $$,
  '22023', 'El monto debe ser mayor que 0 y tener hasta 2 decimales.',
  'monto 0: rechazado'
);
select throws_ok(
  $$ select public.registrar_egreso('CAJA_CHICA', 'Taxi', 1.005) $$,
  '22023', 'El monto debe ser mayor que 0 y tener hasta 2 decimales.',
  'monto con 3 decimales: rechazado'
);
select throws_ok(
  $$ select public.registrar_egreso('CAJA_CHICA', '   ', 1.00) $$,
  '22023', 'Indique el concepto.',
  'concepto vacío: rechazado'
);
select throws_ok(
  $$ select public.registrar_egreso('OTRA', 'Algo', 1.00) $$,
  '22023', 'Categoría de egreso no válida.',
  'categoría inexistente: rechazada'
);

-- Recepción solo registra caja chica; ningún ingreso extraordinario.
select throws_ok(
  $$ select public.registrar_egreso('GASTOS_FIJOS', 'Alquiler', 300.00, 'TRANSFERENCIA') $$,
  '42501', 'No tiene permisos para realizar esta operación.',
  'recepción no registra un gasto fijo'
);
select throws_ok(
  $$ select public.registrar_ingreso_extraordinario('Venta de cartón', 2.00) $$,
  '42501', 'No tiene permisos para realizar esta operación.',
  'recepción no registra ingresos extraordinarios'
);
select throws_ok(
  format($$ insert into public.egreso (categoria, concepto, monto, forma_pago, fecha_pago, sesion_id)
            values ('CAJA_CHICA', 'Directo', 1.00, 'EFECTIVO', app.hoy(), %s) $$, pg_temp.sesion('caja1')),
  '42501', 'permission denied for table egreso',
  'nadie inserta directo en egreso'
);

-- Sin caja abierta no hay caja chica.
select pg_temp.como('00000000-0000-4000-f501-000000000003');
select throws_ok(
  $$ select public.registrar_egreso('CAJA_CHICA', 'Taxi', 2.00) $$,
  'P0001', 'Abra la caja primero.',
  'recepción sin caja abierta: CAJA_NO_ABIERTA'
);
select throws_ok(
  format($$ select public.anular_egreso(%s, 'No es mío') $$, pg_temp.id('cc1')),
  'P0002', 'No se encontró el egreso.',
  'recepción no anula la caja chica de otro cajero'
);
select is((select count(*)::int from public.egreso), 0, 'RLS: recepción 2 no ve la caja chica ajena');

select pg_temp.como('00000000-0000-4000-f501-000000000004');
select throws_ok(
  $$ select public.registrar_egreso('CAJA_CHICA', 'Taxi', 2.00) $$,
  '42501', 'No tiene permisos para realizar esta operación.',
  'un técnico no registra egresos'
);

-- ---------------------------------------------------------------------------
-- Egresos que no son caja chica e ingresos extraordinarios (admin, criterio 2)
-- ---------------------------------------------------------------------------
select pg_temp.como('00000000-0000-4000-f501-000000000001');
insert into t_m values ('cajaA', public.abrir_caja(10.00));

insert into t_m values ('nomina', public.registrar_egreso(
  'GASTOS_FIJOS', 'Nómina de noviembre', 800.00, 'TRANSFERENCIA', app.hoy() - 1, null, 'ROL-2026-11', null));
select is(pg_temp.esperado('caja1'), 14.65, 'criterio 2: la nómina por transferencia no afecta la caja de recepción');
select is(pg_temp.esperado('cajaA'), 10.00, 'criterio 2: ni la del admin');
select ok(
  (select sesion_id is null and fecha_pago = app.hoy() - 1 from public.egreso where id = pg_temp.id('nomina')),
  'la nómina queda sin sesión y con su fecha de pago'
);

insert into t_m values ('alquiler', public.registrar_egreso('GASTOS_FIJOS', 'Alquiler del local', 350.00, 'EFECTIVO'));
select is(pg_temp.esperado('cajaA'), 10.00, 'un gasto fijo pagado en efectivo tampoco toca la caja diaria (P-28)');

insert into t_m values ('factura', public.registrar_egreso(
  'INSUMOS_REACTIVOS', 'Kit de glucosa', 120.50, 'TRANSFERENCIA', null,
  (select id from public.proveedor where ruc = '1799999999501'), '001-001-000000123', '1799999999501'));
select results_eq(
  format($$ select r ->> 'proveedor', r ->> 'comprobante', r ->> 'ruc', (r ->> 'fecha_pago')::date = app.hoy()
            from t_m where n = 'factura' $$),
  $$ values ('Proveedor M501 (ficticio)'::text, '001-001-000000123'::text, '1799999999501'::text, true) $$,
  'factura de insumos con proveedor, comprobante, RUC y fecha de hoy por defecto'
);
select throws_ok(
  $$ select public.registrar_egreso('MANTENIMIENTO', 'Ecógrafo', 50.00, 'TRANSFERENCIA', null,
                                    (select id from public.proveedor where nombre like 'Proveedor M501 inactivo%')) $$,
  'P0001', 'El proveedor no existe o está desactivado.',
  'proveedor desactivado: PROVEEDOR_NO_DISPONIBLE'
);
select throws_ok(
  $$ select public.registrar_egreso('MANTENIMIENTO', 'Ecógrafo', 50.00, 'TRANSFERENCIA', null, null, null, '12345') $$,
  '22023', 'El RUC debe tener 13 dígitos.',
  'RUC mal formado: rechazado'
);
select throws_ok(
  $$ select public.registrar_egreso('MANTENIMIENTO', 'Ecógrafo', 50.00, 'TRANSFERENCIA', app.hoy() + 1) $$,
  '22023', 'La fecha no puede ser futura.',
  'fecha de pago futura: rechazada'
);

insert into t_m values ('ext_ef', public.registrar_ingreso_extraordinario('Venta de cartón reciclado', 3.50));
select is(pg_temp.esperado('cajaA'), 13.50, 'ingreso extraordinario en efectivo sube el esperado de la caja del admin');
select is(
  (public.cuadre_caja(pg_temp.sesion('cajaA')) ->> 'ingresos_efectivo')::numeric, 3.50,
  'el cuadre informa ingresos_efectivo'
);
insert into t_m values ('ext_tr', public.registrar_ingreso_extraordinario(
  'Reembolso de seguro', 40.00, 'TRANSFERENCIA', app.hoy() - 2, 'BCO-FICT-M501-1'));
select is(pg_temp.esperado('cajaA'), 13.50, 'un ingreso por transferencia no toca la caja');
select ok(
  (select sesion_id is null and fecha = app.hoy() - 2 from public.ingreso_extraordinario where id = pg_temp.id('ext_tr')),
  'el ingreso por transferencia queda sin sesión y con su fecha'
);
select throws_ok(
  $$ select public.registrar_ingreso_extraordinario('Reembolso', 10.00, 'TRANSFERENCIA') $$,
  '22023', 'Ingrese el número de comprobante de la transferencia.',
  'transferencia sin referencia: REFERENCIA_REQUERIDA'
);

-- ---------------------------------------------------------------------------
-- Anulación con motivo
-- ---------------------------------------------------------------------------
select throws_ok(
  format($$ select public.anular_ingreso_extraordinario(%s, '  ') $$, pg_temp.id('ext_ef')),
  '22023', 'Indique el motivo de la anulación.',
  'anular sin motivo: rechazado'
);
select public.anular_ingreso_extraordinario(pg_temp.id('ext_ef'), 'Registrado dos veces');
select is(pg_temp.esperado('cajaA'), 10.00, 'el ingreso anulado deja de sumar');
select throws_ok(
  format($$ select public.anular_ingreso_extraordinario(%s, 'Otra vez') $$, pg_temp.id('ext_ef')),
  'P0001', 'El ingreso ya está anulado.',
  'no se anula dos veces'
);

select pg_temp.como('00000000-0000-4000-f501-000000000002');
select throws_ok(
  format($$ select public.anular_egreso(%s, 'No corresponde') $$, pg_temp.id('nomina')),
  'P0002', 'No se encontró el egreso.',
  'recepción no anula un gasto fijo'
);
select is((select count(*)::int from public.egreso), 2, 'RLS: recepción ve solo su caja chica');
select public.anular_egreso(pg_temp.id('cc2'), 'Error de digitación');
select is(pg_temp.esperado('caja1'), 15.00, 'la caja chica anulada deja de restar');
select results_eq(
  format($$ select anulado_por, motivo_anulacion from public.egreso where id = %s $$, pg_temp.id('cc2')),
  $$ values ('00000000-0000-4000-f501-000000000002'::uuid, 'Error de digitación'::text) $$,
  'la anulación guarda quién y el motivo'
);
select throws_ok(
  format($$ select public.anular_egreso(%s, 'Otra vez') $$, pg_temp.id('cc2')),
  'P0001', 'El egreso ya está anulado.',
  'no se anula dos veces'
);

-- ---------------------------------------------------------------------------
-- Cierre y bloqueo post-cierre
-- ---------------------------------------------------------------------------
insert into t_m values ('cierre1', public.cerrar_caja(pg_temp.sesion('caja1'), '[{"tipo":"BILLETE","denominacion":"10","cantidad":1},{"tipo":"BILLETE","denominacion":"5","cantidad":1}]'));
select results_eq(
  format($$ select egresos_efectivo, ingresos_efectivo, efectivo_esperado, diferencia
            from public.cierre_caja where sesion_id = %s $$, pg_temp.sesion('caja1')),
  $$ values (5.00::numeric, 0.00::numeric, 15.00::numeric, 0.00::numeric) $$,
  'el cierre congela la caja chica vigente y cuadra'
);
select throws_ok(
  $$ select public.registrar_egreso('CAJA_CHICA', 'Taxi', 1.00) $$,
  'P0001', 'Abra la caja primero.',
  'con la caja cerrada no se registra caja chica'
);
select throws_ok(
  format($$ select public.anular_egreso(%s, 'Tarde') $$, pg_temp.id('cc1')),
  'P0001', 'La caja de esta sesión ya se cerró. Pida al administrador que la reabra.',
  'recepción no anula caja chica de una caja cerrada'
);

select pg_temp.como('00000000-0000-4000-f501-000000000001');
select throws_ok(
  format($$ select public.anular_egreso(%s, 'Tarde') $$, pg_temp.id('cc1')),
  'P0001', 'La caja de esta sesión ya se cerró. Pida al administrador que la reabra.',
  'ni el admin, sin reabrir'
);

reset role;
-- Red de seguridad para cualquier rol (también postgres).
select throws_ok(
  format($$ insert into public.egreso (categoria, concepto, monto, forma_pago, fecha_pago, sesion_id)
            values ('CAJA_CHICA', 'Directo', 1.00, 'EFECTIVO', app.hoy(), %s) $$, pg_temp.sesion('caja1')),
  'P0001', 'La caja de esta sesión ya se cerró. Pida al administrador que la reabra.',
  'egreso: no se inserta en una sesión cerrada'
);
select throws_ok(
  format($$ update public.egreso set monto = 4.00 where id = %s $$, pg_temp.id('cc1')),
  'P0001', 'La caja de esta sesión ya se cerró. Pida al administrador que la reabra.',
  'egreso: no se modifica en una sesión cerrada'
);
select throws_ok(
  format($$ delete from public.egreso where id = %s $$, pg_temp.id('cc1')),
  '42501', 'No se permite eliminar registros. Anule el registro indicando el motivo.',
  'egreso: DELETE siempre rechazado (sin_delete)'
);
-- Sin la barrera por sentencia, el trigger por fila también rechaza el DELETE
-- de una sesión cerrada (decisión del Director).
alter table public.egreso disable trigger egreso_sin_delete;
select throws_ok(
  format($$ delete from public.egreso where id = %s $$, pg_temp.id('cc1')),
  'P0001', 'La caja de esta sesión ya se cerró. Pida al administrador que la reabra.',
  'egreso: el bloqueo post-cierre también rechaza DELETE'
);
alter table public.egreso enable trigger egreso_sin_delete;

-- Lo mismo en ingreso_extraordinario: ingreso en efectivo en la caja del admin y cierre.
set local role authenticated;
select pg_temp.como('00000000-0000-4000-f501-000000000001');
insert into t_m values ('ext2', public.registrar_ingreso_extraordinario('Venta de chatarra', 1.25));
select public.cerrar_caja(pg_temp.sesion('cajaA'), '[]');
select throws_ok(
  format($$ select public.anular_ingreso_extraordinario(%s, 'Tarde') $$, pg_temp.id('ext2')),
  'P0001', 'La caja de esta sesión ya se cerró. Pida al administrador que la reabra.',
  'ingreso: no se anula en una caja cerrada'
);
reset role;
alter table public.ingreso_extraordinario disable trigger ingreso_extraordinario_sin_delete;
select throws_ok(
  format($$ delete from public.ingreso_extraordinario where id = %s $$, pg_temp.id('ext2')),
  'P0001', 'La caja de esta sesión ya se cerró. Pida al administrador que la reabra.',
  'ingreso: el bloqueo post-cierre también rechaza DELETE'
);
alter table public.ingreso_extraordinario enable trigger ingreso_extraordinario_sin_delete;

-- Reabierta por el admin, la caja chica se puede anular y el cuadre se recalcula.
set local role authenticated;
select pg_temp.como('00000000-0000-4000-f501-000000000001');
select public.reabrir_caja(pg_temp.sesion('caja1'), 'Anular caja chica mal registrada');
select public.anular_egreso(pg_temp.id('cc1'), 'Gasto devuelto por el proveedor');
select is(pg_temp.esperado('caja1'), 20.00, 'caja reabierta: anular la caja chica devuelve el esperado a $20.00');

select * from finish();
rollback;
