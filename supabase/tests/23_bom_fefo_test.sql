-- pgTAP — M4-02: receta (BOM), consumo FEFO al iniciar, faltantes,
-- autorización de lotes 🔴 y reversión o merma al anular.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select no_plan();

-- ---------------------------------------------------------------------------
-- Datos de prueba (ficticios). Las caducidades son relativas a app.hoy().
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-a700-000000000001', 'admin.bom@ejemplo.test'),
  ('00000000-0000-4000-a700-000000000002', 'recepcion.bom@ejemplo.test'),
  ('00000000-0000-4000-a700-000000000003', 'lab.bom@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area, registro_profesional, activo) values
  ('00000000-0000-4000-a700-000000000001', 'Admin BOM Prueba', 'admin', null, null, true),
  ('00000000-0000-4000-a700-000000000002', 'Recepción BOM Prueba', 'recepcion', null, null, true),
  ('00000000-0000-4000-a700-000000000003', 'Lab BOM Prueba', 'tecnico', 'LAB', 'PRUEBA-BOM-LAB', true);
insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono) values
  ('PASAPORTE', 'BOMTEST001', 'Ana', 'Receta Ficticia', 'F', date '1990-01-01', '0990000701');
insert into public.servicio (codigo, nombre, area, precio, tiempo_entrega, horas_estimadas) values
  ('TEST-BOM-LAB', 'Servicio de prueba BOM', 'LAB', 10.00, 'RUTINA', 4),
  ('TEST-BOM-SIN', 'Servicio de prueba sin receta', 'LAB', 10.00, 'RUTINA', 4);
insert into public.proveedor (nombre) values ('Proveedor Prueba BOM');
insert into public.insumo (codigo, nombre, categoria, unidad, area, controla_caducidad) values
  ('TEST-BOM-FEFO', 'Reactivo FEFO prueba',        'REACTIVO',     'prueba', 'LAB', true),
  ('TEST-BOM-ROJO', 'Reactivo solo rojo prueba',   'REACTIVO',     'prueba', 'LAB', true),
  ('TEST-BOM-GEN',  'Guantes genéricos prueba',    'ASEO_GENERAL', 'caja',   null,  false),
  ('TEST-BOM-AUT',  'Reactivo rojo autorizado',    'REACTIVO',     'prueba', 'LAB', true),
  ('TEST-BOM-OFF',  'Insumo que se desactiva',     'REACTIVO',     'prueba', 'LAB', true);

-- (clave, insumo, número, días para vencer, cantidad)
create temp table t_lote_def (n text, insumo text, numero text, dias int, cantidad numeric) on commit drop;
insert into t_lote_def values
  ('A60',  'TEST-BOM-FEFO', 'A60',  60,   10),  -- 🟢
  ('B30',  'TEST-BOM-FEFO', 'B30',  30,   10),  -- 🟡 vence antes: FEFO lo usa primero
  ('R10',  'TEST-BOM-FEFO', 'R10',  10,   10),  -- 🔴 sin autorizar: se salta
  ('V',    'TEST-BOM-FEFO', 'V',    -2,   10),  -- ⛔ vencido: nunca
  ('SR5',  'TEST-BOM-ROJO', 'SR5',   5,   10),  -- 🔴 único lote
  ('GEN',  'TEST-BOM-GEN',  'GENERICO', null, 3),
  ('AR7',  'TEST-BOM-AUT',  'AR7',   7,    5),  -- 🔴 que se autoriza
  ('AG100','TEST-BOM-AUT',  'AG100', 100,  5),
  ('OFF',  'TEST-BOM-OFF',  'OFF',   100,  5);
insert into public.lote (insumo_id, numero_lote, fecha_caducidad, generico, proveedor_id)
select i.id, d.numero, app.hoy() + d.dias, d.dias is null, (select id from public.proveedor where nombre = 'Proveedor Prueba BOM')
from t_lote_def d join public.insumo i on i.codigo = d.insumo;
insert into public.movimiento_inventario (lote_id, insumo_id, tipo, cantidad, saldo_lote, proveedor_id)
select l.id, l.insumo_id, 'ENTRADA', d.cantidad, 0, l.proveedor_id
from t_lote_def d join public.insumo i on i.codigo = d.insumo
join public.lote l on l.insumo_id = i.id and l.numero_lote = d.numero
order by l.id;

