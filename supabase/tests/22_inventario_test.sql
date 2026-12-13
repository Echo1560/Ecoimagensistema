-- pgTAP — M4-01: insumos, proveedores, lotes, kardex, semáforo y stock.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(40);

-- ---------------------------------------------------------------------------
-- Datos de prueba (ficticios)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-a600-000000000001', 'admin.inv@ejemplo.test'),
  ('00000000-0000-4000-a600-000000000002', 'recepcion.inv@ejemplo.test'),
  ('00000000-0000-4000-a600-000000000003', 'lab.inv@ejemplo.test'),
  ('00000000-0000-4000-a600-000000000004', 'rx.inv@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area, registro_profesional, activo) values
  ('00000000-0000-4000-a600-000000000001', 'Admin Inventario Prueba', 'admin', null, null, true),
  ('00000000-0000-4000-a600-000000000002', 'Recepción Inventario Prueba', 'recepcion', null, null, true),
  ('00000000-0000-4000-a600-000000000003', 'Lab Inventario Prueba', 'tecnico', 'LAB', 'PRUEBA-INV-LAB', true),
  ('00000000-0000-4000-a600-000000000004', 'Rx Inventario Prueba', 'tecnico', 'RX', 'PRUEBA-INV-RX', true);

create temp table t_inv (n text primary key, id bigint) on commit drop;
grant select, insert on t_inv to authenticated;
create function pg_temp.id_de(p_n text) returns bigint language sql as $$ select id from t_inv where n = p_n $$;
create function pg_temp.como(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims',
    format('{"sub":"00000000-0000-4000-a600-00000000000%s","role":"authenticated"}', p_n), true) $$;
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
create function pg_temp.disponible(p_lote text) returns numeric language sql as $$
  select cantidad_disponible from public.lote where id = pg_temp.id_de(p_lote) $$;

-- ---------------------------------------------------------------------------
-- Semáforo con fechas fijas (límites 45, 15 y vencido)
-- ---------------------------------------------------------------------------
select results_eq(
  $$ select app.semaforo_lote(date '2027-01-01' + d, date '2027-01-01')
     from unnest(array[46, 45, 15, 14, 10, 1, 0, -3]) d $$,
  $$ values ('VERDE'), ('AMARILLO'), ('AMARILLO'), ('ROJO'), ('ROJO'), ('ROJO'), ('VENCIDO'), ('VENCIDO') $$,
  'semáforo: >45 verde, 15–45 amarillo, <15 rojo, ≤0 vencido'
);
select is(app.semaforo_lote(null, date '2027-01-01'), null, 'sin caducidad (lote genérico) no hay semáforo');
select is(app.icono_semaforo('ROJO'), '🔴', 'el icono del rojo es 🔴');

-- ---------------------------------------------------------------------------
-- Maestros: solo el admin escribe
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.como(1);
with x as (
  insert into public.proveedor (nombre, ruc) values ('Proveedor Prueba Inventario', '1700000000001') returning id)
insert into t_inv select 'prov', id from x;
with x as (
  insert into public.proveedor (nombre, activo) values ('Proveedor Inactivo Prueba', false) returning id)
insert into t_inv select 'prov_inactivo', id from x;
with x as (
  insert into public.insumo (codigo, nombre, categoria, unidad, area, stock_minimo)
  values ('TEST-INV-REA', 'Reactivo de prueba', 'REACTIVO', 'prueba', 'LAB', 10) returning id)
insert into t_inv select 'reactivo', id from x;
with x as (
  insert into public.insumo (codigo, nombre, categoria, unidad, area, stock_minimo, controla_caducidad)
  values ('TEST-INV-GUA', 'Guantes de prueba', 'ASEO_GENERAL', 'caja', null, 2, false) returning id)
insert into t_inv select 'guante', id from x;

select pg_temp.como(2);
select is(
  pg_temp.hint_de($$ insert into public.insumo (codigo, nombre, categoria, unidad) values ('TEST-INV-X', 'X', 'REACTIVO', 'u') $$),
  'PERMISO_DENEGADO', 'Recepción no crea insumos');
select is(
  pg_temp.hint_de($$ insert into public.proveedor (nombre) values ('Otro proveedor') $$),
  'PERMISO_DENEGADO', 'Recepción no crea proveedores');
select is((select count(*)::int from public.insumo where codigo like 'TEST-INV-%'), 2, 'Recepción ve los insumos');

select pg_temp.como(3);
select is(
  pg_temp.hint_de(format($$ update public.insumo set stock_minimo = 0 where id = %s $$, pg_temp.id_de('reactivo'))),
  'PERMISO_DENEGADO', 'un técnico no edita insumos');

-- ---------------------------------------------------------------------------
-- ingresar_lote
-- ---------------------------------------------------------------------------
select pg_temp.como(1);
insert into t_inv select 'rojo', (public.ingresar_lote(pg_temp.id_de('reactivo'), pg_temp.id_de('prov'), 30, 'L-ROJO', app.hoy() + 10) ->> 'lote_id')::bigint;
insert into t_inv select 'verde', (public.ingresar_lote(pg_temp.id_de('reactivo'), pg_temp.id_de('prov'), 5.5, 'L-VERDE', app.hoy() + 90) ->> 'lote_id')::bigint;

select is(
  (select semaforo || ' ' || icono from public.v_lote_semaforo where lote_id = pg_temp.id_de('rojo')),
  'ROJO 🔴', 'un lote que vence en 10 días aparece 🔴');
select is((select dias_para_vencer from public.v_lote_semaforo where lote_id = pg_temp.id_de('rojo')), 10, 'dias_para_vencer = 10');
select is(pg_temp.disponible('rojo'), 30.000, 'el ingreso suma el stock del lote');

select is(
  (public.ingresar_lote(pg_temp.id_de('reactivo'), pg_temp.id_de('prov'), 20, 'L-ROJO', app.hoy() + 10) ->> 'lote_id')::bigint,
  pg_temp.id_de('rojo'), 'un ingreso del mismo lote y caducidad suma al lote existente');
select is(pg_temp.disponible('rojo'), 50.000, 'el lote queda con 30 + 20');
select is(
  (select count(*)::int from public.movimiento_inventario where lote_id = pg_temp.id_de('rojo') and tipo = 'ENTRADA'),
  2, 'cada ingreso es una ENTRADA en el kardex');
select is(
  (select usuario_id from public.movimiento_inventario where lote_id = pg_temp.id_de('rojo') order by id limit 1),
  '00000000-0000-4000-a600-000000000001'::uuid, 'el kardex guarda quién ingresó');

select is(
  pg_temp.hint_de(format($$ select public.ingresar_lote(%s, %s, 1, 'L-ROJO', app.hoy() + 11) $$, pg_temp.id_de('reactivo'), pg_temp.id_de('prov'))),
  'LOTE_CADUCIDAD_DISTINTA', 'el mismo número de lote con otra caducidad se rechaza');
select is(
  pg_temp.hint_de(format($$ select public.ingresar_lote(%s, %s, 1, 'L-VIEJO', app.hoy()) $$, pg_temp.id_de('reactivo'), pg_temp.id_de('prov'))),
  'LOTE_VENCIDO', 'un lote que vence hoy no se ingresa');
select is(
  pg_temp.hint_de(format($$ select public.ingresar_lote(%s, %s, 1) $$, pg_temp.id_de('reactivo'), pg_temp.id_de('prov'))),
  'DATO_INVALIDO', 'un insumo con caducidad exige lote y fecha');
select is(
  pg_temp.hint_de(format($$ select public.ingresar_lote(%s, %s, 0, 'L-CERO', app.hoy() + 60) $$, pg_temp.id_de('reactivo'), pg_temp.id_de('prov'))),
  'DATO_INVALIDO', 'cantidad 0 se rechaza');
select is(
  pg_temp.hint_de(format($$ select public.ingresar_lote(%s, %s, 1.2345, 'L-DEC', app.hoy() + 60) $$, pg_temp.id_de('reactivo'), pg_temp.id_de('prov'))),
  'DATO_INVALIDO', 'más de 3 decimales se rechaza');
select is(
  pg_temp.hint_de(format($$ select public.ingresar_lote(%s, %s, 1, 'L-PI', app.hoy() + 60) $$, pg_temp.id_de('reactivo'), pg_temp.id_de('prov_inactivo'))),
  'PROVEEDOR_NO_DISPONIBLE', 'un proveedor inactivo no se usa');

-- Insumo sin caducidad: lote genérico único, fuera del semáforo.
insert into t_inv select 'generico', (public.ingresar_lote(pg_temp.id_de('guante'), pg_temp.id_de('prov'), 3) ->> 'lote_id')::bigint;
select is(
  (public.ingresar_lote(pg_temp.id_de('guante'), pg_temp.id_de('prov'), 2) ->> 'lote_id')::bigint,
  pg_temp.id_de('generico'), 'los ingresos sin caducidad van al mismo lote genérico');
select is(
  (select numero_lote || ' ' || coalesce(fecha_caducidad::text, '-') from public.lote where id = pg_temp.id_de('generico')),
  'GENERICO -', 'el lote genérico no tiene caducidad');
select is((select count(*)::int from public.v_lote_semaforo where lote_id = pg_temp.id_de('generico')), 0, 'el lote genérico no está en el semáforo');
select is(
  pg_temp.hint_de(format($$ select public.ingresar_lote(%s, %s, 1, 'L-1', app.hoy() + 60) $$, pg_temp.id_de('guante'), pg_temp.id_de('prov'))),
  'DATO_INVALIDO', 'un insumo sin caducidad no acepta lote ni fecha');
select is(
  pg_temp.hint_de(format($$ update public.insumo set controla_caducidad = true where id = %s $$, pg_temp.id_de('guante'))),
  'INSUMO_CON_LOTES', 'controla_caducidad no cambia si el insumo ya tiene lotes');

select pg_temp.como(2);
select is(
  pg_temp.hint_de(format($$ select public.ingresar_lote(%s, %s, 1, 'L-REC', app.hoy() + 60) $$, pg_temp.id_de('reactivo'), pg_temp.id_de('prov'))),
  'PERMISO_DENEGADO', 'Recepción no ingresa lotes');

-- ---------------------------------------------------------------------------
-- salida_manual
-- ---------------------------------------------------------------------------
select pg_temp.como(3);
select is(
  pg_temp.hint_de(format($$ select public.salida_manual(%s, 50.001, 'Prueba') $$, pg_temp.id_de('rojo'))),
  'STOCK_INSUFICIENTE', 'una salida mayor al disponible se rechaza');
select is(pg_temp.disponible('rojo'), 50.000, 'el stock no cambia tras el rechazo');
select is(
  (public.salida_manual(pg_temp.id_de('rojo'), 4, 'Control de calidad del equipo') ->> 'cantidad_disponible')::numeric,
  46.000, 'el técnico de LAB registra una salida de su área');
select is(
  (select tipo || ' ' || cantidad || ' ' || saldo_lote || ' ' || motivo from public.movimiento_inventario
   where lote_id = pg_temp.id_de('rojo') order by id desc limit 1),
  'SALIDA_MANUAL -4.000 46.000 Control de calidad del equipo', 'la salida queda en el kardex con signo, saldo y motivo');
select is(
  pg_temp.hint_de(format($$ select public.salida_manual(%s, 1, '   ') $$, pg_temp.id_de('rojo'))),
  'DATO_INVALIDO', 'la salida exige motivo');
select is(
  pg_temp.hint_de(format($$ select public.salida_manual(%s, 1, 'Uso') $$, pg_temp.id_de('generico'))),
  'PERMISO_DENEGADO', 'un técnico no saca insumos generales (sin área)');

select pg_temp.como(4);
select is(
  pg_temp.hint_de(format($$ select public.salida_manual(%s, 1, 'Uso') $$, pg_temp.id_de('rojo'))),
  'PERMISO_DENEGADO', 'un técnico de RX no saca insumos de LAB');

select pg_temp.como(1);
select is(
  (public.salida_manual(pg_temp.id_de('generico'), 1, 'Caja rota', 'MERMA') ->> 'tipo'),
  'MERMA', 'el admin registra una merma de cualquier insumo');

-- ---------------------------------------------------------------------------
-- Kardex: única vía para cambiar la cantidad
-- ---------------------------------------------------------------------------
select throws_ok(
  format($$ update public.lote set cantidad_disponible = 999 where id = %s $$, pg_temp.id_de('rojo')),
  '42501', null, 'authenticated no tiene UPDATE sobre lote');
reset role;
select is(
  pg_temp.hint_de(format($$ update public.lote set cantidad_disponible = 999 where id = %s $$, pg_temp.id_de('rojo'))),
  'KARDEX_REQUERIDO', 'ni postgres cambia la cantidad sin movimiento');
select is(
  pg_temp.hint_de($$ update public.movimiento_inventario set cantidad = 1 $$),
  'REGISTRO_INMUTABLE', 'el kardex no se modifica');
select is(
  pg_temp.hint_de($$ delete from public.movimiento_inventario $$),
  'BORRADO_NO_PERMITIDO', 'el kardex no se borra');
select is(
  (select count(*)::int from public.lote l
   where l.cantidad_disponible <> (select coalesce(sum(m.cantidad), 0) from public.movimiento_inventario m where m.lote_id = l.id)),
  0, 'todo lote cuadra con la suma de su kardex');

-- ---------------------------------------------------------------------------
-- v_stock_insumo
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.como(2);
select results_eq(
  format($$ select stock_total, stock_utilizable, bajo_minimo, semaforo_proximo from public.v_stock_insumo where insumo_id in (%s, %s) order by codigo $$,
         pg_temp.id_de('guante'), pg_temp.id_de('reactivo')),
  $$ values (4.000::numeric, 4.000::numeric, false, null::text), (51.500::numeric, 51.500::numeric, false, 'ROJO') $$,
  'v_stock_insumo: stock total, utilizable, bajo mínimo y semáforo del lote más próximo'
);

select * from finish();
rollback;
