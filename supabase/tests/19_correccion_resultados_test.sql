-- pgTAP — TITA-200: valores con límite de detección (<0.5, >1000), corrección
-- versionada de informes firmados y los dos hallazgos de seguridad del PR #43.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select no_plan();

-- ---------------------------------------------------------------------------
-- Datos de prueba (ficticios)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-a400-000000000001', 'admin.corr@ejemplo.test'),
  ('00000000-0000-4000-a400-000000000002', 'recepcion.corr@ejemplo.test'),
  ('00000000-0000-4000-a400-000000000003', 'lab.corr@ejemplo.test'),
  ('00000000-0000-4000-a400-000000000004', 'eco.corr@ejemplo.test'),
  ('00000000-0000-4000-a400-000000000005', 'labsinreg.corr@ejemplo.test'),
  ('00000000-0000-4000-a400-000000000006', 'lab2.corr@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area, registro_profesional, activo) values
  ('00000000-0000-4000-a400-000000000001', 'Admin Corrección Prueba', 'admin', null, null, true),
  ('00000000-0000-4000-a400-000000000002', 'Recepción Corrección Prueba', 'recepcion', null, null, true),
  ('00000000-0000-4000-a400-000000000003', 'Lab Corrección Prueba', 'tecnico', 'LAB', 'PRUEBA-CORR-1', true),
  ('00000000-0000-4000-a400-000000000004', 'Eco Corrección Prueba', 'tecnico', 'ECO', 'PRUEBA-CORR-ECO', true),
  ('00000000-0000-4000-a400-000000000005', 'Lab Sin Registro Corrección', 'tecnico', 'LAB', null, true),
  ('00000000-0000-4000-a400-000000000006', 'Lab Dos Corrección Prueba', 'tecnico', 'LAB', 'PRUEBA-CORR-2', true);
insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono) values
  ('PASAPORTE', 'CORRMUJER1', 'Ana', 'Corrección Ficticia', 'F', (app.hoy() - interval '40 years')::date, '0990000501');
insert into public.servicio (codigo, nombre, area, precio, tiempo_entrega, horas_estimadas) values
  ('TEST-CORR-LAB', 'Perfil de prueba TITA-200', 'LAB', 10.00, 'RUTINA', 4),
  ('TEST-CORR-ECO', 'Ecografía de prueba TITA-200', 'ECO', 20.00, 'RUTINA', 2);
insert into public.parametro_lab (servicio_id, codigo, nombre, unidad, tipo, decimales, posicion, obligatorio)
select s.id, v.* from public.servicio s, (values
  ('PSA', 'Antígeno prostático', 'ng/mL', 'NUMERICO', 2::smallint, 1, true),
  ('GLU', 'Glucosa', 'mg/dL', 'NUMERICO', 0::smallint, 2, true),
  ('HGB', 'Hemoglobina', 'g/dL', 'NUMERICO', 1::smallint, 3, true),
  ('OBS', 'Observación', null, 'TEXTO', 0::smallint, 4, false),
  ('URE', 'Urea', 'mg/dL', 'NUMERICO', 0::smallint, 5, false)
) v where s.codigo = 'TEST-CORR-LAB';
insert into public.rango_referencia (parametro_id, sexo, minimo, maximo)
select p.id, v.sexo, v.minimo, v.maximo
from public.parametro_lab p join public.servicio s on s.id = p.servicio_id
join (values ('PSA', null::text, 0.0, 4.0), ('GLU', null, 70, 100), ('HGB', 'F', 12.0, 16.0), ('HGB', 'M', 13.5, 17.5))
  v (codigo, sexo, minimo, maximo) on v.codigo = p.codigo
where s.codigo = 'TEST-CORR-LAB';

create temp table t_corr (n text primary key, id bigint) on commit drop;
grant select, insert on t_corr to authenticated;
create function pg_temp.est(p_n text) returns bigint language sql as $$ select id from t_corr where n = p_n $$;
create function pg_temp.como(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims',
    format('{"sub":"00000000-0000-4000-a400-00000000000%s","role":"authenticated"}', p_n), true) $$;
