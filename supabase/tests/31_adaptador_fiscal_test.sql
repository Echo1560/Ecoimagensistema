-- pgTAP — M7-01: contrato del adaptador fiscal (docs/facturacion-sri.md) y
-- adaptador INTERNO. Cubre lo que un adaptador SRI_* debe respetar:
--   * app.emitir_comprobante es interna (solo la llaman las RPC de cobro);
--   * INTERNO: proveedor_fiscal = 'INTERNO' y ref_fiscal NULL;
--   * guardas: orden inexistente, no pagada o con recibo vigente;
--   * proveedor no soportado → PROVEEDOR_FISCAL_NO_SOPORTADO y el cobro entero
--     se deshace (sin pagos, sin recibo y sin gastar el número REC-);
--   * si el adaptador devuelve una referencia, se guarda en ref_fiscal y la
--     devuelve registrar_pagos;
--   * los CHECK de recibo aceptan SRI_* y rechazan otros nombres.
-- Las sustituciones de funciones (CREATE OR REPLACE) se deshacen con el rollback final.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(32);

-- ---------------------------------------------------------------------------
-- Estructura y permisos del punto de extensión
-- ---------------------------------------------------------------------------
select has_function('app', 'proveedor_fiscal', array[]::text[], 'existe app.proveedor_fiscal()');
select has_function('app', 'comprobante_interno', array['recibo'], 'existe el adaptador app.comprobante_interno(recibo)');
select has_function('app', 'emitir_comprobante', array['bigint', 'bigint'], 'existe app.emitir_comprobante(orden, sesion)');
select function_returns('app', 'emitir_comprobante', array['bigint', 'bigint'], 'recibo',
  'emitir_comprobante devuelve la fila de recibo');
select function_returns('app', 'comprobante_interno', array['recibo'], 'text',
  'un adaptador recibe el recibo y devuelve la referencia fiscal (text)');
select is(
  (select prosecdef from pg_proc where oid = 'app.emitir_comprobante(bigint, bigint)'::regprocedure),
  true, 'emitir_comprobante es SECURITY DEFINER'
);
select is(
  (select proconfig from pg_proc where oid = 'app.emitir_comprobante(bigint, bigint)'::regprocedure),
  array['search_path=""'], 'emitir_comprobante fija search_path vacío'
);
select ok(
  not has_function_privilege('authenticated', 'app.emitir_comprobante(bigint, bigint)', 'execute')
  and not has_function_privilege('anon', 'app.emitir_comprobante(bigint, bigint)', 'execute'),
  'ni authenticated ni anon ejecutan emitir_comprobante'
);
select ok(
  not has_function_privilege('authenticated', 'app.comprobante_interno(public.recibo)', 'execute')
  and not has_function_privilege('anon', 'app.comprobante_interno(public.recibo)', 'execute'),
  'ni authenticated ni anon ejecutan el adaptador INTERNO'
);
select ok(
  not has_function_privilege('authenticated', 'app.proveedor_fiscal()', 'execute')
  and not has_function_privilege('anon', 'app.proveedor_fiscal()', 'execute'),
  'ni authenticated ni anon consultan el proveedor fiscal'
);

-- ---------------------------------------------------------------------------
-- Adaptador INTERNO
-- ---------------------------------------------------------------------------
select is(app.proveedor_fiscal(), 'INTERNO', 'el proveedor fiscal vigente es INTERNO');
select is(app.comprobante_interno(null::public.recibo), null, 'INTERNO devuelve ref_fiscal NULL (sin recibo)');
select is(
  app.comprobante_interno(row(1, 'REC-000001', 1, 1, 30.00, 'INTERNO', null, now(), null, null, null, null, now(), now())::public.recibo),
  null, 'INTERNO devuelve ref_fiscal NULL para cualquier recibo (no envía nada)'
);

-- ---------------------------------------------------------------------------
-- Datos de prueba (ficticios)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-f100-000000000001', 'recepcion.fiscal@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area) values
  ('00000000-0000-4000-f100-000000000001', 'Recepción Fiscal Prueba', 'recepcion', null);
insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono, direccion) values
  ('PASAPORTE', 'FISCTEST01', 'Lucía', 'Fiscal Ficticia', 'F', date '1990-05-06', '0990000201', 'Calle Ficticia 31');
