-- pgTAP — M3-01: máquina de estados, parámetros, rangos, resultados,
-- validación, área del técnico, anulados y vistas de trabajo.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select no_plan();

-- ---------------------------------------------------------------------------
-- Datos de prueba (ficticios)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-a300-000000000001', 'admin.res@ejemplo.test'),
  ('00000000-0000-4000-a300-000000000002', 'recepcion.res@ejemplo.test'),
  ('00000000-0000-4000-a300-000000000003', 'lab.res@ejemplo.test'),
  ('00000000-0000-4000-a300-000000000004', 'eco.res@ejemplo.test'),
  ('00000000-0000-4000-a300-000000000005', 'labsinreg.res@ejemplo.test'),
  ('00000000-0000-4000-a300-000000000006', 'labinactivo.res@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area, registro_profesional, activo) values
  ('00000000-0000-4000-a300-000000000001', 'Admin Resultado Prueba', 'admin', null, null, true),
  ('00000000-0000-4000-a300-000000000002', 'Recepción Resultado Prueba', 'recepcion', null, null, true),
  ('00000000-0000-4000-a300-000000000003', 'Lab Resultado Prueba', 'tecnico', 'LAB', 'PRUEBA-LAB-1', true),
  ('00000000-0000-4000-a300-000000000004', 'Eco Resultado Prueba', 'tecnico', 'ECO', 'PRUEBA-ECO-1', true),
  ('00000000-0000-4000-a300-000000000005', 'Lab Sin Registro Prueba', 'tecnico', 'LAB', null, true),
  ('00000000-0000-4000-a300-000000000006', 'Lab Inactivo Prueba', 'tecnico', 'LAB', 'PRUEBA-LAB-2', false);
insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono) values
  ('PASAPORTE', 'RESMUJER01', 'Eva', 'Resultado Ficticia', 'F', (app.hoy() - interval '30 years')::date, '0990000401'),
  ('PASAPORTE', 'RESHOMBRE1', 'Iván', 'Resultado Ficticio', 'M', (app.hoy() - interval '30 years')::date, '0990000402'),
  ('PASAPORTE', 'RESNINA001', 'Lis', 'Resultado Ficticia', 'F', (app.hoy() - interval '12 months')::date, '0990000403');
insert into public.servicio (codigo, nombre, area, precio, tiempo_entrega, horas_estimadas) values
  ('TEST-RES-LAB', 'Biometría de prueba M3-01', 'LAB', 10.00, 'RUTINA', 4),
  ('TEST-RES-ECO', 'Ecografía de prueba M3-01', 'ECO', 20.00, 'RUTINA', 2);

create temp table t_res (n text primary key, id bigint) on commit drop;
grant select, insert on t_res to authenticated;
create function pg_temp.est(p_n text) returns bigint language sql as $$ select id from t_res where n = p_n $$;
create function pg_temp.como(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims',
    format('{"sub":"00000000-0000-4000-a300-00000000000%s","role":"authenticated"}', p_n), true) $$;
create function pg_temp.valor(p_res jsonb, p_codigo text) returns jsonb language sql as $$
  select x from jsonb_array_elements(p_res) x where x ->> 'codigo' = p_codigo $$;

-- ---------------------------------------------------------------------------
-- Catálogo: solo el admin escribe
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.como(3);
select throws_ok(
  $$ insert into public.parametro_lab (servicio_id, codigo, nombre) select id, 'X', 'X' from public.servicio where codigo = 'TEST-RES-LAB' $$,
  '42501', 'No tiene permisos para realizar esta operación.', 'un técnico no crea parámetros');
select throws_ok(
  $$ update public.rango_referencia set minimo = 0 $$,
  '42501', 'No tiene permisos para realizar esta operación.', 'un técnico no cambia rangos');
