-- pgTAP — TITA-203: cambiar_estado no envía a validar un estudio de imagen
-- (ECO, RX, DEN) sin al menos un archivo registrado (ARCHIVOS_FALTANTES).
-- LAB sigue con la regla de resultados.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(15);

-- ---------------------------------------------------------------------------
-- Datos de prueba (ficticios)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-a500-000000000001', 'admin.faltan@ejemplo.test'),
  ('00000000-0000-4000-a500-000000000002', 'recepcion.faltan@ejemplo.test'),
  ('00000000-0000-4000-a500-000000000003', 'lab.faltan@ejemplo.test'),
  ('00000000-0000-4000-a500-000000000004', 'eco.faltan@ejemplo.test'),
  ('00000000-0000-4000-a500-000000000005', 'rx.faltan@ejemplo.test'),
  ('00000000-0000-4000-a500-000000000006', 'den.faltan@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area, registro_profesional, activo) values
  ('00000000-0000-4000-a500-000000000001', 'Admin Faltantes Prueba', 'admin', null, null, true),
  ('00000000-0000-4000-a500-000000000002', 'Recepción Faltantes Prueba', 'recepcion', null, null, true),
  ('00000000-0000-4000-a500-000000000003', 'Lab Faltantes Prueba', 'tecnico', 'LAB', 'PRUEBA-FALT-LAB', true),
  ('00000000-0000-4000-a500-000000000004', 'Eco Faltantes Prueba', 'tecnico', 'ECO', 'PRUEBA-FALT-ECO', true),
  ('00000000-0000-4000-a500-000000000005', 'Rx Faltantes Prueba', 'tecnico', 'RX', 'PRUEBA-FALT-RX', true),
  ('00000000-0000-4000-a500-000000000006', 'Dental Faltantes Prueba', 'tecnico', 'DEN', 'PRUEBA-FALT-DEN', true);
insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono) values
  ('PASAPORTE', 'FALTTEST01', 'Eva', 'Faltantes Ficticia', 'F', (app.hoy() - interval '35 years')::date, '0990000601');
insert into public.servicio (codigo, nombre, area, precio, tiempo_entrega, horas_estimadas) values
  ('TEST-FALT-LAB', 'Glucosa de prueba TITA-203', 'LAB', 5.00, 'RUTINA', 2),
  ('TEST-FALT-ECO', 'Ecografía de prueba TITA-203', 'ECO', 20.00, 'RUTINA', 2),
  ('TEST-FALT-RX', 'Radiografía de prueba TITA-203', 'RX', 15.00, 'RUTINA', 2),
  ('TEST-FALT-DEN', 'Radiografía dental de prueba TITA-203', 'DEN', 10.00, 'RUTINA', 2);
insert into public.parametro_lab (servicio_id, codigo, nombre, unidad, tipo, decimales, posicion, obligatorio)
select id, 'GLU', 'Glucosa', 'mg/dL', 'NUMERICO', 0, 1, true from public.servicio where codigo = 'TEST-FALT-LAB';

create temp table t_falt (n text primary key, id bigint) on commit drop;
grant select, insert on t_falt to authenticated;
create function pg_temp.est(p_n text) returns bigint language sql as $$ select id from t_falt where n = p_n $$;
create function pg_temp.como(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims',
    format('{"sub":"00000000-0000-4000-a500-00000000000%s","role":"authenticated"}', p_n), true) $$;
-- Código (hint) con el que falla cambiar_estado; NULL si no falla.
create function pg_temp.hint_de(p_n text, p_estado text) returns text language plpgsql as $$
declare v_hint text;
begin
  perform public.cambiar_estado(pg_temp.est(p_n), p_estado);
  raise exception using errcode = 'P0001', hint = 'SIN_ERROR', message = 'deshacer';
exception when others then
  get stacked diagnostics v_hint = pg_exception_hint;
  return nullif(v_hint, 'SIN_ERROR');
end $$;
-- Archivo subido por la API de Storage (fila final con metadatos) y registrado.
create function pg_temp.subir(p_n text, p_uuid text) returns void language plpgsql as $$
begin
  reset role;
  insert into storage.objects (bucket_id, name, owner_id, metadata) values
    ('estudios', pg_temp.est(p_n) || '/' || p_uuid || '.pdf', current_setting('request.jwt.claims')::jsonb ->> 'sub',
     '{"mimetype":"application/pdf","size":2048}');
  set local role authenticated;
  perform public.registrar_archivo_estudio(pg_temp.est(p_n), pg_temp.est(p_n) || '/' || p_uuid || '.pdf', 'informe.pdf');
end $$;

-- Una orden con un estudio de cada área, pagada.
set local role authenticated;
select pg_temp.como(2);
insert into t_falt select 'orden', (public.crear_orden(
  (select id from public.paciente where identificacion = 'FALTTEST01'),
  array(select id from public.servicio where codigo like 'TEST-FALT-%')) ->> 'orden_id')::bigint;
