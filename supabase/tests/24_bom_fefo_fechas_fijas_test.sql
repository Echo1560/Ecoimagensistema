-- pgTAP — M4-07: BOM, FEFO y semáforo con un "hoy" FIJO inyectado
-- (app.consumir_bom(estudio, hoy)), sin depender de la fecha real.
-- Límites 15 y 45 días, vencido, varios lotes, lote rojo autorizado o no,
-- varios insumos con faltante y reversión vs merma al anular.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select no_plan();

-- Hoy ficticio: todas las caducidades son fechas literales respecto a él.
create temp table t_hoy (d date);
insert into t_hoy values (date '2027-06-01');
grant select on t_hoy to authenticated;

insert into auth.users (id, email) values
  ('00000000-0000-4000-a800-000000000001', 'admin.fijo@ejemplo.test'),
  ('00000000-0000-4000-a800-000000000002', 'recepcion.fijo@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area, registro_profesional, activo) values
  ('00000000-0000-4000-a800-000000000001', 'Admin Fijo Prueba', 'admin', null, null, true),
  ('00000000-0000-4000-a800-000000000002', 'Recepción Fijo Prueba', 'recepcion', null, null, true);
insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono) values
  ('PASAPORTE', 'FIJOTEST001', 'Luis', 'Fecha Ficticia', 'M', date '1985-05-05', '0990000801');
insert into public.servicio (codigo, nombre, area, precio, tiempo_entrega, horas_estimadas) values
  ('TEST-FIJO-LAB', 'Servicio de prueba fechas fijas', 'LAB', 10.00, 'RUTINA', 4);
insert into public.proveedor (nombre) values ('Proveedor Prueba Fijo');
-- Un insumo por escenario de límite; cada uno con un único lote de 10.
insert into public.insumo (codigo, nombre, categoria, unidad, area, controla_caducidad)
select 'TEST-FIJO-' || c, 'Insumo ' || c, 'REACTIVO', 'prueba', 'LAB', true
from unnest(array['D46','D45','D15','D14','D1','D0','MULTI','SINAUT','AUT','SINSTOCK']) c;

-- (insumo, número, días respecto al "hoy" fijo, cantidad)
create temp table t_lote_def (insumo text, numero text, dias int, cantidad numeric) on commit drop;
insert into t_lote_def values
  ('D46', 'L', 46, 10), ('D45', 'L', 45, 10), ('D15', 'L', 15, 10), ('D14', 'L', 14, 10),
  ('D1',  'L',  1, 10), ('D0',  'L',  0, 10),
  ('MULTI', 'M90', 90, 4), ('MULTI', 'M20', 20, 3), ('MULTI', 'M10', 10, 5), ('MULTI', 'M0', -5, 9),
  ('SINAUT', 'R', 5, 10),
  ('AUT', 'AR', 5, 10), ('AUT', 'AV', 60, 10),
  ('SINSTOCK', 'S', 30, 1);
insert into public.lote (insumo_id, numero_lote, fecha_caducidad, generico, proveedor_id)
select i.id, d.numero, (select d0 from (select (select d from t_hoy) as d0) x) + d.dias, false,
       (select id from public.proveedor where nombre = 'Proveedor Prueba Fijo')
from t_lote_def d join public.insumo i on i.codigo = 'TEST-FIJO-' || d.insumo;
insert into public.movimiento_inventario (lote_id, insumo_id, tipo, cantidad, saldo_lote, proveedor_id)
select l.id, l.insumo_id, 'ENTRADA', d.cantidad, 0, l.proveedor_id
from t_lote_def d join public.insumo i on i.codigo = 'TEST-FIJO-' || d.insumo
join public.lote l on l.insumo_id = i.id and l.numero_lote = d.numero
order by l.id;

create function pg_temp.disp(p_insumo text, p_numero text) returns numeric language sql as $$
  select trim_scale(l.cantidad_disponible) from public.lote l join public.insumo i on i.id = l.insumo_id
  where i.codigo = 'TEST-FIJO-' || p_insumo and l.numero_lote = p_numero $$;
create function pg_temp.lote(p_insumo text, p_numero text) returns bigint language sql as $$
  select l.id from public.lote l join public.insumo i on i.id = l.insumo_id
  where i.codigo = 'TEST-FIJO-' || p_insumo and l.numero_lote = p_numero $$;