create temp table t_bom (n text primary key, id bigint, r jsonb) on commit drop;
grant select, insert on t_bom to authenticated;
grant select on t_lote_def to authenticated;
create function pg_temp.id_de(p_n text) returns bigint language sql as $$ select id from t_bom where n = p_n $$;
create function pg_temp.lote(p_n text) returns bigint language sql as $$
  select l.id from t_lote_def d join public.insumo i on i.codigo = d.insumo
  join public.lote l on l.insumo_id = i.id and l.numero_lote = d.numero where d.n = p_n $$;
create function pg_temp.insumo(p_codigo text) returns bigint language sql as $$
  select id from public.insumo where codigo = p_codigo $$;
create function pg_temp.disp(p_n text) returns numeric language sql as $$
  select trim_scale(cantidad_disponible) from public.lote where id = pg_temp.lote(p_n) $$;
create function pg_temp.como(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims',
    format('{"sub":"00000000-0000-4000-a700-00000000000%s","role":"authenticated"}', p_n), true) $$;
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

-- ---------------------------------------------------------------------------
-- Estructura y permisos
-- ---------------------------------------------------------------------------
select has_table('public', 'receta_servicio', 'existe receta_servicio');
select has_table('public', 'faltante_consumo', 'existe faltante_consumo');
select has_table('public', 'autorizacion_lote_rojo', 'existe autorizacion_lote_rojo');
select has_function('public', 'anular_orden', array['bigint', 'text', 'jsonb'], 'existe anular_orden con insumos usados');
select has_function('public', 'anular_orden', array['bigint', 'text'], 'se conserva anular_orden(orden, motivo)');
select is(
  (select bool_and(relrowsecurity) from pg_class
   where oid in ('public.receta_servicio'::regclass, 'public.faltante_consumo'::regclass, 'public.autorizacion_lote_rojo'::regclass)),
  true, 'las tablas nuevas tienen RLS');
select is(
  (select bool_and(prosecdef and provolatile = 'v') from pg_proc
   where oid in ('public.autorizar_lote_rojo(bigint, text)'::regprocedure,
                 'public.resolver_faltante(bigint, text)'::regprocedure,
                 'public.anular_orden(bigint, text, jsonb)'::regprocedure)),
  true, 'las RPC nuevas son SECURITY DEFINER y VOLATILE');
select ok(not has_function_privilege('anon', 'public.autorizar_lote_rojo(bigint, text)', 'execute'), 'anon no autoriza lotes');
select ok(not has_function_privilege('authenticated', 'app.consumir_bom(bigint, date)', 'execute'), 'nadie llama al consumo directo');
select ok(not has_table_privilege('authenticated', 'public.faltante_consumo', 'insert'), 'nadie inserta faltantes directo');
select ok(not has_table_privilege('authenticated', 'public.autorizacion_lote_rojo', 'insert'), 'nadie inserta autorizaciones directo');
select ok(exists (select 1 from pg_trigger where tgrelid = 'public.receta_servicio'::regclass and tgname = 'receta_servicio_auditar'),
  'receta_servicio está auditada');

-- ---------------------------------------------------------------------------
-- Receta: solo el admin
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.como(2);
select is(
  pg_temp.hint_de($$ insert into public.receta_servicio (servicio_id, insumo_id, cantidad)
                     select (select id from public.servicio where codigo = 'TEST-BOM-LAB'), pg_temp.insumo('TEST-BOM-FEFO'), 1 $$),
  'PERMISO_DENEGADO', 'Recepción no edita recetas');
select pg_temp.como(3);
select is(
  pg_temp.hint_de($$ insert into public.receta_servicio (servicio_id, insumo_id, cantidad)
                     select (select id from public.servicio where codigo = 'TEST-BOM-LAB'), pg_temp.insumo('TEST-BOM-FEFO'), 1 $$),
  'PERMISO_DENEGADO', 'un técnico no edita recetas');

