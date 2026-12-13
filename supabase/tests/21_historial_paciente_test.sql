-- pgTAP — M3-06: historial_paciente (historial clínico unificado, RF-05, RF-39).
-- Orden cronológico, filtros, alcance por rol y área, registro en
-- acceso_expediente en cada llamada, órdenes anuladas y errores.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(34);

-- ---------------------------------------------------------------------------
-- Datos de prueba (ficticios)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-a600-000000000001', 'admin.hist@ejemplo.test'),
  ('00000000-0000-4000-a600-000000000002', 'recepcion.hist@ejemplo.test'),
  ('00000000-0000-4000-a600-000000000003', 'lab.hist@ejemplo.test'),
  ('00000000-0000-4000-a600-000000000004', 'eco.hist@ejemplo.test'),
  ('00000000-0000-4000-a600-000000000005', 'sinrol.hist@ejemplo.test'),
  ('00000000-0000-4000-a600-000000000006', 'inactivo.hist@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area, registro_profesional, activo) values
  ('00000000-0000-4000-a600-000000000001', 'Admin Historial Prueba', 'admin', null, null, true),
  ('00000000-0000-4000-a600-000000000002', 'Recepción Historial Prueba', 'recepcion', null, null, true),
  ('00000000-0000-4000-a600-000000000003', 'Lab Historial Prueba', 'tecnico', 'LAB', 'PRUEBA-HIST-LAB', true),
  ('00000000-0000-4000-a600-000000000004', 'Eco Historial Prueba', 'tecnico', 'ECO', 'PRUEBA-HIST-ECO', true),
  ('00000000-0000-4000-a600-000000000006', 'Inactivo Historial Prueba', 'tecnico', 'ECO', null, false);
insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono) values
  ('PASAPORTE', 'HISTTEST01', 'Ana', 'Historial Ficticia', 'F', (app.hoy() - interval '40 years')::date, '0990000701');
insert into public.servicio (codigo, nombre, area, precio, tiempo_entrega, horas_estimadas) values
  ('TEST-HIST-LAB', 'Glucosa de prueba M3-06', 'LAB', 5.00, 'RUTINA', 2),
  ('TEST-HIST-ECO', 'Ecografía de prueba M3-06', 'ECO', 20.00, 'RUTINA', 2),
  ('TEST-HIST-RX', 'Radiografía de prueba M3-06', 'RX', 15.00, 'RUTINA', 2);

create temp table t_hist (n text primary key, id bigint) on commit drop;
grant select, insert on t_hist to authenticated;
create function pg_temp.id(p_n text) returns bigint language sql as $$ select id from t_hist where n = p_n $$;
grant execute on function pg_temp.id(text) to authenticated;
create function pg_temp.como(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims',
    format('{"sub":"00000000-0000-4000-a600-00000000000%s","role":"authenticated"}', p_n), true) $$;
grant execute on function pg_temp.como(int) to authenticated;
-- El técnico no lee la tabla paciente: el id se guarda aparte.
insert into t_hist select 'paciente', id from public.paciente where identificacion = 'HISTTEST01';
create function pg_temp.paciente() returns bigint language sql as $$ select id from t_hist where n = 'paciente' $$;
grant execute on function pg_temp.paciente() to authenticated;
-- Códigos de orden devueltos, en el orden en que salen.
create function pg_temp.codigos(p jsonb) returns text[] language sql as $$
  select coalesce(array_agg(x ->> 'codigo' order by ord), '{}') from jsonb_array_elements(p) with ordinality t(x, ord) $$;
grant execute on function pg_temp.codigos(jsonb) to authenticated;
-- Hint con el que falla la RPC; NULL si no falla.
create function pg_temp.hint_de(p_paciente bigint, p_area text, p_desde date, p_hasta date) returns text language plpgsql as $$
declare v_hint text;
begin
  perform public.historial_paciente(p_paciente, p_area, p_desde, p_hasta);
  raise exception using errcode = 'P0001', hint = 'SIN_ERROR', message = 'deshacer';
exception when others then
  get stacked diagnostics v_hint = pg_exception_hint;
  return nullif(v_hint, 'SIN_ERROR');