create function pg_temp.valor(p_res jsonb, p_codigo text) returns jsonb language sql as $$
  select x from jsonb_array_elements(p_res) x where x ->> 'codigo' = p_codigo $$;
create function pg_temp.param(p_n text, p_codigo text) returns jsonb language sql as $$
  select pg_temp.valor(public.resultados_estudio(pg_temp.est(p_n)) -> 'parametros', p_codigo) $$;
create function pg_temp.bandera(p_n text, p_codigo text, p_valor text) returns text language sql as $$
  select coalesce(x ->> 'bandera', case (x ->> 'fuera_rango')::boolean when false then 'NORMAL' end, 'NULL')
  from pg_temp.valor(public.guardar_resultados(pg_temp.est(p_n),
    jsonb_build_array(jsonb_build_object('codigo', p_codigo, 'valor', p_valor))), p_codigo) x $$;

-- Órdenes: A (LAB + ECO) y C (LAB, se anula). Pagadas e iniciadas.
select pg_temp.como(2);
insert into t_corr select 'o' || n, (public.crear_orden(
  (select id from public.paciente where identificacion = 'CORRMUJER1'),
  array(select id from public.servicio where codigo = any (servs))) ->> 'orden_id')::bigint
from (values ('A', array['TEST-CORR-LAB', 'TEST-CORR-ECO']), ('C', array['TEST-CORR-LAB'])) v (n, servs);
insert into t_corr select substr(t.n, 2) || e.area, e.id from t_corr t join public.estudio e on e.orden_id = t.id;
do $$ begin
  perform public.abrir_caja(0);
  perform public.registrar_pagos(pg_temp.est('oA'), '[{"metodo":"EFECTIVO","monto":"30.00"}]');
  perform public.registrar_pagos(pg_temp.est('oC'), '[{"metodo":"EFECTIVO","monto":"10.00"}]');
end $$;
select pg_temp.como(3);
do $$ begin
  perform public.cambiar_estado(pg_temp.est('ALAB'), 'EN_PROCESO');
  perform public.cambiar_estado(pg_temp.est('CLAB'), 'EN_PROCESO');
end $$;

-- ---------------------------------------------------------------------------
-- Valores con límite de detección
-- ---------------------------------------------------------------------------
select is(pg_temp.valor(public.guardar_resultados(pg_temp.est('ALAB'), '[{"codigo":"PSA","valor":"<0.5"}]'), 'PSA'),
  '{"codigo":"PSA","valor":"<0.5","fuera_rango":false,"bandera":null,"critico":null}'::jsonb,
  'CA1: <0.5 se guarda como <0.5 (y con mínimo 0, es normal)');
select is(pg_temp.param('ALAB', 'PSA') ->> 'valor', '<0.5', 'CA1: se lee como <0.5, no como 0.5');
select is(pg_temp.bandera('ALAB', 'PSA', ' < 0,25 '), 'NORMAL', 'admite espacio y coma decimal');
select is(pg_temp.param('ALAB', 'PSA') ->> 'valor', '<0.25', 'se normaliza a <0.25');
reset role;
select results_eq($$ select operador, valor_numerico from public.resultado_lab where estudio_id = pg_temp.est('ALAB') $$,
  $$ values ('<'::text, 0.25::numeric) $$, 'el operador queda separado del número');
set local role authenticated;
select pg_temp.como(3);