select pg_temp.como(1);
select lives_ok($$
  insert into public.receta_servicio (servicio_id, insumo_id, cantidad)
  select (select id from public.servicio where codigo = 'TEST-BOM-LAB'), pg_temp.insumo(c), q
  from (values ('TEST-BOM-FEFO', 1), ('TEST-BOM-ROJO', 1), ('TEST-BOM-GEN', 5), ('TEST-BOM-AUT', 2), ('TEST-BOM-OFF', 1)) v (c, q)
$$, 'el admin arma la receta');
select throws_ok($$
  insert into public.receta_servicio (servicio_id, insumo_id, cantidad)
  select (select id from public.servicio where codigo = 'TEST-BOM-SIN'), pg_temp.insumo('TEST-BOM-FEFO'), 0 $$,
  '23514', null, 'la cantidad de la receta es positiva');
select throws_ok($$
  insert into public.receta_servicio (servicio_id, insumo_id, cantidad)
  select (select id from public.servicio where codigo = 'TEST-BOM-LAB'), pg_temp.insumo('TEST-BOM-FEFO'), 2 $$,
  '23505', null, 'un insumo aparece una sola vez por servicio');
select throws_ok($$ update public.receta_servicio set servicio_id = servicio_id $$,
  '42501', null, 'servicio e insumo de la receta no se cambian');
-- Insumo desactivado: su línea no se consume.
update public.insumo set activo = false where codigo = 'TEST-BOM-OFF';
select is(
  pg_temp.hint_de($$ insert into public.receta_servicio (servicio_id, insumo_id, cantidad)
                     select (select id from public.servicio where codigo = 'TEST-BOM-SIN'), pg_temp.insumo('TEST-BOM-OFF'), 1 $$),
  'INSUMO_NO_DISPONIBLE', 'no se agrega un insumo desactivado a una receta');

-- ---------------------------------------------------------------------------
-- Autorizar un lote 🔴 (antes de iniciar: AR7)
-- ---------------------------------------------------------------------------
select pg_temp.como(3);
select is(pg_temp.hint_de(format($$ select public.autorizar_lote_rojo(%s, 'Uso urgente') $$, pg_temp.lote('AR7'))),
  'PERMISO_DENEGADO', 'un técnico no autoriza lotes rojos');
select pg_temp.como(1);
select is(pg_temp.hint_de(format($$ select public.autorizar_lote_rojo(%s, '  ') $$, pg_temp.lote('AR7'))),
  'DATO_INVALIDO', 'la autorización exige motivo');
select is(pg_temp.hint_de(format($$ select public.autorizar_lote_rojo(%s, 'Uso') $$, pg_temp.lote('B30'))),
  'LOTE_NO_ROJO', 'un lote amarillo no se autoriza');
select is(pg_temp.hint_de(format($$ select public.autorizar_lote_rojo(%s, 'Uso') $$, pg_temp.lote('V'))),
  'LOTE_VENCIDO', 'un lote vencido no se autoriza nunca');
select is(pg_temp.hint_de(format($$ select public.autorizar_lote_rojo(%s, 'Uso') $$, pg_temp.lote('GEN'))),
  'LOTE_NO_ROJO', 'el lote genérico no necesita autorización');
insert into t_bom values ('aut', null, public.autorizar_lote_rojo(pg_temp.lote('AR7'), 'Se usa antes de que venza'));
select is((select r ->> 'motivo' from t_bom where n = 'aut'), 'Se usa antes de que venza', 'el admin autoriza el lote rojo');
select is(pg_temp.hint_de(format($$ select public.autorizar_lote_rojo(%s, 'Otra vez') $$, pg_temp.lote('AR7'))),
  'LOTE_YA_AUTORIZADO', 'no se autoriza dos veces');