insert into public.servicio (codigo, nombre, area, precio, tiempo_entrega, horas_estimadas) values
  ('TEST-FISC-20', 'Servicio de prueba fiscal 20', 'LAB', 20.00, 'RUTINA', 24);

create temp table t_fis (n text primary key, r jsonb) on commit drop;
grant select, insert on t_fis to authenticated;

create function pg_temp.orden(p_n text) returns bigint language sql
as $$ select (r ->> 'orden_id')::bigint from t_fis where n = p_n $$;
-- Código (hint) con el que falla una sentencia; NULL si no falla (y la deshace).
create function pg_temp.hint_de(p_sql text) returns text language plpgsql as $$
declare v_hint text;
begin
  execute p_sql;
  raise exception using errcode = 'P0001', hint = 'SIN_ERROR', message = 'deshacer';
exception when others then
  get stacked diagnostics v_hint = pg_exception_hint;
  return nullif(v_hint, 'SIN_ERROR');
end $$;
create function pg_temp.ultimo_recibo() returns bigint language sql
as $$ select coalesce((select ultimo from app.contador where clave = 'recibo'), 0) $$;

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-f100-000000000001","role":"authenticated"}';

-- Cuatro órdenes de $20: A (INTERNO), B (pendiente), C (proveedor no soportado), D (adaptador con referencia).
insert into t_fis select n, public.crear_orden(
  (select id from public.paciente where identificacion = 'FISCTEST01'),
  array[(select id from public.servicio where codigo = 'TEST-FISC-20')])
from unnest(array['A', 'B', 'C', 'D']) n;
insert into t_fis values ('caja', public.abrir_caja(0));

-- ---------------------------------------------------------------------------
-- Cobro completo con INTERNO
-- ---------------------------------------------------------------------------
insert into t_fis values ('pagoA', public.registrar_pagos(pg_temp.orden('A'), '[{"metodo":"EFECTIVO","monto":"20.00"}]'));
select results_eq(
  $$ select r.proveedor_fiscal, r.ref_fiscal, r.total, r.orden_id, r.anulado_at
     from public.recibo r where r.orden_id = pg_temp.orden('A') $$,
  format($$ values ('INTERNO'::text, null::text, 20.00::numeric, %s::bigint, null::timestamptz) $$, pg_temp.orden('A')),
  'INTERNO: el recibo queda con proveedor INTERNO, ref_fiscal NULL y el total de la orden'
);
select results_eq(
  $$ select r -> 'recibo' ->> 'proveedor_fiscal', r -> 'recibo' -> 'ref_fiscal' from t_fis where n = 'pagoA' $$,
  $$ values ('INTERNO'::text, 'null'::jsonb) $$,
  'registrar_pagos devuelve proveedor_fiscal INTERNO y ref_fiscal null'
);
reset role;
select is(
  (select numero from public.recibo where orden_id = pg_temp.orden('A')),
  'REC-' || lpad((select ultimo from app.contador where clave = 'recibo')::text, 6, '0'),
  'el número REC- sale del contador interno, no del proveedor'
);

-- ---------------------------------------------------------------------------
-- Guardas de emitir_comprobante (llamada directa, como lo haría una RPC)
-- ---------------------------------------------------------------------------
select throws_ok(
  $$ select app.emitir_comprobante(999999999, (select min(id) from public.sesion_caja)) $$,
  'P0002', 'No se encontró la orden.', 'orden inexistente → NO_ENCONTRADO'
);
select is(
  pg_temp.hint_de(format($$ select app.emitir_comprobante(%s, (select min(id) from public.sesion_caja)) $$, pg_temp.orden('B'))),
  'ESTADO_INVALIDO', 'una orden PENDIENTE no recibe comprobante → ESTADO_INVALIDO'
);
select throws_ok(
  format($$ select app.emitir_comprobante(%s, (select min(id) from public.sesion_caja)) $$, pg_temp.orden('A')),
  'P0001', 'La orden ya tiene un recibo emitido.', 'una orden con recibo vigente no recibe otro'
);

-- ---------------------------------------------------------------------------
-- Proveedor configurado sin adaptador → error y el cobro se deshace entero
-- ---------------------------------------------------------------------------
create or replace function app.proveedor_fiscal()
returns text language sql stable set search_path = '' as $$ select 'SRI_PRUEBA'::text $$;
create temp table t_antes as select pg_temp.ultimo_recibo() as ultimo;