select pg_temp.como(1);
select lives_ok($$
  insert into public.parametro_lab (servicio_id, codigo, nombre, unidad, tipo, decimales, opciones, posicion, obligatorio)
  select s.id, v.* from public.servicio s, (values
    ('HGB', 'Hemoglobina', 'g/dL', 'NUMERICO', 1::smallint, null::text[], 1, true),
    ('PLT', 'Plaquetas', '/uL', 'NUMERICO', 0::smallint, null, 2, true),
    ('NIT', 'Nitritos', null, 'OPCION', 0::smallint, array['Negativo', 'Positivo'], 3, false),
    ('OBS', 'Observación', null, 'TEXTO', 0::smallint, null, 4, false)
  ) v where s.codigo = 'TEST-RES-LAB' $$, 'el admin crea parámetros');
select lives_ok($$
  insert into public.rango_referencia (parametro_id, sexo, edad_min_meses, edad_max_meses, minimo, maximo)
  select p.id, v.* from public.parametro_lab p join public.servicio s on s.id = p.servicio_id, (values
    (null::text, null::int, null::int, 1.0, 99.0),
    ('F', 144, null, 12.0, 16.0),
    ('M', 144, null, 13.5, 17.5),
    (null, 12, 144, 11.0, 14.0)
  ) v where s.codigo = 'TEST-RES-LAB' and p.codigo = 'HGB' $$, 'el admin crea rangos por sexo y edad');
insert into public.rango_referencia (parametro_id, valores_normales)
  select p.id, array['negativo'] from public.parametro_lab p join public.servicio s on s.id = p.servicio_id
  where s.codigo = 'TEST-RES-LAB' and p.codigo = 'NIT';
select throws_ok(
  $$ insert into public.rango_referencia (parametro_id, sexo, edad_min_meses, minimo)
     select p.id, 'F', 144, 5 from public.parametro_lab p join public.servicio s on s.id = p.servicio_id
     where s.codigo = 'TEST-RES-LAB' and p.codigo = 'HGB' $$,
  '23505', null, 'no hay dos rangos activos para el mismo sexo y edad');
select throws_ok(
  $$ insert into public.rango_referencia (parametro_id, texto)
     select p.id, 'x' from public.parametro_lab p join public.servicio s on s.id = p.servicio_id
     where s.codigo = 'TEST-RES-LAB' and p.codigo = 'PLT' $$,
  '22023', null, 'un rango numérico exige mínimo o máximo');
select throws_ok(
  $$ insert into public.parametro_lab (servicio_id, codigo, nombre) select id, 'X', 'X' from public.servicio where codigo = 'TEST-RES-ECO' $$,
  '22023', 'Los parámetros solo se definen en servicios de Laboratorio.', 'sin parámetros fuera de LAB');
select throws_ok($$ update public.parametro_lab set codigo = 'OTRO' where codigo = 'HGB' $$,
  '42501', null, 'el código del parámetro es estable');
select throws_ok($$ select * from public.resultado_lab $$, '42501', null, 'nadie lee resultado_lab directo');

-- ---------------------------------------------------------------------------
-- Órdenes: A (mujer, LAB+ECO), B (hombre), C (niña), D (se anula)
-- ---------------------------------------------------------------------------
select pg_temp.como(2);
insert into t_res select 'o' || n, (public.crear_orden(
  (select id from public.paciente where identificacion = pac),
  array(select id from public.servicio where codigo = any (servs))) ->> 'orden_id')::bigint
from (values
  ('A', 'RESMUJER01', array['TEST-RES-LAB', 'TEST-RES-ECO']),
  ('B', 'RESHOMBRE1', array['TEST-RES-LAB']),
  ('C', 'RESNINA001', array['TEST-RES-LAB']),
  ('D', 'RESMUJER01', array['TEST-RES-LAB'])) v (n, pac, servs);
insert into t_res select substr(t.n, 2) || e.area, e.id from t_res t join public.estudio e on e.orden_id = t.id;

-- CA1: sin pago no se inicia
select pg_temp.como(3);
select throws_ok($$ select public.cambiar_estado(pg_temp.est('ALAB'), 'EN_PROCESO') $$,
  'P0001', 'La orden no está pagada. El paciente debe pagar en Recepción antes de iniciar el estudio.',
  'CA1: no se inicia un estudio de una orden PENDIENTE de pago');
