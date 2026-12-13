-- pgTAP — M4-03: stock mínimo y lista de reposición automática.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(30);

-- ---------------------------------------------------------------------------
-- Datos de prueba (ficticios)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-a700-000000000001', 'admin.rep@ejemplo.test'),
  ('00000000-0000-4000-a700-000000000002', 'recepcion.rep@ejemplo.test'),
  ('00000000-0000-4000-a700-000000000003', 'lab.rep@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area, registro_profesional, activo) values
  ('00000000-0000-4000-a700-000000000001', 'Admin Reposición Prueba', 'admin', null, null, true),
  ('00000000-0000-4000-a700-000000000002', 'Recepción Reposición Prueba', 'recepcion', null, null, true),
  ('00000000-0000-4000-a700-000000000003', 'Lab Reposición Prueba', 'tecnico', 'LAB', 'PRUEBA-REP-LAB', true);

create temp table t_rep (n text primary key, id bigint) on commit drop;
grant select, insert on t_rep to authenticated;
create function pg_temp.id_de(p_n text) returns bigint language sql as $$ select id from t_rep where n = p_n $$;
create function pg_temp.como(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims',
    format('{"sub":"00000000-0000-4000-a700-00000000000%s","role":"authenticated"}', p_n), true) $$;
create function pg_temp.hint_de(p_sql text) returns text language plpgsql as $$
declare v_hint text;
begin
  execute p_sql;
  raise exception using errcode = 'P0001', hint = 'SIN_ERROR', message = 'deshacer';
exception when others then
  get stacked diagnostics v_hint = pg_exception_hint;
  return nullif(v_hint, 'SIN_ERROR');
end $$;
-- Filas de la lista de un insumo: todas o solo las abiertas.
create function pg_temp.filas(p_insumo text, p_abiertas boolean default false) returns int language sql as $$
  select count(*)::int from public.lista_reposicion
  where insumo_id = pg_temp.id_de(p_insumo)
    and (not p_abiertas or estado in ('PENDIENTE', 'PEDIDO')) $$;
create function pg_temp.abierta(p_insumo text) returns public.lista_reposicion language sql as $$
  select * from public.lista_reposicion
  where insumo_id = pg_temp.id_de(p_insumo) and estado in ('PENDIENTE', 'PEDIDO') $$;

select has_table('public', 'lista_reposicion', 'existe la tabla lista_reposicion');

set local role authenticated;
select pg_temp.como(1);
with x as (insert into public.proveedor (nombre) values ('Proveedor Reposición Prueba') returning id)
insert into t_rep select 'prov', id from x;
with x as (
  insert into public.insumo (codigo, nombre, categoria, unidad, area, stock_minimo)
  values ('TEST-REP-REA', 'Reactivo reposición prueba', 'REACTIVO', 'prueba', 'LAB', 10) returning id)
insert into t_rep select 'reactivo', id from x;
with x as (
  insert into public.insumo (codigo, nombre, categoria, unidad, area, stock_minimo, controla_caducidad)
  values ('TEST-REP-PAP', 'Papel reposición prueba', 'ASEO_GENERAL', 'rollo', null, 5, false) returning id)
insert into t_rep select 'papel', id from x;
with x as (
  insert into public.insumo (codigo, nombre, categoria, unidad, area, stock_minimo, controla_caducidad)
  values ('TEST-REP-SIN', 'Insumo sin mínimo prueba', 'ASEO_GENERAL', 'unidad', null, 0, false) returning id)
insert into t_rep select 'sin_minimo', id from x;

-- ---------------------------------------------------------------------------
-- Criterio 1: mínimo 10, stock 11, se consumen 2 → aparece en la lista
-- ---------------------------------------------------------------------------
insert into t_rep select 'lote', (public.ingresar_lote(pg_temp.id_de('reactivo'), pg_temp.id_de('prov'), 11, 'L-REP-1', app.hoy() + 90) ->> 'lote_id')::bigint;
select is(pg_temp.filas('reactivo'), 0, 'con stock 11 y mínimo 10 no está en la lista');

select pg_temp.como(3);
select public.salida_manual(pg_temp.id_de('lote'), 2, 'Consumo de prueba');
select is(pg_temp.filas('reactivo'), 1, 'mínimo 10, stock 11, se consumen 2: aparece en la lista de reposición');
select is(
  (select estado || ' ' || stock_detectado || ' ' || stock_minimo from pg_temp.abierta('reactivo')),
  'PENDIENTE 9.000 10.000', 'entra PENDIENTE con el stock y el mínimo del momento');
select is(
  (select movimiento_id from pg_temp.abierta('reactivo')),
  (select max(id) from public.movimiento_inventario where insumo_id = pg_temp.id_de('reactivo')),
  'guarda el movimiento del kardex que lo dejó bajo el mínimo');

-- Criterio 2: ya en la lista, se consume más → no se duplica.
select public.salida_manual(pg_temp.id_de('lote'), 3, 'Más consumo de prueba');
select is(pg_temp.filas('reactivo'), 1, 'un insumo ya en la lista no se duplica al consumir más');

-- Lo ven todos los usuarios activos; nadie lo escribe directo.
select pg_temp.como(2);
select results_eq(
  format($$ select estado, stock_actual, stock_minimo_actual, faltante from public.v_lista_reposicion where insumo_id = %s $$, pg_temp.id_de('reactivo')),
  $$ values ('PENDIENTE'::text, 6.000::numeric, 10.000::numeric, 4.000::numeric) $$,
  'v_lista_reposicion: Recepción ve estado, stock actual, mínimo y faltante');
select throws_ok(
  format($$ insert into public.lista_reposicion (insumo_id, stock_detectado, stock_minimo) values (%s, 1, 2) $$, pg_temp.id_de('papel')),
  '42501', null, 'authenticated no inserta directo en la lista');
select throws_ok(
  $$ update public.lista_reposicion set estado = 'PEDIDO' $$,
  '42501', null, 'authenticated no actualiza directo la lista');
select is(
  pg_temp.hint_de(format($$ select public.marcar_reposicion_pedida(%s) $$, (pg_temp.abierta('reactivo')).id)),
  'PERMISO_DENEGADO', 'Recepción no marca pedidos');

-- ---------------------------------------------------------------------------
-- PENDIENTE → PEDIDO → RECIBIDO
-- ---------------------------------------------------------------------------
select pg_temp.como(1);
insert into t_rep select 'fila1', (public.marcar_reposicion_pedida((pg_temp.abierta('reactivo')).id) ->> 'id')::bigint;
select is(
  (select estado || ' ' || pedido_por from public.lista_reposicion where id = pg_temp.id_de('fila1')),
  'PEDIDO 00000000-0000-4000-a700-000000000001', 'el admin lo marca PEDIDO y queda quién');
select is(
  pg_temp.hint_de(format($$ select public.marcar_reposicion_pedida(%s) $$, pg_temp.id_de('fila1'))),
  'TRANSICION_INVALIDA', 'un PEDIDO no se vuelve a marcar');

select pg_temp.como(3);
select public.salida_manual(pg_temp.id_de('lote'), 1, 'Consumo con pedido en curso');
select is(pg_temp.filas('reactivo'), 1, 'un insumo PEDIDO tampoco se duplica al consumir más');

select pg_temp.como(1);
select public.ingresar_lote(pg_temp.id_de('reactivo'), pg_temp.id_de('prov'), 20, 'L-REP-2', app.hoy() + 120);
select is(
  (select estado from public.lista_reposicion where id = pg_temp.id_de('fila1')),
  'RECIBIDO', 'al ingresar un lote del insumo se marca RECIBIDO');
select is(
  (select recibido_movimiento_id from public.lista_reposicion where id = pg_temp.id_de('fila1')),
  (select max(id) from public.movimiento_inventario where insumo_id = pg_temp.id_de('reactivo') and tipo = 'ENTRADA'),
  'guarda la ENTRADA que lo recibió');
select is(pg_temp.filas('reactivo', true), 0, 'con stock 25 ya no queda abierto');
select is(
  pg_temp.hint_de(format($$ select public.marcar_reposicion_pedida(%s) $$, pg_temp.id_de('fila1'))),
  'TRANSICION_INVALIDA', 'un RECIBIDO no pasa a PEDIDO');

-- Vuelve a bajar: entra una fila nueva (la anterior ya está cerrada).
select pg_temp.como(3);
select public.salida_manual(pg_temp.id_de('lote'), 5, 'Agota el primer lote');
select pg_temp.como(1);
select public.salida_manual(l.id, 12, 'Baja otra vez del mínimo')
from public.lote l where l.insumo_id = pg_temp.id_de('reactivo') and l.numero_lote = 'L-REP-2';
select is(pg_temp.filas('reactivo'), 2, 'al volver a bajar del mínimo entra una fila nueva');

-- PENDIENTE → RECIBIDO directo; si el ingreso no alcanza, queda una PENDIENTE nueva.
select public.ingresar_lote(pg_temp.id_de('reactivo'), pg_temp.id_de('prov'), 1, 'L-REP-3', app.hoy() + 150);
select is(
  (select string_agg(estado, ',' order by id) from public.lista_reposicion where insumo_id = pg_temp.id_de('reactivo')),
  'RECIBIDO,RECIBIDO,PENDIENTE', 'un ingreso marca RECIBIDO y, si el stock sigue bajo el mínimo (9), entra otra PENDIENTE');

-- ---------------------------------------------------------------------------
-- Cambios del insumo y revisión
-- ---------------------------------------------------------------------------
select public.ingresar_lote(pg_temp.id_de('papel'), pg_temp.id_de('prov'), 6);
select is(pg_temp.filas('papel'), 0, 'papel con 6 y mínimo 5 no está en la lista');
update public.insumo set stock_minimo = 8 where id = pg_temp.id_de('papel');
select is(pg_temp.filas('papel', true), 1, 'subir el mínimo por encima del stock lo agrega a la lista');

-- Un insumo con mínimo 0 nunca entra; uno inactivo tampoco.
select public.ingresar_lote(pg_temp.id_de('sin_minimo'), pg_temp.id_de('prov'), 1);
select public.salida_manual(l.id, 1, 'Agotar') from public.lote l where l.insumo_id = pg_temp.id_de('sin_minimo');
select is(pg_temp.filas('sin_minimo'), 0, 'un insumo con mínimo 0 no entra en la lista');

-- revisar_lista_reposicion: recoge un insumo que quedó bajo el mínimo sin
-- movimiento (simulado actualizando el mínimo sin disparar triggers).
reset role;
set local session_replication_role = replica;
update public.insumo set stock_minimo = 3 where id = pg_temp.id_de('sin_minimo');
set local session_replication_role = origin;
set local role authenticated;
select pg_temp.como(1);
select is(public.revisar_lista_reposicion(), 1, 'revisar_lista_reposicion agrega el insumo que quedó bajo el mínimo');
select is(public.revisar_lista_reposicion(), 0, 'revisar_lista_reposicion es idempotente');
select pg_temp.como(2);
select is(
  pg_temp.hint_de($$ select public.revisar_lista_reposicion() $$),
  'PERMISO_DENEGADO', 'Recepción no ejecuta la revisión');

-- ---------------------------------------------------------------------------
-- Consumo por receta (M4-02) al iniciar un estudio: pasa por el mismo trigger
-- ---------------------------------------------------------------------------
select pg_temp.como(1);
insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono) values
  ('PASAPORTE', 'REPTEST001', 'Rita', 'Reposición Ficticia', 'F', date '1985-05-05', '0990000801');