select is(pg_temp.bandera('ALAB', 'GLU', '<80'), 'NULL', 'CA2: <80 con rango 70–100 no se marca normal');
select is(pg_temp.bandera('ALAB', 'GLU', '<70'), 'BAJO', '<70 con mínimo 70 es BAJO');
select is(pg_temp.bandera('ALAB', 'GLU', '>90'), 'NULL', 'CA2: >90 con rango 70–100 no se marca normal');
select is(pg_temp.bandera('ALAB', 'GLU', '>1000'), 'ALTO', '>1000 es ALTO');
select is(pg_temp.bandera('ALAB', 'PSA', '<5'), 'NULL', 'CA2: <5 con máximo 4 no se marca normal');
select is(pg_temp.bandera('ALAB', 'HGB', '>12.0'), 'NULL', 'CA2: >12.0 con rango 12–16 no se marca normal');
select is(pg_temp.bandera('ALAB', 'HGB', '<11'), 'BAJO', '<11 con mínimo 12 es BAJO');
select throws_ok($$ select public.guardar_resultados(pg_temp.est('ALAB'), '[{"codigo":"GLU","valor":"<<5"}]') $$,
  '22023', 'Glucosa: ingrese un número entero, sin separador de miles.', 'dos operadores: rechazado');
select throws_ok($$ select public.guardar_resultados(pg_temp.est('ALAB'), '[{"codigo":"GLU","valor":"<"}]') $$,
  '22023', null, 'operador sin número: rechazado');
select throws_ok($$ select public.guardar_resultados(pg_temp.est('ALAB'), '[{"codigo":"GLU","valor":"<=5"}]') $$,
  '22023', null, 'solo se admiten < y >');
select is(pg_temp.valor(public.guardar_resultados(pg_temp.est('ALAB'), '[{"codigo":"OBS","valor":"<sin hemólisis>"}]'), 'OBS') ->> 'valor',
  '<sin hemólisis>', 'un parámetro TEXTO no interpreta < como operador');

-- ---------------------------------------------------------------------------
-- Seguridad: guardar_resultados no sirve para leer
-- ---------------------------------------------------------------------------
select is(public.guardar_resultados(pg_temp.est('ALAB'), '[{"codigo":"GLU","valor":"95"},{"codigo":"HGB","valor":"13.0"}]'),
  '[{"codigo":"GLU","valor":"95","fuera_rango":false,"bandera":null,"critico":null},{"codigo":"HGB","valor":"13.0","fuera_rango":false,"bandera":null,"critico":null}]'::jsonb,
  'devuelve solo los parámetros enviados');
reset role;
create temp table t_accesos on commit drop as
  select count(*) as n from public.acceso_expediente
  where recurso = 'resultado:' || pg_temp.est('ALAB') and usuario_id = '00000000-0000-4000-a400-000000000003';
set local role authenticated;
select pg_temp.como(3);
select is(public.guardar_resultados(pg_temp.est('ALAB'), '[{"codigo":"PSA","valor":""}]'),
  '[{"codigo":"PSA","valor":null,"fuera_rango":null,"bandera":null,"critico":null}]'::jsonb, 'borrar un valor devuelve solo ese parámetro');
reset role;
select is((select count(*) from public.acceso_expediente
    where recurso = 'resultado:' || pg_temp.est('ALAB') and usuario_id = '00000000-0000-4000-a400-000000000003'),
  (select n + 1 from t_accesos), 'guardar_resultados registra el acceso');
set local role authenticated;
select pg_temp.como(3);
select is(public.guardar_resultados(pg_temp.est('ALAB'), '[{"codigo":"URE","valor":""}]'), '[]'::jsonb,
  'enviar vacío un parámetro sin valor no devuelve los demás valores');
reset role;
select is((select count(*) from public.acceso_expediente
    where recurso = 'resultado:' || pg_temp.est('ALAB') and usuario_id = '00000000-0000-4000-a400-000000000003'),
  (select n + 2 from t_accesos), '...y aun así queda registrado');
set local role authenticated;
select pg_temp.como(3);

-- Firma de la versión 1: PSA <0.5, GLU 95, HGB 13.0.
do $$ begin
  perform public.guardar_resultados(pg_temp.est('ALAB'), '[{"codigo":"PSA","valor":"<0.5"},{"codigo":"OBS","valor":""}]');
  perform public.cambiar_estado(pg_temp.est('ALAB'), 'POR_VALIDAR');
  perform public.validar_estudio(pg_temp.est('ALAB'));
  perform public.guardar_resultados(pg_temp.est('CLAB'), '[{"codigo":"PSA","valor":"1"},{"codigo":"GLU","valor":"80"},{"codigo":"HGB","valor":"14"}]');
  perform public.cambiar_estado(pg_temp.est('CLAB'), 'POR_VALIDAR');
  perform public.validar_estudio(pg_temp.est('CLAB'));