select is((select estado from public.estudio where id = pg_temp.est('ALAB')), 'PENDIENTE', 'CA1: sigue PENDIENTE');

select pg_temp.como(2);
do $$ begin
  perform public.abrir_caja(0);
  perform public.registrar_pagos(pg_temp.est('oA'), '[{"metodo":"EFECTIVO","monto":"5.00"}]');
end $$;
select pg_temp.como(3);
select throws_like($$ select public.cambiar_estado(pg_temp.est('ALAB'), 'EN_PROCESO') $$,
  'La orden no está pagada.%', 'CA1: un abono parcial tampoco basta');
select pg_temp.como(2);
do $$ begin
  perform public.registrar_pagos(pg_temp.est('oA'), '[{"metodo":"EFECTIVO","monto":"25.00"}]');
  perform public.registrar_pagos(pg_temp.est('oB'), '[{"metodo":"EFECTIVO","monto":"10.00"}]');
  perform public.registrar_pagos(pg_temp.est('oC'), '[{"metodo":"EFECTIVO","monto":"10.00"}]');
  perform public.registrar_pagos(pg_temp.est('oD'), '[{"metodo":"EFECTIVO","monto":"10.00"}]');
end $$;

-- ---------------------------------------------------------------------------
-- Roles y área
-- ---------------------------------------------------------------------------
select throws_ok($$ select public.cambiar_estado(pg_temp.est('ALAB'), 'EN_PROCESO') $$,
  '42501', 'No tiene permisos para realizar esta operación.', 'Recepción no inicia estudios');
select throws_ok($$ select public.guardar_resultados(pg_temp.est('ALAB'), '[{"codigo":"HGB","valor":"13"}]') $$,
  '42501', 'No tiene permisos para realizar esta operación.', 'Recepción no ingresa resultados');
select throws_ok($$ select public.validar_estudio(pg_temp.est('ALAB')) $$,
  '42501', 'No tiene permisos para realizar esta operación.', 'Recepción no valida');
select pg_temp.como(1);
select throws_ok($$ select public.validar_estudio(pg_temp.est('ALAB')) $$,
  '42501', 'No tiene permisos para realizar esta operación.', 'el admin no firma resultados');
select pg_temp.como(6);
select throws_ok($$ select public.cambiar_estado(pg_temp.est('ALAB'), 'EN_PROCESO') $$,
  '42501', 'No tiene permisos para realizar esta operación.', 'un técnico inactivo es rechazado');
select pg_temp.como(4);
select throws_ok($$ select public.cambiar_estado(pg_temp.est('ALAB'), 'EN_PROCESO') $$,
  '42501', 'No tiene permisos para realizar esta operación.', 'otra área: no cambia el estado');
select throws_ok($$ select public.cambiar_estado(pg_temp.est('ALAB'), 'ENTREGADO') $$,
  '42501', 'No tiene permisos para realizar esta operación.', 'otra área: no entrega');
select throws_ok($$ select public.guardar_resultados(pg_temp.est('ALAB'), '[{"codigo":"HGB","valor":"13"}]') $$,
  '42501', 'No tiene permisos para realizar esta operación.', 'otra área: no ingresa resultados');
select throws_ok($$ select public.validar_estudio(pg_temp.est('ALAB')) $$,
  '42501', 'No tiene permisos para realizar esta operación.', 'otra área: no valida');
select throws_ok($$ select public.resultados_estudio(pg_temp.est('ALAB')) $$,
  '42501', 'No tiene permisos para realizar esta operación.', 'otra área: no lee resultados');

-- ---------------------------------------------------------------------------
-- Transiciones y resultados
-- ---------------------------------------------------------------------------
select pg_temp.como(3);
select throws_ok($$ select public.cambiar_estado(-1, 'EN_PROCESO') $$, 'P0002', 'No se encontró el estudio.', 'estudio inexistente');
select throws_ok($$ select public.cambiar_estado(pg_temp.est('ALAB'), null) $$, '22023', null, 'estado NULL');
select throws_ok($$ select public.cambiar_estado(pg_temp.est('ALAB'), 'COMPLETADO') $$, '22023', null, 'COMPLETADO solo con validar_estudio');
select throws_ok($$ select public.cambiar_estado(pg_temp.est('ALAB'), 'ANULADO') $$, '22023', null, 'ANULADO solo con anular_orden');
select throws_like($$ select public.cambiar_estado(pg_temp.est('ALAB'), 'ENTREGADO') $$,
  'El estudio no puede pasar a ese estado%', 'no se entrega un estudio sin validar');