end $$;
grant execute on function pg_temp.hint_de(bigint, text, date, date) to authenticated;

-- Tres órdenes en áreas distintas (LAB, ECO, RX), creadas por Recepción.
set local role authenticated;
select pg_temp.como(2);
insert into t_hist select 'o_lab', (public.crear_orden(pg_temp.paciente(),
  array[(select id from public.servicio where codigo = 'TEST-HIST-LAB')]) ->> 'orden_id')::bigint;
insert into t_hist select 'o_eco', (public.crear_orden(pg_temp.paciente(),
  array[(select id from public.servicio where codigo = 'TEST-HIST-ECO')]) ->> 'orden_id')::bigint;
insert into t_hist select 'o_rx', (public.crear_orden(pg_temp.paciente(),
  array[(select id from public.servicio where codigo = 'TEST-HIST-RX')]) ->> 'orden_id')::bigint;
reset role;
insert into t_hist select 'e_lab', id from public.estudio where orden_id = pg_temp.id('o_lab');
insert into t_hist select 'e_eco', id from public.estudio where orden_id = pg_temp.id('o_eco');
insert into t_hist select 'e_rx', id from public.estudio where orden_id = pg_temp.id('o_rx');

-- Fechas distintas: LAB hace 3 días, ECO hace 2 días, RX hoy.
update public.orden set created_at = created_at - interval '3 days', fecha = fecha - 3 where id = pg_temp.id('o_lab');
update public.orden set created_at = created_at - interval '2 days', fecha = fecha - 2 where id = pg_temp.id('o_eco');

-- LAB y ECO completados (desde M3-01 la BD exige pasar por cada estado y la firma).
update public.estudio set estado = 'EN_PROCESO' where id in (pg_temp.id('e_lab'), pg_temp.id('e_eco'));
update public.estudio set estado = 'POR_VALIDAR' where id in (pg_temp.id('e_lab'), pg_temp.id('e_eco'));
update public.estudio
set estado = 'COMPLETADO', validado_at = now(), validado_por = '00000000-0000-4000-a600-000000000003',
    validado_nombre = 'Lab Historial Prueba', validado_registro = 'PRUEBA-HIST-LAB'
where id = pg_temp.id('e_lab');
update public.estudio
set estado = 'COMPLETADO', validado_at = now(), validado_por = '00000000-0000-4000-a600-000000000004',
    validado_nombre = 'Eco Historial Prueba', validado_registro = 'PRUEBA-HIST-ECO'
where id = pg_temp.id('e_eco');

-- Un archivo registrado en el estudio de ECO.
insert into storage.objects (bucket_id, name, owner_id, metadata) values
  ('estudios', pg_temp.id('e_eco') || '/a6a6a6a6-0001-4000-8000-000000000001.pdf',
   '00000000-0000-4000-a600-000000000004', '{"mimetype":"application/pdf","size":2048}');
set local role authenticated;
select pg_temp.como(4);
select public.registrar_archivo_estudio(pg_temp.id('e_eco'),
  pg_temp.id('e_eco') || '/a6a6a6a6-0001-4000-8000-000000000001.pdf', 'informe eco.pdf');
reset role;

create temp table t_cod (n text primary key, cod text);
insert into t_cod select 'lab', codigo from public.orden where id = pg_temp.id('o_lab');
insert into t_cod select 'eco', codigo from public.orden where id = pg_temp.id('o_eco');
insert into t_cod select 'rx', codigo from public.orden where id = pg_temp.id('o_rx');
grant select on t_cod to authenticated;
create function pg_temp.cod(p text) returns text language sql as $$ select cod from t_cod where n = p $$;
grant execute on function pg_temp.cod(text) to authenticated;
create temp table t_res (n text primary key, r jsonb);
grant select, insert, update on t_res to authenticated;