end $$;
select pg_temp.como(4);
select public.cambiar_estado(pg_temp.est('AECO'), 'EN_PROCESO');
-- TITA-203: un estudio de imagen necesita al menos un archivo para enviarse a validar.
reset role;
insert into storage.objects (bucket_id, name, owner_id, metadata) values
  ('estudios', pg_temp.est('AECO') || '/a4a4a4a4-0001-4000-8000-000000000001.pdf',
   '00000000-0000-4000-a400-000000000004', '{"mimetype":"application/pdf","size":2048}');
set local role authenticated;
select public.registrar_archivo_estudio(pg_temp.est('AECO'),
  pg_temp.est('AECO') || '/a4a4a4a4-0001-4000-8000-000000000001.pdf', 'informe.pdf');
do $$ begin
  perform public.cambiar_estado(pg_temp.est('AECO'), 'POR_VALIDAR');
  perform public.validar_estudio(pg_temp.est('AECO'));
end $$;

-- ---------------------------------------------------------------------------
-- Seguridad: la firma no cambia, ni con postgres / service_role
-- ---------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '', true);
select throws_ok($$ update public.estudio set validado_nombre = 'Otro' where id = pg_temp.est('ALAB') $$,
  'P0001', 'La firma de un estudio no se puede modificar.', 'validado_nombre no cambia tras firmar');
select throws_ok($$ update public.estudio set validado_at = now() - interval '1 day' where id = pg_temp.est('ALAB') $$,
  'P0001', 'La firma de un estudio no se puede modificar.', 'validado_at no cambia tras firmar');
select set_config('prueba.alab', pg_temp.est('ALAB')::text, true);
set local role service_role;
select throws_ok($$ update public.estudio set validado_registro = 'X' where id = current_setting('prueba.alab')::bigint $$,
  'P0001', 'La firma de un estudio no se puede modificar.', 'tampoco con service_role');
reset role;
select throws_ok($$ update public.estudio set estado = 'ANULADO', validado_at = null, validado_por = null,
                     validado_nombre = null, validado_registro = null where id = pg_temp.est('AECO') $$,
  'P0001', 'La firma de un estudio no se puede modificar.', 'ni al anular se borra la firma');

-- ---------------------------------------------------------------------------
-- Quién corrige
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.como(1);
-- Antes de corregir, el admin renombra un parámetro del catálogo.
update public.parametro_lab set nombre = 'Hb renombrada', unidad = 'g/L' where codigo = 'HGB'
  and servicio_id = (select id from public.servicio where codigo = 'TEST-CORR-LAB');
select throws_ok($$ select public.iniciar_correccion(pg_temp.est('ALAB'), 'Error de transcripción') $$,
  '42501', 'No tiene permisos para realizar esta operación.', 'CA4: el admin no corrige');
select pg_temp.como(2);
select throws_ok($$ select public.iniciar_correccion(pg_temp.est('ALAB'), 'Error de transcripción') $$,
  '42501', 'No tiene permisos para realizar esta operación.', 'CA4: Recepción no corrige');
select pg_temp.como(4);
select throws_ok($$ select public.iniciar_correccion(pg_temp.est('ALAB'), 'Error de transcripción') $$,
  '42501', 'No tiene permisos para realizar esta operación.', 'CA4: un técnico de otra área no corrige');
select throws_ok($$ select public.iniciar_correccion(pg_temp.est('AECO'), 'Error de transcripción') $$,
  'P0001', 'Este estudio no tiene resultados de laboratorio para corregir.', 'sin resultados de laboratorio no hay corrección');
select pg_temp.como(5);
select throws_like($$ select public.iniciar_correccion(pg_temp.est('ALAB'), 'Error de transcripción') $$,
  'Su usuario no tiene registro profesional.%', 'sin registro profesional no se corrige');