select throws_like($$ select public.guardar_resultados(pg_temp.est('ALAB'), '[{"codigo":"HGB","valor":"13"}]') $$,
  'Solo se pueden ingresar%', 'sin resultados antes de iniciar');
select is(public.cambiar_estado(pg_temp.est('ALAB'), 'EN_PROCESO') ->> 'estado', 'EN_PROCESO', 'pagada: se inicia');
select is((select iniciado_por from public.estudio where id = pg_temp.est('ALAB')),
  '00000000-0000-4000-a300-000000000003'::uuid, 'queda quién lo inició');
select throws_like($$ select public.cambiar_estado(pg_temp.est('ALAB'), 'EN_PROCESO') $$, 'El estudio ya está%', 'no se inicia dos veces');
select throws_like($$ select public.cambiar_estado(pg_temp.est('ALAB'), 'POR_VALIDAR') $$, 'Faltan resultados.%', 'exige los parámetros obligatorios');

select throws_ok($$ select public.guardar_resultados(pg_temp.est('ALAB'), '[{"codigo":"PLT","valor":"150.000"}]') $$,
  '22023', 'Plaquetas: ingrese un número entero, sin separador de miles.', '150.000 no se lee como 150');
select throws_ok($$ select public.guardar_resultados(pg_temp.est('ALAB'), '[{"codigo":"HGB","valor":"alto"}]') $$, '22023', null, 'numérico con texto');
select throws_ok($$ select public.guardar_resultados(pg_temp.est('ALAB'), '[{"codigo":"NIT","valor":"quizás"}]') $$, '22023', null, 'opción fuera de lista');
select throws_ok($$ select public.guardar_resultados(pg_temp.est('ALAB'), '[{"codigo":"ZZZ","valor":"1"}]') $$, '22023', null, 'parámetro ajeno');
select throws_ok($$ select public.guardar_resultados(pg_temp.est('ALAB'), '[{"codigo":"HGB","valor":"1"},{"codigo":"HGB","valor":"2"}]') $$,
  '22023', null, 'parámetro repetido');
select throws_ok($$ select public.guardar_resultados(pg_temp.est('ALAB'), '[{"codigo":"HGB","valor":"1","origen":"EQUIPO"}]') $$,
  '22023', null, 'EQUIPO exige el equipo');
select throws_ok($$ select public.guardar_resultados(pg_temp.est('ALAB'), '{}') $$, '22023', null, 'la lista debe ser un arreglo');

-- CA2: 13,0 es normal en la mujer y bajo en el hombre
select is(pg_temp.valor(public.guardar_resultados(pg_temp.est('ALAB'), '[{"codigo":"hgb","valor":"13,0"}]'), 'HGB'),
  '{"codigo":"HGB","valor":"13.0","fuera_rango":false,"bandera":null,"critico":null}'::jsonb, 'CA2: 13,0 normal en mujer adulta');
select is(public.cambiar_estado(pg_temp.est('BLAB'), 'EN_PROCESO') ->> 'estado', 'EN_PROCESO', 'B se inicia');
select is(pg_temp.valor(public.guardar_resultados(pg_temp.est('BLAB'), '[{"codigo":"HGB","valor":"13.0"}]'), 'HGB') ->> 'bandera',
  'BAJO', 'CA2: 13.0 fuera de rango (BAJO) en hombre adulto');
select is(pg_temp.valor(public.guardar_resultados(pg_temp.est('BLAB'), '[{"codigo":"HGB","valor":"17.5"}]'), 'HGB') ->> 'fuera_rango',
  'false', 'el límite está incluido');