set local role authenticated;
select is(
  pg_temp.hint_de(format($$ select public.registrar_pagos(%s, '[{"metodo":"EFECTIVO","monto":"20.00"}]') $$, pg_temp.orden('C'))),
  'PROVEEDOR_FISCAL_NO_SOPORTADO', 'proveedor sin adaptador → PROVEEDOR_FISCAL_NO_SOPORTADO'
);
select throws_ok(
  format($$ select public.registrar_pagos(%s, '[{"metodo":"EFECTIVO","monto":"20.00"}]') $$, pg_temp.orden('C')),
  'P0001', 'El proveedor de facturación configurado no está disponible. Avise al administrador.',
  'el mensaje es para el usuario, sin detalles técnicos'
);
reset role;
select is(
  (select count(*)::int from public.pago where orden_id = pg_temp.orden('C')), 0,
  'el cobro fallido no deja pagos'
);
select is(
  (select estado_pago from public.orden where id = pg_temp.orden('C')), 'PENDIENTE',
  'la orden sigue PENDIENTE'
);
select is(
  (select count(*)::int from public.recibo where orden_id = pg_temp.orden('C')), 0,
  'no queda recibo'
);
select is(pg_temp.ultimo_recibo(), (select ultimo from t_antes), 'no se gasta un número REC- (sin saltos)');

-- ---------------------------------------------------------------------------
-- Un adaptador que devuelve referencia: se guarda y se devuelve
-- ---------------------------------------------------------------------------
create or replace function app.proveedor_fiscal()
returns text language sql stable set search_path = '' as $$ select 'INTERNO'::text $$;
create or replace function app.comprobante_interno(p_recibo public.recibo)
returns text language sql stable set search_path = '' as $$ select 'REF-PRUEBA-' || p_recibo.numero $$;

set local role authenticated;
insert into t_fis values ('pagoD', public.registrar_pagos(pg_temp.orden('D'), '[{"metodo":"EFECTIVO","monto":"20.00"}]'));
reset role;
select is(
  (select ref_fiscal from public.recibo where orden_id = pg_temp.orden('D')),
  'REF-PRUEBA-' || (select numero from public.recibo where orden_id = pg_temp.orden('D')),
  'la referencia del adaptador se guarda en recibo.ref_fiscal (recibe el recibo ya numerado)'
);
select is(
  (select r -> 'recibo' ->> 'ref_fiscal' from t_fis where n = 'pagoD'),
  (select ref_fiscal from public.recibo where orden_id = pg_temp.orden('D')),
  'registrar_pagos devuelve la ref_fiscal del adaptador'
);

-- ---------------------------------------------------------------------------
-- CHECK de recibo: nombres de proveedor y forma de ref_fiscal
-- ---------------------------------------------------------------------------
create function pg_temp.insertar_recibo(p_numero text, p_proveedor text, p_ref text) returns void
language sql as $$
  insert into public.recibo (numero, orden_id, sesion_id, total, proveedor_fiscal, ref_fiscal, anulado_at, motivo_anulacion)
  select p_numero, orden_id, sesion_id, total, p_proveedor, p_ref, now(), 'Prueba de CHECK'
  from public.recibo where orden_id = pg_temp.orden('A') $$;

select lives_ok(
  $$ select pg_temp.insertar_recibo('REC-999990', 'SRI_PRUEBA', repeat('1', 49)) $$,
  'acepta un proveedor SRI_* con una clave de acceso de 49 dígitos'
);
select throws_ok(
  $$ select pg_temp.insertar_recibo('REC-999991', 'SRI', null) $$,
  '23514', null, 'rechaza el proveedor "SRI" sin sufijo'
);
select throws_ok(
  $$ select pg_temp.insertar_recibo('REC-999992', 'sri_prueba', null) $$,
  '23514', null, 'rechaza nombres de proveedor en minúsculas'
);
select throws_ok(
  $$ select pg_temp.insertar_recibo('REC-999993', 'SRI_PRUEBA', '  ') $$,
  '23514', null, 'rechaza una ref_fiscal en blanco'
);
select throws_ok(
  $$ select pg_temp.insertar_recibo('REC-999994', 'SRI_PRUEBA', repeat('1', 101)) $$,
  '23514', null, 'rechaza una ref_fiscal de más de 100 caracteres'
);

select * from finish();
rollback;