select pg_temp.como(3);
select throws_ok($$ select public.iniciar_correccion(pg_temp.est('ALAB'), '   ') $$,
  '22023', 'Ingrese el motivo de la corrección (hasta 300 caracteres).', 'CA4: sin motivo se rechaza');
select throws_ok($$ select public.iniciar_correccion(pg_temp.est('ALAB'), null) $$,
  '22023', null, 'CA4: motivo NULL se rechaza');
select throws_ok($$ select public.firmar_correccion(pg_temp.est('ALAB')) $$,
  'P0001', 'Este informe no tiene una corrección en curso. Actualice la pantalla.', 'no se firma sin corrección abierta');
select throws_like($$ select public.guardar_resultados(pg_temp.est('ALAB'), '[{"codigo":"GLU","valor":"105"}]') $$,
  'Solo se pueden ingresar%', 'un informe firmado no se edita sin abrir una corrección');

-- ---------------------------------------------------------------------------
-- Corrección: versión 2
-- ---------------------------------------------------------------------------
select is(public.iniciar_correccion(pg_temp.est('ALAB'), ' Glucosa mal transcrita '),
  jsonb_build_object('estudio_id', pg_temp.est('ALAB'), 'version', 2, 'motivo', 'Glucosa mal transcrita'),
  'se abre la versión 2');
select throws_like($$ select public.iniciar_correccion(pg_temp.est('ALAB'), 'Otra') $$,
  'Este informe ya tiene una corrección en curso.%', 'una sola corrección abierta');
select is(jsonb_path_query_array(public.resultados_estudio(pg_temp.est('ALAB'), 2) -> 'parametros', '$[*] ? (@.valor != null)'),
  public.resultados_estudio(pg_temp.est('ALAB'), 1) -> 'parametros', 'el borrador empieza como copia exacta de la versión firmada');
select is(pg_temp.valor(public.resultados_estudio(pg_temp.est('ALAB'), 2) -> 'parametros', 'HGB') ->> 'unidad',
  'g/dL', 'la copia conserva la unidad firmada aunque el catálogo cambió');

select pg_temp.como(1);
select throws_ok($$ select public.guardar_resultados(pg_temp.est('ALAB'), '[{"codigo":"GLU","valor":"105"}]') $$,
  '42501', 'No tiene permisos para realizar esta operación.', 'CA4: el admin no edita la corrección');
select pg_temp.como(6);
select is(pg_temp.bandera('ALAB', 'GLU', '105'), 'ALTO', 'otro técnico del área con registro edita el borrador');

-- CA5: Recepción sigue viendo la versión firmada.
select pg_temp.como(2);
select results_eq(
  $$ select r ->> 'version', r ->> 'version_vigente', r ->> 'version_borrador', pg_temp.valor(r -> 'parametros', 'GLU') ->> 'valor'
     from public.resultados_estudio(pg_temp.est('ALAB')) r $$,
  $$ values ('1', '1', '2', '95') $$, 'CA5: con la corrección sin firmar, Recepción ve la versión 1');
select throws_ok($$ select public.resultados_estudio(pg_temp.est('ALAB'), 2) $$,
  'P0001', 'Los resultados de este estudio no están disponibles para Recepción.', 'CA5: Recepción no ve el borrador');

select pg_temp.como(3);
select results_eq(
  $$ select r ->> 'version', r ->> 'validado_registro', r ->> 'motivo_correccion'
     from public.firmar_correccion(pg_temp.est('ALAB')) f, public.resultados_estudio(pg_temp.est('ALAB')) r $$,
  $$ values ('2', 'PRUEBA-CORR-1', 'Glucosa mal transcrita') $$, 'CA3: queda la versión 2 firmada y vigente');

select pg_temp.como(2);
select results_eq(
  $$ select r ->> 'version', pg_temp.valor(r -> 'parametros', 'GLU') ->> 'valor', pg_temp.valor(r -> 'parametros', 'PSA') ->> 'valor',
            jsonb_path_query_array(r -> 'versiones', '$[*].version')::text
     from public.resultados_estudio(pg_temp.est('ALAB')) r $$,
  $$ values ('2', '105', '<0.5', '[2]') $$, 'M3-08: Recepción ve la versión 2 y su lista de versiones trae solo la vigente');