select is(public.cambiar_estado(pg_temp.est('CLAB'), 'EN_PROCESO') ->> 'estado', 'EN_PROCESO', 'C se inicia');
select is(pg_temp.valor(public.guardar_resultados(pg_temp.est('CLAB'), '[{"codigo":"HGB","valor":"15"}]'), 'HGB') ->> 'bandera',
  'ALTO', 'CA2: 15 fuera de rango (ALTO) en una niña de 12 meses');
select is(pg_temp.valor(public.guardar_resultados(pg_temp.est('ALAB'),
    '[{"codigo":"PLT","valor":"250000","origen":"EQUIPO","equipo":"Equipo ficticio"},{"codigo":"NIT","valor":"positivo"}]'), 'NIT'),
  '{"codigo":"NIT","valor":"Positivo","fuera_rango":true,"bandera":"ANORMAL","critico":null}'::jsonb, 'opción anormal marcada');
select is(pg_temp.valor(public.guardar_resultados(pg_temp.est('ALAB'), '[{"codigo":"NIT","valor":""}]'), 'NIT') -> 'valor',
  'null'::jsonb, 'un valor vacío borra el anterior');
select is(pg_temp.valor(public.resultados_estudio(pg_temp.est('ALAB')) -> 'parametros', 'PLT') -> 'fuera_rango',
  'null'::jsonb, 'sin rango aplicable: fuera_rango NULL');

-- CA3: validación
select throws_like($$ select public.validar_estudio(pg_temp.est('ALAB')) $$, 'Solo se puede validar%', 'no se valida EN_PROCESO');
select is(public.cambiar_estado(pg_temp.est('ALAB'), 'POR_VALIDAR') ->> 'estado', 'POR_VALIDAR', 'se envía a validar');
select throws_like($$ select public.guardar_resultados(pg_temp.est('ALAB'), '[{"codigo":"HGB","valor":"9"}]') $$,
  'Solo se pueden ingresar%', 'POR_VALIDAR: no se edita sin devolver');
select is(public.cambiar_estado(pg_temp.est('ALAB'), 'EN_PROCESO') ->> 'estado', 'EN_PROCESO', 'se devuelve para corregir');
-- Recepción corrige el sexo del paciente: al enviar a validar se recalcula.
select pg_temp.como(2);
update public.paciente set sexo = 'M' where identificacion = 'RESMUJER01';
select pg_temp.como(3);
select is(public.cambiar_estado(pg_temp.est('ALAB'), 'POR_VALIDAR') ->> 'estado', 'POR_VALIDAR', 'se envía de nuevo');
select is(pg_temp.valor(public.resultados_estudio(pg_temp.est('ALAB')) -> 'parametros', 'HGB') ->> 'bandera',
  'BAJO', 'al enviar a validar se recalcula con los datos actuales del paciente');
select pg_temp.como(2);
select throws_like($$ select public.resultados_estudio(pg_temp.est('ALAB')) $$,
  'Los resultados de este estudio no están disponibles%', 'Recepción no ve resultados sin validar');
select pg_temp.como(5);
select throws_like($$ select public.validar_estudio(pg_temp.est('ALAB')) $$,
  'Su usuario no tiene registro profesional.%', 'sin registro profesional no se firma');
select pg_temp.como(3);
select is(public.validar_estudio(pg_temp.est('ALAB')) ->> 'estado', 'COMPLETADO', 'CA3: el técnico valida');
select results_eq(
  $$ select validado_por, validado_nombre, validado_registro, validado_at is not null from public.estudio where id = pg_temp.est('ALAB') $$,
  $$ values ('00000000-0000-4000-a300-000000000003'::uuid, 'Lab Resultado Prueba'::text, 'PRUEBA-LAB-1'::text, true) $$,
  'CA3: firma registrada');
select throws_like($$ select public.cambiar_estado(pg_temp.est('ALAB'), 'EN_PROCESO') $$,
  'El estudio no puede pasar%', 'un estudio firmado no se reabre');