select is(
  (select autorizado_por from public.autorizacion_lote_rojo where lote_id = pg_temp.lote('AR7')),
  '00000000-0000-4000-a700-000000000001'::uuid, 'la autorización guarda quién la dio');

-- ---------------------------------------------------------------------------
-- Órdenes pagadas: O1 y O2 con receta, O3 sin receta
-- ---------------------------------------------------------------------------
select pg_temp.como(2);
insert into t_bom select n, (public.crear_orden(
  (select id from public.paciente where identificacion = 'BOMTEST001'),
  array[(select id from public.servicio where codigo = s)]) ->> 'orden_id')::bigint, null
from (values ('O1', 'TEST-BOM-LAB'), ('O2', 'TEST-BOM-LAB'), ('O3', 'TEST-BOM-SIN')) v (n, s);
insert into t_bom select 'E' || substr(t.n, 2), e.id, null from t_bom t join public.estudio e on e.orden_id = t.id where t.n like 'O%';
do $$ begin
  perform public.abrir_caja(0);
  perform public.registrar_pagos(pg_temp.id_de('O1'), '[{"metodo":"EFECTIVO","monto":"10.00"}]');
  perform public.registrar_pagos(pg_temp.id_de('O2'), '[{"metodo":"EFECTIVO","monto":"10.00"}]');
  perform public.registrar_pagos(pg_temp.id_de('O3'), '[{"metodo":"EFECTIVO","monto":"10.00"}]');
end $$;

-- ---------------------------------------------------------------------------
-- Consumo FEFO al iniciar E1
-- ---------------------------------------------------------------------------
select pg_temp.como(3);
select lives_ok($$ select public.cambiar_estado(pg_temp.id_de('E1'), 'EN_PROCESO') $$, 'el técnico inicia el estudio');

-- CA1: A (60 d) y B (30 d) → se descuenta de B.
select is(pg_temp.disp('B30'), 9::numeric, 'CA1: FEFO descuenta del lote que vence antes (30 d)');
select is(pg_temp.disp('A60'), 10::numeric, 'CA1: el lote de 60 d no se toca');
select is(pg_temp.disp('R10'), 10::numeric, 'un lote rojo sin autorizar se salta aunque venza antes');
select is(pg_temp.disp('V'), 10::numeric, 'un lote vencido nunca se consume');

-- CA2: solo un lote 🔴 sin autorizar → faltante, sin consumir del rojo.
select is(pg_temp.disp('SR5'), 10::numeric, 'CA2: no se consume del lote rojo sin autorizar');
select results_eq(
  format($$ select trim_scale(cantidad), causa, resuelto from public.faltante_consumo
            where estudio_id = %s and insumo_id = %s $$, pg_temp.id_de('E1'), pg_temp.insumo('TEST-BOM-ROJO')),
  $$ values (1::numeric, 'LOTE_ROJO_SIN_AUTORIZAR'::text, false) $$,
  'CA2: se registra el faltante con su causa');

-- Stock insuficiente: consume lo que hay y registra el resto.
select is(pg_temp.disp('GEN'), 0::numeric, 'se consume todo el lote genérico disponible');
select results_eq(
  format($$ select trim_scale(cantidad_requerida), trim_scale(cantidad), causa from public.faltante_consumo
            where estudio_id = %s and insumo_id = %s $$, pg_temp.id_de('E1'), pg_temp.insumo('TEST-BOM-GEN')),
  $$ values (5::numeric, 2::numeric, 'SIN_STOCK'::text) $$,
  'faltante por stock insuficiente (pedía 5, había 3)');

-- Lote rojo autorizado: entra al FEFO (vence antes que el verde).
select is(pg_temp.disp('AR7'), 3::numeric, 'el lote rojo autorizado se consume primero');
select is(pg_temp.disp('AG100'), 5::numeric, 'el lote verde no se toca');
select is(pg_temp.disp('OFF'), 5::numeric, 'un insumo desactivado no se consume');