-- ---------------------------------------------------------------------------
-- Admin: ve todo, de la orden más reciente a la más antigua
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.como(1);
insert into t_res select 'admin', public.historial_paciente(pg_temp.paciente());
select is(pg_temp.codigos((select r from t_res where n = 'admin')),
  array[pg_temp.cod('rx'), pg_temp.cod('eco'), pg_temp.cod('lab')],
  'CA1: las 3 órdenes de áreas distintas salen de la más reciente a la más antigua');
select is(jsonb_array_length((select r from t_res where n = 'admin') -> 2 -> 'estudios'), 1,
  'cada orden trae su estudio');
select is((select r from t_res where n = 'admin') #>> '{2,estudios,0,tiene_resultados}', 'true',
  'el admin ve el enlace a resultados del informe de laboratorio completado');
select is((select r from t_res where n = 'admin') #>> '{1,estudios,0,tiene_resultados}', 'false',
  'un estudio que no es de laboratorio no tiene resultados de laboratorio');
select is((select r from t_res where n = 'admin') #>> '{2,estudios,0,validado_nombre}', 'Lab Historial Prueba',
  'el estudio trae quién lo validó');
select is(jsonb_array_length((select r from t_res where n = 'admin') #> '{1,estudios,0,archivos}'), 1,
  'el admin ve el archivo del estudio de ECO');
select is((select r from t_res where n = 'admin') #>> '{1,estudios,0,archivos,0,nombre_original}', 'informe eco.pdf',
  'el archivo trae su nombre original');
select is((select r from t_res where n = 'admin') #>> '{0,estudios,0,estado}', 'PENDIENTE',
  'el estudio de RX sigue pendiente');

-- ---------------------------------------------------------------------------
-- Registro de accesos
-- ---------------------------------------------------------------------------
reset role;
select is((select count(*)::int from public.acceso_expediente
  where recurso = 'historial' and paciente_id = pg_temp.paciente()
    and usuario_id = '00000000-0000-4000-a600-000000000001'), 1,
  'CA2: abrir el historial deja una fila en acceso_expediente con el usuario y el paciente');
set local role authenticated;
select pg_temp.como(1);
select public.historial_paciente(pg_temp.paciente());
reset role;
select is((select count(*)::int from public.acceso_expediente
  where recurso = 'historial' and usuario_id = '00000000-0000-4000-a600-000000000001'), 2,
  'cada apertura suma una fila');

-- ---------------------------------------------------------------------------
-- Recepción
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.como(2);
insert into t_res select 'recepcion', public.historial_paciente(pg_temp.paciente());
select is(pg_temp.codigos((select r from t_res where n = 'recepcion')),
  array[pg_temp.cod('rx'), pg_temp.cod('eco'), pg_temp.cod('lab')],
  'Recepción ve las órdenes de todas las áreas');
select is((select r from t_res where n = 'recepcion') #>> '{2,estudios,0,tiene_resultados}', 'true',
  'M3-08: tiene_resultados llega true a Recepción para un informe de laboratorio COMPLETADO y firmado');
select is(jsonb_array_length((select r from t_res where n = 'recepcion') #> '{1,estudios,0,archivos}'), 1,
  'Recepción ve los archivos de un estudio COMPLETADO');
select is(jsonb_array_length((select r from t_res where n = 'recepcion') #> '{0,estudios,0,archivos}'), 0,
  'Recepción recibe archivos vacíos en un estudio que no está COMPLETADO');
reset role;
select is((select count(*)::int from public.acceso_expediente
  where recurso = 'historial' and usuario_id = '00000000-0000-4000-a600-000000000002'), 1,
  'la apertura de Recepción también queda registrada');

-- ---------------------------------------------------------------------------
-- Técnicos: solo su área
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.como(4);
insert into t_res select 'eco', public.historial_paciente(pg_temp.paciente());
select is(pg_temp.codigos((select r from t_res where n = 'eco')), array[pg_temp.cod('eco')],
  'el técnico de ECO solo ve la orden con estudios de su área');
select is((select count(*)::int from jsonb_array_elements((select r from t_res where n = 'eco') -> 0 -> 'estudios') x
  where x ->> 'area' <> 'ECO'), 0, 'el técnico de ECO no ve estudios de otras áreas');
select is(jsonb_array_length((select r from t_res where n = 'eco') #> '{0,estudios,0,archivos}'), 1,
  'el técnico de ECO ve los archivos de su estudio');
select pg_temp.como(3);
insert into t_res select 'lab', public.historial_paciente(pg_temp.paciente());
select is(pg_temp.codigos((select r from t_res where n = 'lab')), array[pg_temp.cod('lab')],
  'el técnico de LAB solo ve la orden de laboratorio');
select is((select r from t_res where n = 'lab') #>> '{0,estudios,0,tiene_resultados}', 'true',
  'el técnico de LAB ve el enlace a los resultados');
select is(pg_temp.codigos(public.historial_paciente(pg_temp.paciente(), 'RX')), '{}'::text[],
  'el técnico de LAB no obtiene estudios de RX aunque filtre por esa área');

-- ---------------------------------------------------------------------------
-- Filtros
-- ---------------------------------------------------------------------------
select pg_temp.como(1);
select is(pg_temp.codigos(public.historial_paciente(pg_temp.paciente(), 'ECO')), array[pg_temp.cod('eco')],
  'filtro por área');
select is(pg_temp.codigos(public.historial_paciente(pg_temp.paciente(), null, (app.hoy() - 1))), array[pg_temp.cod('rx')],
  'filtro desde (incluye solo la orden de hoy)');
select is(pg_temp.codigos(public.historial_paciente(pg_temp.paciente(), null, null, (app.hoy() - 2))),
  array[pg_temp.cod('eco'), pg_temp.cod('lab')], 'filtro hasta (incluye el día indicado)');
select is(pg_temp.codigos(public.historial_paciente(pg_temp.paciente(), null, (app.hoy() - 3), (app.hoy() - 3))),
  array[pg_temp.cod('lab')], 'filtro de un solo día');

-- ---------------------------------------------------------------------------
-- Órdenes anuladas: siguen en el historial (RNF-07)
-- ---------------------------------------------------------------------------
select public.anular_orden(pg_temp.id('o_rx'), 'Orden de prueba anulada');
select is((select x ->> 'estado_pago' from jsonb_array_elements(public.historial_paciente(pg_temp.paciente())) x
  where x ->> 'codigo' = pg_temp.cod('rx')), 'ANULADO', 'la orden anulada sigue en el historial como ANULADO');
select isnt((select x ->> 'anulada_at' from jsonb_array_elements(public.historial_paciente(pg_temp.paciente())) x
  where x ->> 'codigo' = pg_temp.cod('rx')), null, 'trae la fecha de anulación');

-- ---------------------------------------------------------------------------
-- Errores (no dejan registro de acceso)
-- ---------------------------------------------------------------------------
reset role;
create temp table t_antes as select count(*)::int n from public.acceso_expediente where recurso = 'historial';
set local role authenticated;
select pg_temp.como(1);
select is(pg_temp.hint_de(999999999, null, null, null), 'NO_ENCONTRADO', 'paciente inexistente: NO_ENCONTRADO');
select is(pg_temp.hint_de(pg_temp.paciente(), 'XX', null, null), 'DATO_INVALIDO', 'área inexistente: DATO_INVALIDO');
select is(pg_temp.hint_de(pg_temp.paciente(), null, app.hoy(), (app.hoy() - 1)), 'DATO_INVALIDO',
  'rango de fechas invertido: DATO_INVALIDO');
select pg_temp.como(5);
select is(pg_temp.hint_de(pg_temp.paciente(), null, null, null), 'PERMISO_DENEGADO', 'usuario sin perfil: PERMISO_DENEGADO');
select pg_temp.como(6);
select is(pg_temp.hint_de(pg_temp.paciente(), null, null, null), 'PERMISO_DENEGADO', 'usuario inactivo: PERMISO_DENEGADO');
set local role anon;
select throws_ok($$ select public.historial_paciente(1) $$, '42501', null, 'anon no ejecuta la RPC');
reset role;
select is((select count(*)::int from public.acceso_expediente where recurso = 'historial'), (select n from t_antes),
  'las llamadas rechazadas no dejan registro de acceso');

select * from finish();
rollback;