select pg_temp.como(1);
update public.rango_referencia set minimo = 1 where sexo = 'M' and parametro_id in (
  select p.id from public.parametro_lab p join public.servicio s on s.id = p.servicio_id where s.codigo = 'TEST-RES-LAB');
select is((pg_temp.valor(public.resultados_estudio(pg_temp.est('ALAB')) -> 'parametros', 'HGB') ->> 'rango_minimo')::numeric,
  13.5, 'cambiar el catálogo no altera un resultado firmado');
update public.parametro_lab set nombre = 'Glucosa', unidad = 'mg/dL' where codigo = 'HGB' and servicio_id = (
  select id from public.servicio where codigo = 'TEST-RES-LAB');
select is(
  (select (x ->> 'nombre') || ' ' || (x ->> 'unidad')
   from pg_temp.valor(public.resultados_estudio(pg_temp.est('ALAB')) -> 'parametros', 'HGB') x),
  'Hemoglobina g/dL', 'renombrar el parámetro no altera un informe firmado');

select pg_temp.como(2);
select is(public.resultados_estudio(pg_temp.est('ALAB')) ->> 'validado_registro', 'PRUEBA-LAB-1', 'Recepción ve resultados validados');
select is(public.cambiar_estado(pg_temp.est('ALAB'), 'ENTREGADO') ->> 'estado', 'ENTREGADO', 'Recepción entrega');

-- ---------------------------------------------------------------------------
-- Rangos "Hombres / Mujeres" sin edad y "Niños" para ambos sexos: gana la edad.
-- Además, todos los parámetros son opcionales: no se envía un informe vacío.
-- ---------------------------------------------------------------------------
select pg_temp.como(1);
insert into public.servicio (codigo, nombre, area, precio, tiempo_entrega, horas_estimadas)
  values ('TEST-RES-OPC', 'Hemoglobina de prueba M3-01', 'LAB', 10.00, 'RUTINA', 4);
insert into public.parametro_lab (servicio_id, codigo, nombre, decimales, obligatorio)
  select id, 'HGB', 'Hemoglobina', 1, false from public.servicio where codigo = 'TEST-RES-OPC';
insert into public.rango_referencia (parametro_id, sexo, edad_min_meses, edad_max_meses, minimo, maximo)
  select p.id, v.* from public.parametro_lab p join public.servicio s on s.id = p.servicio_id, (values
    ('M', null::int, null::int, 13.5, 17.5), ('F', null, null, 12.0, 16.0), (null, 0, 144, 11.0, 14.0)
  ) v where s.codigo = 'TEST-RES-OPC';
select pg_temp.como(2);
insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono)
  values ('PASAPORTE', 'RESNINO001', 'Teo', 'Resultado Ficticio', 'M', (app.hoy() - interval '5 years')::date, '0990000404');
insert into t_res select 'oE' || pac, (public.crear_orden(
  (select id from public.paciente where identificacion = pac),
  array(select id from public.servicio where codigo = 'TEST-RES-OPC')) ->> 'orden_id')::bigint
from unnest(array['RESNINO001', 'RESHOMBRE1']) pac;
insert into t_res select substr(t.n, 2), e.id from t_res t join public.estudio e on e.orden_id = t.id where t.n ~ '^oE';
do $$ begin
  perform public.registrar_pagos(id, '[{"metodo":"EFECTIVO","monto":"10.00"}]') from t_res where n ~ '^oE';
end $$;
select pg_temp.como(3);
do $$ begin
  perform public.cambiar_estado(id, 'EN_PROCESO') from t_res where n ~ '^E';
end $$;
select throws_ok($$ select public.cambiar_estado(pg_temp.est('ERESNINO001'), 'POR_VALIDAR') $$,
  'P0001', 'Faltan resultados. Ingrese al menos un resultado antes de enviar a validar.', 'no se envía un informe vacío');
select is(pg_temp.valor(public.guardar_resultados(pg_temp.est('ERESNINO001'), '[{"codigo":"HGB","valor":"12.0"}]'), 'HGB') ->> 'fuera_rango',
  'false', 'niño de 5 años: 12.0 es normal (rango de niños, no de hombres)');