select results_eq(
  format($$ select count(*)::int, count(*) filter (where usuario_id = '00000000-0000-4000-a700-000000000003')::int
            from public.movimiento_inventario where estudio_id = %s and tipo = 'CONSUMO' $$, pg_temp.id_de('E1')),
  $$ values (3, 3) $$,
  'cada consumo queda en el kardex con el estudio y quien lo inició');
select is(
  (select count(*)::int from public.v_faltante_consumo where estudio_id = pg_temp.id_de('E1') and not resuelto),
  2, 'v_faltante_consumo muestra los faltantes pendientes');
select results_eq(
  format($$ select insumo_codigo, trim_scale(cantidad_consumida), trim_scale(cantidad_merma)
            from public.v_consumo_estudio where estudio_id = %s order by insumo_codigo $$, pg_temp.id_de('E1')),
  $$ values ('TEST-BOM-AUT'::text, 2::numeric, 0::numeric), ('TEST-BOM-FEFO', 1, 0), ('TEST-BOM-GEN', 3, 0) $$,
  'v_consumo_estudio resume lo consumido por insumo');

-- Volver de POR_VALIDAR a EN_PROCESO no consume otra vez.
select lives_ok($$ select public.cambiar_estado(pg_temp.id_de('E1'), 'POR_VALIDAR') $$, 'se envía a validar');
select lives_ok($$ select public.cambiar_estado(pg_temp.id_de('E1'), 'EN_PROCESO') $$, 'se devuelve a EN_PROCESO');
select is(
  (select count(*)::int from public.movimiento_inventario where estudio_id = pg_temp.id_de('E1')),
  3, 'volver a EN_PROCESO no consume de nuevo');

-- Servicio sin receta: no consume ni registra faltantes.
select lives_ok($$ select public.cambiar_estado(pg_temp.id_de('E3'), 'EN_PROCESO') $$, 'se inicia un estudio sin receta');
select is(
  (select count(*)::int from public.movimiento_inventario where estudio_id = pg_temp.id_de('E3'))
  + (select count(*)::int from public.faltante_consumo where estudio_id = pg_temp.id_de('E3')),
  0, 'sin receta no hay consumo ni faltante');

-- ---------------------------------------------------------------------------
-- Resolver un faltante
-- ---------------------------------------------------------------------------
select is(
  pg_temp.hint_de(format($$ select public.resolver_faltante(%s, 'x') $$,
    (select id from public.faltante_consumo where estudio_id = pg_temp.id_de('E1') and insumo_id = pg_temp.insumo('TEST-BOM-GEN')))),
  'PERMISO_DENEGADO', 'un técnico no resuelve faltantes');
select throws_ok($$ update public.faltante_consumo set resuelto = true $$, '42501', null, 'nadie cambia faltantes directo');
select pg_temp.como(1);
select is(
  pg_temp.hint_de(format($$ select public.resolver_faltante(%s, ' ') $$,
    (select id from public.faltante_consumo where estudio_id = pg_temp.id_de('E1') and insumo_id = pg_temp.insumo('TEST-BOM-GEN')))),
  'DATO_INVALIDO', 'resolver exige una nota');
select lives_ok(
  format($$ select public.resolver_faltante(%s, 'Se usaron guantes de otra caja') $$,
    (select id from public.faltante_consumo where estudio_id = pg_temp.id_de('E1') and insumo_id = pg_temp.insumo('TEST-BOM-GEN'))),
  'el admin resuelve un faltante');
select is(
  pg_temp.hint_de(format($$ select public.resolver_faltante(%s, 'Otra vez') $$,
    (select id from public.faltante_consumo where estudio_id = pg_temp.id_de('E1') and insumo_id = pg_temp.insumo('TEST-BOM-GEN')))),
  'FALTANTE_RESUELTO', 'un faltante se resuelve una sola vez');

-- ---------------------------------------------------------------------------
-- Anulación: reversión al mismo lote o merma (CA3)
-- ---------------------------------------------------------------------------
do $$ begin perform public.abrir_caja(0); end $$;
select is(
  pg_temp.hint_de(format($$ select public.anular_orden(%s, 'Error', '{"a":1}') $$, pg_temp.id_de('O1'))),
  'DATO_INVALIDO', 'insumos usados debe ser una lista');
