-- pgTAP — TITA-249: importar desde Excel (servicios, insumos y stock inicial).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(28);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a900-000000000001', 'admin.imp@ejemplo.test'),
  ('00000000-0000-4000-a900-000000000002', 'dueno.imp@ejemplo.test'),
  ('00000000-0000-4000-a900-000000000003', 'recepcion.imp@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area, registro_profesional, activo) values
  ('00000000-0000-4000-a900-000000000001', 'Admin Importar Prueba', 'admin', null, null, true),
  ('00000000-0000-4000-a900-000000000002', 'Dueño Importar Prueba', 'dueno', null, null, true),
  ('00000000-0000-4000-a900-000000000003', 'Recepción Importar Prueba', 'recepcion', null, null, true);

create function pg_temp.como(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims',
    format('{"sub":"00000000-0000-4000-a900-00000000000%s","role":"authenticated"}', p_n), true) $$;
create function pg_temp.hint_de(p_sql text) returns text language plpgsql as $$
declare v_hint text;
begin
  execute p_sql;
  raise exception using errcode = 'P0001', hint = 'SIN_ERROR', message = 'deshacer';
exception when others then
  get stacked diagnostics v_hint = pg_exception_hint;
  return nullif(v_hint, 'SIN_ERROR');
end $$;

set local role authenticated;

-- Permisos
select pg_temp.como(3);
select is(
  pg_temp.hint_de($$ select public.importar_excel('SERVICIOS', '[{"area":"LAB","nombre":"X","precio":"1"}]'::jsonb, false) $$),
  'PERMISO_DENEGADO', 'Recepción no puede importar');

select pg_temp.como(1);
select is(
  pg_temp.hint_de($$ select public.importar_excel('OTRO', '[{}]'::jsonb, false) $$),
  'DATO_INVALIDO', 'tipo desconocido se rechaza');
select is(
  pg_temp.hint_de($$ select public.importar_excel('SERVICIOS', '[]'::jsonb, false) $$),
  'DATO_INVALIDO', 'archivo sin filas se rechaza');

-- Servicios: vista previa, errores, aplicar, re-importar
select is(
  (select public.importar_excel('SERVICIOS', $j$[
    {"fila":2,"area":"LAB","nombre":"Prueba Importada Uno","precio":"12,50","tiempo_entrega":"Rutina","horas_estimadas":"4","activo":"Sí"},
    {"fila":3,"area":"Ecografía","nombre":"Prueba Importada Dos","precio":"30"}
  ]$j$::jsonb, false)) #>> '{resumen,nuevas}',
  '2', 'vista previa: 2 filas nuevas (área por código o nombre, coma decimal)');
select is((select count(*)::int from public.servicio where nombre like 'Prueba Importada%'), 0,
  'la vista previa no guarda nada');
select is((select count(*)::int from public.importacion), 0, 'la vista previa no registra importación');

select is(
  pg_temp.hint_de($$ select public.importar_excel('SERVICIOS', '[
    {"fila":2,"area":"LAB","nombre":"Prueba Importada Uno","precio":"12.50"},
    {"fila":3,"area":"ZZZ","nombre":"Prueba Mala","precio":"abc"}
  ]'::jsonb, true) $$),
  'IMPORTACION_CON_ERRORES', 'con una fila errónea, aplicar se rechaza');
select is((select count(*)::int from public.servicio where nombre like 'Prueba Importada%'), 0,
  'una fila errónea: no se aplica ninguna fila');
select is(
  (select f ->> 'fila' from jsonb_array_elements(
    (select public.importar_excel('SERVICIOS', '[
      {"fila":2,"area":"LAB","nombre":"Prueba Importada Uno","precio":"12.50"},
      {"fila":7,"area":"ZZZ","nombre":"Prueba Mala","precio":"abc"}]'::jsonb, false)) -> 'filas') f
   where f ->> 'estado' = 'ERROR'),
  '7', 'la vista previa señala la fila con error');

select pg_temp.como(2);  -- el dueño también puede
select is(
  (select public.importar_excel('SERVICIOS', $j$[
    {"fila":2,"area":"LAB","nombre":"Prueba Importada Uno","precio":"12.50","horas_estimadas":"4"},
    {"fila":3,"area":"ECO","nombre":"Prueba Importada Dos","precio":"30"}
  ]$j$::jsonb, true, 'servicios.xlsx')) #>> '{resumen,nuevas}',
  '2', 'el dueño aplica: 2 nuevas');
select is((select count(*)::int from public.servicio where nombre like 'Prueba Importada%'), 2, 'se crearon los servicios');
select is((select precio from public.servicio where nombre = 'Prueba Importada Uno'), 12.50, 'precio exacto');
select is((select left(codigo, 4) from public.servicio where nombre = 'Prueba Importada Dos'), 'ECO-', 'código generado por área');

select is(
  (select public.importar_excel('SERVICIOS', $j$[
    {"fila":2,"area":"LAB","nombre":"prueba importada uno","precio":"12.50","horas_estimadas":"4"},
    {"fila":3,"area":"ECO","nombre":"Prueba Importada Dos","precio":"30"}
  ]$j$::jsonb, true)) #>> '{resumen,sin_cambios}',
  '2', 're-importar: todo SIN_CAMBIOS (sin distinguir mayúsculas)');
select is((select count(*)::int from public.servicio where lower(nombre) like 'prueba importada%'), 2,
  're-importar no duplica servicios');
select is(
  (select public.importar_excel('SERVICIOS', $j$[
    {"fila":2,"area":"LAB","nombre":"Prueba Importada Uno","precio":"15"}]$j$::jsonb, true)) #>> '{resumen,actualizadas}',
  '1', 'cambiar el precio la marca ACTUALIZADA');
select is((select precio from public.servicio where nombre = 'Prueba Importada Uno'), 15.00, 'el precio se actualizó');
select is((select count(*)::int from public.importacion where tipo = 'SERVICIOS'), 3, 'cada importación aplicada queda registrada');

-- Insumos
select pg_temp.como(1);
select is(
  (select public.importar_excel('INSUMOS', $j$[
    {"fila":2,"nombre":"Reactivo Importado","categoria":"Reactivo","unidad":"prueba","area":"LAB","stock_minimo":"10","caduca":"SI"},
    {"fila":3,"nombre":"Guantes Importados","categoria":"Aseo general","unidad":"caja","stock_minimo":"2","caduca":"NO"}
  ]$j$::jsonb, true)) #>> '{resumen,nuevas}',
  '2', 'insumos nuevos (categoría con espacios)');
select is(
  (select public.importar_excel('INSUMOS', $j$[
    {"fila":2,"nombre":"Reactivo Importado","categoria":"REACTIVO","unidad":"prueba","area":"LAB","stock_minimo":"10","caduca":"SI"}
  ]$j$::jsonb, true)) #>> '{resumen,sin_cambios}',
  '1', 're-importar un insumo: SIN_CAMBIOS');
select is((select count(*)::int from public.insumo where nombre in ('Reactivo Importado', 'Guantes Importados')), 2,
  're-importar no duplica insumos');

-- Stock inicial
select is(
  (select public.importar_excel('STOCK_INICIAL', $j$[
    {"fila":2,"insumo":"Reactivo Importado","lote":"L-001","caducidad":"2030-12-31","cantidad":"50","costo_unitario":"1.25"},
    {"fila":3,"insumo":"Guantes Importados","cantidad":"4"}
  ]$j$::jsonb, true)) #>> '{resumen,nuevas}',
  '2', 'stock inicial: 2 lotes nuevos');
select is(
  (select sum(cantidad_disponible) from public.lote l join public.insumo i on i.id = l.insumo_id where i.nombre = 'Reactivo Importado'),
  50.000, 'el lote queda con la cantidad importada');
select is(
  (select count(*)::int from public.movimiento_inventario m join public.insumo i on i.id = m.insumo_id
   where i.nombre in ('Reactivo Importado', 'Guantes Importados') and m.tipo = 'INVENTARIO_INICIAL'),
  2, 'entra al kardex como INVENTARIO_INICIAL');
select is(
  (select public.importar_excel('STOCK_INICIAL', $j$[
    {"fila":2,"insumo":"Reactivo Importado","lote":"L-001","caducidad":"31/12/2030","cantidad":"50","costo_unitario":"1.25"},
    {"fila":3,"insumo":"Guantes Importados","cantidad":"4"}
  ]$j$::jsonb, true)) #>> '{resumen,sin_cambios}',
  '2', 're-importar el stock inicial: SIN_CAMBIOS, sin duplicar');
select is(
  (select sum(cantidad_disponible) from public.lote l join public.insumo i on i.id = l.insumo_id where i.nombre = 'Reactivo Importado'),
  50.000, 're-importar no suma el stock otra vez');
select is(
  (select count(*)::int from public.costo_insumo c join public.insumo i on i.id = c.insumo_id where i.nombre = 'Reactivo Importado'),
  1, 'el costo unitario se registra una sola vez');

select is(
  (select string_agg(f ->> 'estado', ',' order by (f ->> 'fila')::int) from jsonb_array_elements(
    (select public.importar_excel('STOCK_INICIAL', $j$[
      {"fila":2,"insumo":"Reactivo Importado","lote":"L-VENCIDO","caducidad":"2020-01-01","cantidad":"5"},
      {"fila":3,"insumo":"Reactivo Importado","caducidad":"2030-01-01","cantidad":"5"},
      {"fila":4,"insumo":"Reactivo Importado","lote":"L-NEG","caducidad":"2030-01-01","cantidad":"-5"},
      {"fila":5,"insumo":"Reactivo Importado","lote":"L-001","caducidad":"2030-12-31","cantidad":"60"},
      {"fila":6,"insumo":"No Existe","cantidad":"1"}
    ]$j$::jsonb, false)) -> 'filas') f),
  'ERROR,ERROR,ERROR,ERROR,ERROR', 'vencido, sin lote, negativo, cantidad distinta e insumo inexistente son errores');

select * from finish();
rollback;