select is(pg_temp.valor(public.guardar_resultados(pg_temp.est('ERESNINO001'), '[{"codigo":"HGB","valor":"14.5"}]'), 'HGB') ->> 'bandera',
  'ALTO', 'niño de 5 años: 14.5 es ALTO');
select is(pg_temp.valor(public.guardar_resultados(pg_temp.est('ERESHOMBRE1'), '[{"codigo":"HGB","valor":"12.0"}]'), 'HGB') ->> 'bandera',
  'BAJO', 'hombre adulto: 12.0 es BAJO');
select is(public.cambiar_estado(pg_temp.est('ERESNINO001'), 'POR_VALIDAR') ->> 'estado', 'POR_VALIDAR', 'con un valor sí se envía');

-- ---------------------------------------------------------------------------
-- Vistas de trabajo, atrasados y anulados
-- ---------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '', true);
select is((select count(*)::int from public.acceso_expediente
    where recurso = 'resultado:' || pg_temp.est('ALAB') and usuario_id = '00000000-0000-4000-a300-000000000002'),
  1, 'la lectura de Recepción queda en acceso_expediente');
select throws_like($$ update public.resultado_lab set valor = '1' where estudio_id = pg_temp.est('ALAB') $$,
  'Solo se pueden ingresar%', 'un resultado firmado no se edita ni con postgres');
update public.estudio set created_at = now() - interval '2 days', fecha_compromiso = now() - interval '1 day'
where id in (pg_temp.est('BLAB'), pg_temp.est('DLAB'), pg_temp.est('ALAB'));

set local role authenticated;
select pg_temp.como(3);
select set_eq($$ select id from public.estudio_atrasado where id in (select id from t_res where n !~ '^o') $$,
  $$ select id from t_res where n in ('BLAB', 'DLAB') $$, 'atrasados: sin completar y vencidos');
select is((select count(*)::int from public.bandeja_estudio where area <> 'LAB'), 0, 'el técnico solo ve su área en la bandeja');
select is((select paciente_apellidos from public.bandeja_estudio where id = pg_temp.est('BLAB')),
  'Resultado Ficticio', 'la bandeja trae el paciente');

select is(public.cambiar_estado(pg_temp.est('DLAB'), 'EN_PROCESO') ->> 'estado', 'EN_PROCESO', 'D se inicia');
select pg_temp.como(1);
do $$ begin
  perform public.abrir_caja(0);
  perform public.anular_orden(pg_temp.est('oD'), 'Prueba de anulación');
end $$;
select pg_temp.como(3);
select is_empty($$ select 1 from public.bandeja_estudio where id = pg_temp.est('DLAB')
                   union all select 1 from public.estudio_atrasado where id = pg_temp.est('DLAB') $$,
  'un estudio ANULADO no sale en bandeja ni atrasados');
select throws_ok($$ select public.cambiar_estado(pg_temp.est('DLAB'), 'POR_VALIDAR') $$,
  'P0001', 'El estudio está anulado y no se puede modificar.', 'ANULADO: no cambia de estado');
select throws_ok($$ select public.guardar_resultados(pg_temp.est('DLAB'), '[{"codigo":"HGB","valor":"14"}]') $$,
  'P0001', 'El estudio está anulado y no se puede modificar.', 'ANULADO: no admite resultados');
select throws_ok($$ select public.validar_estudio(pg_temp.est('DLAB')) $$,
  'P0001', 'El estudio está anulado y no se puede modificar.', 'ANULADO: no se valida');
reset role;
select set_config('request.jwt.claims', '', true);
select throws_like($$ update public.estudio set estado = 'PENDIENTE' where id = pg_temp.est('DLAB') $$,
  'El estudio está anulado%', 'ANULADO es final también con postgres');

set local role anon;
select throws_ok($$ select public.cambiar_estado(1, 'EN_PROCESO') $$, '42501', null, 'anon no ejecuta cambiar_estado');
select throws_ok($$ select * from public.bandeja_estudio $$, '42501', null, 'anon no lee la bandeja');
reset role;

select * from finish();
rollback;