insert into public.servicio (codigo, nombre, area, precio, tiempo_entrega, horas_estimadas) values
  ('TEST-REP-SRV', 'Servicio de prueba reposición', 'LAB', 10.00, 'RUTINA', 4);
with x as (
  insert into public.insumo (codigo, nombre, categoria, unidad, area, stock_minimo)
  values ('TEST-REP-BOM', 'Reactivo receta reposición prueba', 'REACTIVO', 'prueba', 'LAB', 10) returning id)
insert into t_rep select 'bom', id from x;
select public.ingresar_lote(pg_temp.id_de('bom'), pg_temp.id_de('prov'), 11, 'L-REP-BOM', app.hoy() + 90);
insert into public.receta_servicio (servicio_id, insumo_id, cantidad)
select id, pg_temp.id_de('bom'), 2 from public.servicio where codigo = 'TEST-REP-SRV';

select pg_temp.como(2);
insert into t_rep select 'orden', (public.crear_orden(
  (select id from public.paciente where identificacion = 'REPTEST001'),
  array[(select id from public.servicio where codigo = 'TEST-REP-SRV')]) ->> 'orden_id')::bigint;
insert into t_rep select 'estudio', e.id from public.estudio e where e.orden_id = pg_temp.id_de('orden');
do $$ begin
  perform public.abrir_caja(0);
  perform public.registrar_pagos(pg_temp.id_de('orden'), '[{"metodo":"EFECTIVO","monto":"10.00"}]');