select throws_ok($$ select public.resultados_estudio(pg_temp.est('ALAB'), 1) $$,
  'P0001', 'Los resultados de este estudio no están disponibles para Recepción.', 'Recepción no reimprime una versión reemplazada');

select pg_temp.como(3);
select results_eq(
  $$ select r ->> 'version', r ->> 'validado_nombre', pg_temp.valor(r -> 'parametros', 'GLU') ->> 'valor'
     from public.resultados_estudio(pg_temp.est('ALAB'), 1) r $$,
  $$ values ('1', 'Lab Corrección Prueba', '95') $$, 'CA3: la versión original se puede consultar');
select is(jsonb_path_query_array(public.resultados_estudio(pg_temp.est('ALAB')) -> 'versiones', '$[*].version')::text, '[1, 2]',
  'M3-08: el técnico del área sigue viendo todas las versiones firmadas');
select throws_ok($$ select public.resultados_estudio(pg_temp.est('ALAB'), 9) $$,
  'P0002', 'No se encontró esa versión del informe.', 'versión inexistente');

reset role;
select set_config('request.jwt.claims', '', true);
select is((select count(*)::int from public.acceso_expediente
    where recurso = 'resultado:' || pg_temp.est('ALAB') || ':v1' and usuario_id = '00000000-0000-4000-a400-000000000003'),
  2, 'leer una versión anterior queda en acceso_expediente (copia y consulta)');
select results_eq(
  $$ select r.valor from public.resultado_lab r join public.parametro_lab p on p.id = r.parametro_id
     where r.estudio_id = pg_temp.est('ALAB') and r.correccion_id is null and r.valor is not null order by p.posicion $$,
  $$ values ('<0.5'::text), ('95'), ('13.0') $$, 'la versión 1 no se modificó');
select throws_like($$ update public.resultado_lab set valor = '1' where estudio_id = pg_temp.est('ALAB') and correccion_id is not null $$,
  'Esta corrección ya no se puede editar.', 'una corrección firmada no se edita ni con postgres');
select throws_ok($$ update public.correccion_informe set motivo = 'otro' where estudio_id = pg_temp.est('ALAB') $$,
  'P0001', 'Una corrección firmada o descartada no se puede modificar.', 'su motivo y su firma no cambian');
select throws_ok($$ delete from public.resultado_lab where estudio_id = pg_temp.est('ALAB') $$,
  '42501', null, 'los resultados no se borran');
select throws_ok($$ delete from public.correccion_informe $$, '42501', null, 'las correcciones no se borran');

-- ---------------------------------------------------------------------------
-- Si cambian el sexo o la edad del paciente, hay que volver a guardar
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.como(2);
update public.paciente set sexo = 'M' where identificacion = 'CORRMUJER1';
select pg_temp.como(3);
select is(public.iniciar_correccion(pg_temp.est('ALAB'), 'Sexo del paciente corregido') ->> 'version', '3', 'se abre la versión 3');
select throws_ok($$ select public.firmar_correccion(pg_temp.est('ALAB')) $$,
  'P0001', 'Cambió el sexo o la edad del paciente. Guarde de nuevo todos los resultados y revise los rangos antes de firmar.',
  'no se firma con rangos de otro sexo');
select is(public.guardar_resultados(pg_temp.est('ALAB'),
    '[{"codigo":"PSA","valor":"<0.5"},{"codigo":"GLU","valor":"105"},{"codigo":"HGB","valor":"13.0"}]') -> 2,
  '{"codigo":"HGB","valor":"13.0","fuera_rango":true,"bandera":"BAJO","critico":null}'::jsonb, 'guardar el mismo valor lo recalcula: 13.0 es BAJO en hombre');
select is(pg_temp.valor(public.resultados_estudio(pg_temp.est('ALAB'), 3) -> 'parametros', 'HGB') ->> 'unidad',
  'g/L', 'al volver a guardarlo toma la definición actual del catálogo');