select is(
  pg_temp.hint_de(format($$ select public.anular_orden(%s, 'Error', '[{"estudio_id":"x","insumo_id":1}]') $$, pg_temp.id_de('O1'))),
  'DATO_INVALIDO', 'cada insumo usado es {estudio_id, insumo_id} numéricos');
select is(
  pg_temp.hint_de(format($$ select public.anular_orden(%s, 'Error', %L) $$, pg_temp.id_de('O1'),
    jsonb_build_array(jsonb_build_object('estudio_id', pg_temp.id_de('E1'), 'insumo_id', pg_temp.insumo('TEST-BOM-ROJO'))))),
  'DATO_INVALIDO', 'no se marca como usado un insumo que el estudio no consumió');

-- E1: el reactivo FEFO se marca como usado (MERMA); el resto vuelve a su lote.
insert into t_bom values ('anula1', null, public.anular_orden(pg_temp.id_de('O1'), 'Paciente se retiró',
  jsonb_build_array(jsonb_build_object('estudio_id', pg_temp.id_de('E1'), 'insumo_id', pg_temp.insumo('TEST-BOM-FEFO')))));

select is(pg_temp.disp('AR7'), 5::numeric, 'CA3: lo no usado vuelve a su lote original (rojo autorizado)');
select is(pg_temp.disp('GEN'), 3::numeric, 'CA3: lo no usado vuelve a su lote original (genérico)');
select is(pg_temp.disp('B30'), 9::numeric, 'lo usado no vuelve al stock (merma)');
select results_eq(
  format($$ select tipo, trim_scale(cantidad), lote_id from public.movimiento_inventario
            where estudio_id = %s and insumo_id = %s order by id $$, pg_temp.id_de('E1'), pg_temp.insumo('TEST-BOM-FEFO')),
  format($$ values ('CONSUMO'::text, -1::numeric, %1$s::bigint), ('REVERSION', 1, %1$s), ('MERMA', -1, %1$s) $$, pg_temp.lote('B30')),
  'lo usado queda como REVERSION + MERMA en el mismo lote');
select is(
  (select jsonb_array_length(r -> 'insumos' -> 'mermas') || '/' || jsonb_array_length(r -> 'insumos' -> 'revertidos')
   from t_bom where n = 'anula1'),
  '1/2', 'anular_orden devuelve las mermas y las reversiones');
select results_eq(
  format($$ select insumo_codigo, trim_scale(cantidad_consumida), trim_scale(cantidad_merma)
            from public.v_consumo_estudio where estudio_id = %s order by insumo_codigo $$, pg_temp.id_de('E1')),
  $$ values ('TEST-BOM-AUT'::text, 0::numeric, 0::numeric), ('TEST-BOM-FEFO', 0, 1), ('TEST-BOM-GEN', 0, 0) $$,
  'tras anular, el consumo neto es cero y la merma queda registrada');
select is(
  (select count(*)::int from public.faltante_consumo where estudio_id = pg_temp.id_de('E1') and not resuelto),
  0, 'los faltantes pendientes del estudio anulado se resuelven');

-- E2 con la versión de dos parámetros: todo vuelve a su lote.
select pg_temp.como(3);
select lives_ok($$ select public.cambiar_estado(pg_temp.id_de('E2'), 'EN_PROCESO') $$, 'se inicia E2');
select is(pg_temp.disp('B30'), 8::numeric, 'E2 consume del lote B');
select pg_temp.como(1);
select lives_ok(format($$ select public.anular_orden(%s, 'Orden duplicada') $$, pg_temp.id_de('O2')),
  'anular_orden(orden, motivo) sigue funcionando');
select is(pg_temp.disp('B30'), 9::numeric, 'sin marcar usados, todo vuelve a su lote');
select is(
  (select count(*)::int from public.movimiento_inventario where estudio_id = pg_temp.id_de('E2') and tipo = 'MERMA'),
  0, 'sin marcar usados no hay merma');

reset role;
select * from finish();
rollback;