create function pg_temp.como(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims',
    format('{"sub":"00000000-0000-4000-a800-00000000000%s","role":"authenticated"}', p_n), true) $$;

-- ---------------------------------------------------------------------------
-- Semáforo y lote consumible en los límites, con el hoy fijo
-- ---------------------------------------------------------------------------
select results_eq(
  $$ select app.semaforo_lote((select d from t_hoy) + d, (select d from t_hoy))
     from unnest(array[46, 45, 16, 15, 14, 1, 0, -1]) d $$,
  $$ values ('VERDE'), ('AMARILLO'), ('AMARILLO'), ('AMARILLO'), ('ROJO'), ('ROJO'), ('VENCIDO'), ('VENCIDO') $$,
  'semáforo con hoy fijo: 46 verde, 45 y 15 amarillo, 14 y 1 rojo, 0 y −1 vencido');
select results_eq(
  $$ select app.lote_consumible(0, (select d from t_hoy) + d, false, (select d from t_hoy))
     from unnest(array[46, 45, 15, 14, 1, 0]) d $$,
  $$ values (true), (true), (true), (false), (false), (false) $$,
  'sin autorización solo 🟢 y 🟡 se consumen; 🔴 y vencido no');

-- ---------------------------------------------------------------------------
-- Orden y estudio con receta de varios insumos
-- ---------------------------------------------------------------------------
select pg_temp.como(1);
insert into public.receta_servicio (servicio_id, insumo_id, cantidad)
select (select id from public.servicio where codigo = 'TEST-FIJO-LAB'), i.id, q
from (values ('D46', 1), ('D45', 1), ('D15', 1), ('D14', 1), ('D1', 1), ('D0', 1),
             ('MULTI', 8), ('SINAUT', 2), ('AUT', 3), ('SINSTOCK', 4)) v (c, q)
join public.insumo i on i.codigo = 'TEST-FIJO-' || v.c;

create temp table t_ids (n text primary key, id bigint);
grant select, insert on t_ids to authenticated;
select pg_temp.como(2);
set local role authenticated;
insert into t_ids select 'O', (public.crear_orden(
  (select id from public.paciente where identificacion = 'FIJOTEST001'),
  array[(select id from public.servicio where codigo = 'TEST-FIJO-LAB')]) ->> 'orden_id')::bigint;
insert into t_ids select 'E', e.id from public.estudio e join t_ids o on o.n = 'O' and e.orden_id = o.id;
reset role;

-- Autorización del lote 🔴 de AUT y (sin efecto) del lote vencido D0. Se inserta directo
-- porque autorizar_lote_rojo() valida contra el hoy real y aquí el hoy es ficticio.
insert into public.autorizacion_lote_rojo (lote_id, motivo, autorizado_por)
select pg_temp.lote(c, n), 'Autorización de prueba', '00000000-0000-4000-a800-000000000001'
from (values ('AUT', 'AR'), ('D0', 'L')) v (c, n);

-- ---------------------------------------------------------------------------
-- Consumo con hoy fijo
-- ---------------------------------------------------------------------------
create temp table t_res (r jsonb);
insert into t_res select app.consumir_bom((select id from t_ids where n = 'E'), (select d from t_hoy));

select is(pg_temp.disp('D46', 'L'), 9::numeric, '46 días (🟢) se consume');
select is(pg_temp.disp('D45', 'L'), 9::numeric, '45 días (🟡, límite superior) se consume');
select is(pg_temp.disp('D15', 'L'), 9::numeric, '15 días (🟡, límite inferior) se consume');
select is(pg_temp.disp('D14', 'L'), 10::numeric, '14 días (🔴) sin autorizar no se consume');
select is(pg_temp.disp('D1', 'L'), 10::numeric, '1 día (🔴) sin autorizar no se consume');
select is(pg_temp.disp('D0', 'L'), 10::numeric, 'vence hoy (⛔) nunca se consume, aunque esté autorizado');