end $$;

select is(pg_temp.filas('bom'), 0, 'receta: con stock 11 y mínimo 10 no está en la lista');
select pg_temp.como(3);
select public.cambiar_estado(pg_temp.id_de('estudio'), 'EN_PROCESO');
select results_eq(
  format($$ select r.estado, r.stock_detectado, m.tipo, m.estudio_id
            from public.lista_reposicion r join public.movimiento_inventario m on m.id = r.movimiento_id
            where r.insumo_id = %s $$, pg_temp.id_de('bom')),
  format($$ values ('PENDIENTE'::text, 9.000::numeric, 'CONSUMO'::text, %s::bigint) $$, pg_temp.id_de('estudio')),
  'el consumo FEFO de M4-02 al iniciar el estudio deja el insumo en la lista (stock 9 < 10)');

-- ---------------------------------------------------------------------------
-- Integridad para cualquier rol
-- ---------------------------------------------------------------------------
reset role;
select is(
  pg_temp.hint_de(format($$ update public.lista_reposicion set estado = 'PENDIENTE' where id = %s $$, pg_temp.id_de('fila1'))),
  'TRANSICION_INVALIDA', 'ni postgres devuelve un RECIBIDO a PENDIENTE');
select is(
  pg_temp.hint_de(format($$ update public.lista_reposicion set stock_detectado = 0 where id = %s $$, pg_temp.id_de('fila1'))),
  'REGISTRO_INMUTABLE', 'los datos de detección no cambian');
select throws_ok(
  format($$ insert into public.lista_reposicion (insumo_id, stock_detectado, stock_minimo) values (%s, 1, 8) $$, pg_temp.id_de('papel')),
  '23505', null, 'la base rechaza una segunda fila abierta del mismo insumo');

select * from finish();
rollback;