insert into t_falt select e.area, e.id from public.estudio e where e.orden_id = pg_temp.est('orden');
do $$ begin
  perform public.abrir_caja(0);
  perform public.registrar_pagos(pg_temp.est('orden'), '[{"metodo":"EFECTIVO","monto":"50.00"}]');
end $$;

-- Cada técnico inicia su estudio.
do $$ begin
  perform pg_temp.como(3); perform public.cambiar_estado(pg_temp.est('LAB'), 'EN_PROCESO');
  perform pg_temp.como(4); perform public.cambiar_estado(pg_temp.est('ECO'), 'EN_PROCESO');
  perform pg_temp.como(5); perform public.cambiar_estado(pg_temp.est('RX'), 'EN_PROCESO');
  perform pg_temp.como(6); perform public.cambiar_estado(pg_temp.est('DEN'), 'EN_PROCESO');
end $$;

-- ---------------------------------------------------------------------------
-- Estudios de imagen sin archivos: rechazados con ARCHIVOS_FALTANTES
-- ---------------------------------------------------------------------------
select pg_temp.como(4);
select throws_ok($$ select public.cambiar_estado(pg_temp.est('ECO'), 'POR_VALIDAR') $$,
  'P0001', 'Faltan archivos. Cargue un archivo, o redacte el informe con su conclusión, antes de enviar a validar.',
  'CA1: ECO sin archivos no pasa a POR_VALIDAR');
select is(pg_temp.hint_de('ECO', 'POR_VALIDAR'), 'ARCHIVOS_FALTANTES', 'CA1: con el código ARCHIVOS_FALTANTES');
select pg_temp.como(5);
select is(pg_temp.hint_de('RX', 'POR_VALIDAR'), 'ARCHIVOS_FALTANTES', 'RX sin archivos: ARCHIVOS_FALTANTES');
select pg_temp.como(6);
select is(pg_temp.hint_de('DEN', 'POR_VALIDAR'), 'ARCHIVOS_FALTANTES', 'DEN sin archivos: ARCHIVOS_FALTANTES');
select pg_temp.como(1);
select is(pg_temp.hint_de('ECO', 'POR_VALIDAR'), 'ARCHIVOS_FALTANTES', 'tampoco el admin envía sin archivos');
reset role;
select is((select estado from public.estudio where id = pg_temp.est('ECO')), 'EN_PROCESO', 'el estudio sigue EN_PROCESO');
select is((select count(*)::int from public.estudio
  where orden_id = pg_temp.est('orden') and estado = 'POR_VALIDAR'), 0, 'ningún estudio pasó a POR_VALIDAR');
set local role authenticated;

-- Un archivo de otro estudio no cuenta.
select pg_temp.como(4);
select pg_temp.subir('ECO', 'a5a5a5a5-0001-4000-8000-000000000001');
select pg_temp.como(5);
select is(pg_temp.hint_de('RX', 'POR_VALIDAR'), 'ARCHIVOS_FALTANTES', 'el archivo del estudio de ECO no sirve para el de RX');

-- ---------------------------------------------------------------------------
-- Con al menos un archivo: aceptado
-- ---------------------------------------------------------------------------
select pg_temp.como(4);
select is(public.cambiar_estado(pg_temp.est('ECO'), 'POR_VALIDAR') ->> 'estado', 'POR_VALIDAR',
  'CA2: ECO con un archivo pasa a POR_VALIDAR');
select is(public.cambiar_estado(pg_temp.est('ECO'), 'EN_PROCESO') ->> 'estado', 'EN_PROCESO', 'se devuelve para corregir');
select is(public.cambiar_estado(pg_temp.est('ECO'), 'POR_VALIDAR') ->> 'estado', 'POR_VALIDAR',
  'se reenvía con el mismo archivo');
select pg_temp.como(6);
select pg_temp.subir('DEN', 'a5a5a5a5-0002-4000-8000-000000000002');
select is(public.cambiar_estado(pg_temp.est('DEN'), 'POR_VALIDAR') ->> 'estado', 'POR_VALIDAR',
  'DEN con un archivo pasa a POR_VALIDAR');

-- ---------------------------------------------------------------------------
-- LAB: la regla de resultados no cambia y no pide archivos
-- ---------------------------------------------------------------------------
select pg_temp.como(3);
select is(pg_temp.hint_de('LAB', 'POR_VALIDAR'), 'RESULTADOS_INCOMPLETOS', 'CA3: LAB sin resultados sigue con RESULTADOS_INCOMPLETOS');
select lives_ok($$ select public.guardar_resultados(pg_temp.est('LAB'), '[{"codigo":"GLU","valor":"90"}]') $$, 'se ingresa la glucosa');
select is(public.cambiar_estado(pg_temp.est('LAB'), 'POR_VALIDAR') ->> 'estado', 'POR_VALIDAR',
  'CA3: LAB con resultados y sin archivos pasa a POR_VALIDAR');

select * from finish();
rollback;