select is(public.firmar_correccion(pg_temp.est('ALAB')) ->> 'version', '3', 'después sí se firma');

-- Obligatorios y descarte
select is(public.iniciar_correccion(pg_temp.est('ALAB'), 'Revisión') ->> 'version', '4', 'versión 4');
select is(public.guardar_resultados(pg_temp.est('ALAB'), '[{"codigo":"GLU","valor":""}]') -> 0 ->> 'valor', null,
  'se borra un obligatorio en el borrador');
select throws_like($$ select public.firmar_correccion(pg_temp.est('ALAB')) $$,
  'Faltan resultados.%', 'no se firma sin un obligatorio que el informe tenía');
select pg_temp.como(1);
select throws_ok($$ select public.descartar_correccion(pg_temp.est('ALAB')) $$,
  '42501', null, 'el admin no descarta');
select pg_temp.como(6);
select is(public.descartar_correccion(pg_temp.est('ALAB')) ->> 'version', '4', 'otro técnico del área descarta el borrador');
select throws_like($$ select public.descartar_correccion(pg_temp.est('ALAB')) $$,
  'Este informe no tiene una corrección en curso.%', 'no hay nada más que descartar');
select is(public.resultados_estudio(pg_temp.est('ALAB')) ->> 'version', '3', 'sigue vigente la versión 3');
select is(public.iniciar_correccion(pg_temp.est('ALAB'), 'Revisión 2') ->> 'version', '5', 'el número descartado no se reutiliza');

-- Entregado: se puede corregir; el estado no cambia.
select pg_temp.como(2);
select is(public.cambiar_estado(pg_temp.est('CLAB'), 'ENTREGADO') ->> 'estado', 'ENTREGADO', 'C se entrega');
select pg_temp.como(3);
select is(public.iniciar_correccion(pg_temp.est('CLAB'), 'Error en glucosa') ->> 'version', '2', 'un informe entregado se corrige');
select is((select estado from public.estudio where id = pg_temp.est('CLAB')), 'ENTREGADO', 'y sigue ENTREGADO');

-- ---------------------------------------------------------------------------
-- CA6: un estudio ANULADO no se corrige
-- ---------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '', true);
update public.estudio set estado = 'ANULADO' where id = pg_temp.est('CLAB');
set local role authenticated;
select pg_temp.como(3);
select throws_ok($$ select public.guardar_resultados(pg_temp.est('CLAB'), '[{"codigo":"GLU","valor":"90"}]') $$,
  'P0001', 'El estudio está anulado y no se puede modificar.', 'CA6: el borrador de un anulado no se edita');
select throws_ok($$ select public.firmar_correccion(pg_temp.est('CLAB')) $$,
  'P0001', 'El estudio está anulado y no se puede modificar.', 'CA6: ni se firma');
select throws_ok($$ select public.iniciar_correccion(pg_temp.est('CLAB'), 'Otra') $$,
  'P0001', 'El estudio está anulado y no se puede modificar.', 'CA6: un estudio ANULADO no se corrige');
select is(public.resultados_estudio(pg_temp.est('CLAB')) -> 'version_borrador', 'null'::jsonb,
  'un anulado no muestra borrador pendiente');
reset role;
select throws_like($$ update public.resultado_lab set valor = '90' where estudio_id = pg_temp.est('CLAB') and correccion_id is not null $$,
  'Esta corrección ya no se puede editar.', 'CA6: ni con postgres');

-- Permisos
set local role anon;
select throws_ok($$ select public.iniciar_correccion(1, 'x') $$, '42501', null, 'anon no ejecuta iniciar_correccion');
select throws_ok($$ select public.firmar_correccion(1) $$, '42501', null, 'anon no ejecuta firmar_correccion');
set local role authenticated;
select pg_temp.como(3);
select throws_ok($$ select * from public.correccion_informe $$, '42501', null, 'nadie lee correccion_informe directo');
reset role;

select * from finish();
rollback;