-- FEFO con varios lotes: pide 8; M90 (4) y M20 (3) → 7 y falta 1; M10 🔴 y M0 vencido se saltan.
select is(pg_temp.disp('MULTI', 'M20'), 0::numeric, 'FEFO: se agota primero el lote que vence antes (20 d)');
select is(pg_temp.disp('MULTI', 'M90'), 0::numeric, 'FEFO: sigue con el de 90 d');
select is(pg_temp.disp('MULTI', 'M10'), 5::numeric, 'FEFO: el lote 🔴 sin autorizar no se toca');
select is(pg_temp.disp('MULTI', 'M0'), 9::numeric, 'FEFO: el lote vencido no se toca');
select results_eq(
  format($$ select trim_scale(cantidad_requerida), trim_scale(cantidad), causa from public.faltante_consumo
            where estudio_id = %s and insumo_id = (select id from public.insumo where codigo = 'TEST-FIJO-MULTI') $$,
    (select id from t_ids where n = 'E')),
  $$ values (8::numeric, 1::numeric, 'LOTE_ROJO_SIN_AUTORIZAR'::text) $$,
  'faltante de 1 con causa lote rojo sin autorizar');

-- Lote rojo no autorizado como único lote: faltante completo.
select is(pg_temp.disp('SINAUT', 'R'), 10::numeric, 'único lote 🔴 sin autorizar: no se consume');
select results_eq(
  format($$ select trim_scale(cantidad), causa from public.faltante_consumo
            where estudio_id = %s and insumo_id = (select id from public.insumo where codigo = 'TEST-FIJO-SINAUT') $$,
    (select id from t_ids where n = 'E')),
  $$ values (2::numeric, 'LOTE_ROJO_SIN_AUTORIZAR'::text) $$,
  'faltante completo por lote rojo sin autorizar');

-- Lote rojo autorizado: entra al FEFO y se usa antes que el verde.
select is(pg_temp.disp('AUT', 'AR'), 7::numeric, 'lote 🔴 autorizado se consume primero');
select is(pg_temp.disp('AUT', 'AV'), 10::numeric, 'el lote verde no se toca mientras alcance el rojo autorizado');

-- Stock insuficiente sin lotes rojos: SIN_STOCK.
select results_eq(
  format($$ select trim_scale(cantidad_requerida), trim_scale(cantidad), causa from public.faltante_consumo
            where estudio_id = %s and insumo_id = (select id from public.insumo where codigo = 'TEST-FIJO-SINSTOCK') $$,
    (select id from t_ids where n = 'E')),
  $$ values (4::numeric, 3::numeric, 'SIN_STOCK'::text) $$,
  'pedía 4, había 1: faltan 3 por SIN_STOCK');

select is(
  (select jsonb_array_length(r -> 'faltantes') from t_res), 6,
  'el resultado devuelve los 6 faltantes (D14, D1, D0, MULTI, SINAUT, SINSTOCK)');
select is(
  (select count(*)::int from public.movimiento_inventario
   where estudio_id = (select id from t_ids where n = 'E') and tipo = 'CONSUMO'
     and cantidad > 0), 0,
  'los consumos se registran como cantidades negativas');

-- ---------------------------------------------------------------------------
-- Reversión vs merma al anular (consumo hecho con hoy fijo)
-- ---------------------------------------------------------------------------
select pg_temp.como(1);
set local role authenticated;
select public.anular_orden(
  (select id from t_ids where n = 'O'), 'Orden duplicada de prueba',
  jsonb_build_array(jsonb_build_object('estudio_id', (select id from t_ids where n = 'E'),
                                       'insumo_id', (select id from public.insumo where codigo = 'TEST-FIJO-D46'))));
reset role;
select is(pg_temp.disp('D46', 'L'), 9::numeric, 'merma: lo marcado como usado no vuelve al stock');
select is(pg_temp.disp('D45', 'L'), 10::numeric, 'reversión: lo no usado vuelve a su lote (45 d)');
select is(pg_temp.disp('D15', 'L'), 10::numeric, 'reversión: lo no usado vuelve a su lote (15 d)');
select is(pg_temp.disp('MULTI', 'M90'), 4::numeric, 'reversión: el lote M90 recupera lo consumido');
select is(pg_temp.disp('MULTI', 'M20'), 3::numeric, 'reversión: el lote M20 recupera lo consumido');
select is(pg_temp.disp('AUT', 'AR'), 10::numeric, 'reversión: el lote 🔴 autorizado recupera lo consumido');

select * from finish();
rollback;
