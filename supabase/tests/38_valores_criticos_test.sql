-- pgTAP — TITA-243: valores críticos (límites con sexo y edad, marca en el
-- resultado, aviso obligatorio al validar y al corregir, lista de hoy).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select no_plan();

-- ---------------------------------------------------------------------------
-- Datos de prueba (ficticios)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-a243-000000000001', 'admin.t243@ejemplo.test'),
  ('00000000-0000-4000-a243-000000000002', 'recepcion.t243@ejemplo.test'),
  ('00000000-0000-4000-a243-000000000003', 'lab.t243@ejemplo.test'),
  ('00000000-0000-4000-a243-000000000004', 'eco.t243@ejemplo.test'),
  ('00000000-0000-4000-a243-000000000005', 'dueno.t243@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area, registro_profesional) values
  ('00000000-0000-4000-a243-000000000001', 'Admin T243 Prueba', 'admin', null, null),
  ('00000000-0000-4000-a243-000000000002', 'Recepción T243 Prueba', 'recepcion', null, null),
  ('00000000-0000-4000-a243-000000000003', 'Lab T243 Prueba', 'tecnico', 'LAB', 'PRUEBA-LAB-243'),
  ('00000000-0000-4000-a243-000000000004', 'Eco T243 Prueba', 'tecnico', 'ECO', 'PRUEBA-ECO-243'),
  ('00000000-0000-4000-a243-000000000005', 'Dueño T243 Prueba', 'dueno', null, null);
insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono) values
  ('PASAPORTE', 'T243MUJER1', 'Ana', 'Crítica Ficticia', 'F', (app.hoy() - interval '30 years')::date, '0990002431'),
  ('PASAPORTE', 'T243HOMBR1', 'Leo', 'Crítico Ficticio', 'M', (app.hoy() - interval '30 years')::date, '0990002432'),
  ('PASAPORTE', 'T243NINA01', 'Sol', 'Crítica Ficticia', 'F', (app.hoy() - interval '5 years')::date, '0990002433');
insert into public.servicio (codigo, nombre, area, precio, tiempo_entrega, horas_estimadas) values
  ('TEST-T243-LAB', 'Química de prueba TITA-243', 'LAB', 10.00, 'RUTINA', 4);

create temp table t_c (n text primary key, id bigint) on commit drop;
grant select, insert on t_c to authenticated;
create function pg_temp.est(p_n text) returns bigint language sql as $$ select id from t_c where n = p_n $$;
create function pg_temp.como(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims',
    format('{"sub":"00000000-0000-4000-a243-00000000000%s","role":"authenticated"}', p_n), true) $$;
create function pg_temp.valor(p_res jsonb, p_codigo text) returns jsonb language sql as $$
  select x from jsonb_array_elements(p_res) x where x ->> 'codigo' = p_codigo $$;
create function pg_temp.param(p_codigo text) returns bigint language sql as $$
  select p.id from public.parametro_lab p join public.servicio s on s.id = p.servicio_id
  where s.codigo = 'TEST-T243-LAB' and p.codigo = p_codigo $$;

-- Seed demo: límites de ejemplo cargados
select is((select count(*)::int from public.limite_critico l
           join public.parametro_lab p on p.id = l.parametro_id
           join public.servicio s on s.id = p.servicio_id
           where s.codigo in ('LAB-BH', 'LAB-TPT', 'LAB-GLU')), 6, 'el seed carga los 6 límites críticos de ejemplo');

-- ---------------------------------------------------------------------------
-- Catálogo: límites críticos
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.como(1);
insert into public.parametro_lab (servicio_id, codigo, nombre, unidad, tipo, decimales, opciones, posicion, obligatorio)
select s.id, v.* from public.servicio s, (values
  ('HGB', 'Hemoglobina', 'g/dL', 'NUMERICO', 1::smallint, null::text[], 1, true),
  ('PLT', 'Plaquetas', '10^3/uL', 'NUMERICO', 0::smallint, null, 2, false),
  ('NIT', 'Nitritos', null, 'OPCION', 0::smallint, array['Negativo', 'Positivo'], 3, false)
) v where s.codigo = 'TEST-T243-LAB';
insert into public.rango_referencia (parametro_id, minimo, maximo) values
  (pg_temp.param('HGB'), 12.0, 17.0), (pg_temp.param('PLT'), 150, 450);

select pg_temp.como(3);
select throws_ok(
  $$ insert into public.limite_critico (parametro_id, critico_bajo) values (pg_temp.param('HGB'), 7) $$,
  '42501', 'No tiene permisos para realizar esta operación.', 'un técnico no crea límites críticos');
select pg_temp.como(2);
select throws_ok(
  $$ insert into public.limite_critico (parametro_id, critico_bajo) values (pg_temp.param('HGB'), 7) $$,
  '42501', 'No tiene permisos para realizar esta operación.', 'Recepción no crea límites críticos');
select isnt_empty($$ select 1 from public.limite_critico $$, 'Recepción sí lee los límites (seed)');

select pg_temp.como(1);
select lives_ok($$
  insert into public.limite_critico (parametro_id, sexo, edad_min_meses, edad_max_meses, critico_bajo, critico_alto) values
    (pg_temp.param('HGB'), null, null, null, 7.0, 20.0),
    (pg_temp.param('HGB'), 'F',  144,  null, 6.5, 19.0),
    (pg_temp.param('HGB'), null, 12,   144,  8.0, 18.0) $$,
  'el admin crea límites críticos por sexo y edad');
select pg_temp.como(5);
select throws_ok(
  $$ insert into public.limite_critico (parametro_id, critico_alto) values (pg_temp.param('HGB'), 25) $$,
  '23505', null, 'dueño: no hay dos límites activos para el mismo sexo y edad');
select lives_ok(
  $$ update public.limite_critico set critico_alto = 20.0 where parametro_id = pg_temp.param('HGB') and sexo is null and edad_min_meses is null $$,
  'el dueño edita límites críticos');
select throws_ok(
  $$ insert into public.limite_critico (parametro_id, critico_bajo) values (pg_temp.param('NIT'), 1) $$,
  '22023', 'Los límites críticos solo se definen en parámetros numéricos.', 'sin límites críticos en parámetros de opción');
select throws_ok(
  $$ insert into public.limite_critico (parametro_id, sexo) values (pg_temp.param('PLT'), 'M') $$,
  '23514', null, 'un límite crítico necesita bajo, alto o ambos');
select throws_ok(
  $$ insert into public.limite_critico (parametro_id, critico_bajo, critico_alto) values (pg_temp.param('PLT'), 50, 20) $$,
  '23514', null, 'el límite bajo es menor que el alto');
select throws_ok(
  $$ update public.limite_critico set parametro_id = pg_temp.param('PLT') where parametro_id = pg_temp.param('HGB') $$,
  '42501', null, 'el parámetro de un límite no se cambia (sin permiso de columna)');

-- Elección del límite: la edad pesa más que el sexo.
reset role;
select is((select critico_bajo from app.limite_critico_aplicable(pg_temp.param('HGB'), 'M', 360)), 7.0,
  'hombre adulto: límite general');
select is((select critico_bajo from app.limite_critico_aplicable(pg_temp.param('HGB'), 'F', 360)), 6.5,
  'mujer adulta: límite de mujeres');
select is((select critico_bajo from app.limite_critico_aplicable(pg_temp.param('HGB'), 'F', 60)), 8.0,
  'niña de 5 años: límite de niños, no el de mujeres');
select is((select count(*)::int from app.limite_critico_aplicable(pg_temp.param('PLT'), 'F', 360)), 0,
  'parámetro sin límites: ninguno aplica');

-- ---------------------------------------------------------------------------
-- Órdenes: A (mujer), B (hombre), C (niña), D (hombre, operadores)
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.como(2);
insert into t_c select 'o' || n, (public.crear_orden(
  (select id from public.paciente where identificacion = pac),
  array(select id from public.servicio where codigo = 'TEST-T243-LAB')) ->> 'orden_id')::bigint
from (values ('A', 'T243MUJER1'), ('B', 'T243HOMBR1'), ('C', 'T243NINA01'), ('D', 'T243HOMBR1')) v (n, pac);
insert into t_c select substr(t.n, 2), e.id from t_c t join public.estudio e on e.orden_id = t.id;
do $$ begin
  perform public.abrir_caja(0);
  perform public.registrar_pagos(pg_temp.est('oA'), '[{"metodo":"EFECTIVO","monto":"10.00"}]');
  perform public.registrar_pagos(pg_temp.est('oB'), '[{"metodo":"EFECTIVO","monto":"10.00"}]');
  perform public.registrar_pagos(pg_temp.est('oC'), '[{"metodo":"EFECTIVO","monto":"10.00"}]');
  perform public.registrar_pagos(pg_temp.est('oD'), '[{"metodo":"EFECTIVO","monto":"10.00"}]');
end $$;

select pg_temp.como(3);
do $$ begin
  perform public.cambiar_estado(pg_temp.est(n), 'EN_PROCESO') from unnest(array['A', 'B', 'C', 'D']) n;
end $$;

-- ---------------------------------------------------------------------------
-- Marca crítica según sexo y edad
-- ---------------------------------------------------------------------------
select is(pg_temp.valor(public.guardar_resultados(pg_temp.est('A'), '[{"codigo":"HGB","valor":"6.8"},{"codigo":"PLT","valor":"5"}]'), 'HGB'),
  '{"codigo":"HGB","valor":"6.8","fuera_rango":true,"bandera":"BAJO","critico":null}'::jsonb,
  'mujer adulta: 6.8 es bajo pero no crítico (su límite es 6.5)');
select is(pg_temp.valor(public.guardar_resultados(pg_temp.est('B'), '[{"codigo":"HGB","valor":"6.8"}]'), 'HGB') ->> 'critico',
  'BAJO', 'hombre adulto: 6.8 es crítico bajo (límite general 7)');
select is(pg_temp.valor(public.guardar_resultados(pg_temp.est('C'), '[{"codigo":"HGB","valor":"19"}]'), 'HGB') ->> 'critico',
  'ALTO', 'niña: 19 es crítico alto (límite de niños 18, aunque el general sea 20)');
select is(pg_temp.valor(public.guardar_resultados(pg_temp.est('B'), '[{"codigo":"HGB","valor":"7.0"}]'), 'HGB') ->> 'critico',
  null, 'el límite mismo no es crítico');
select is(pg_temp.valor(public.guardar_resultados(pg_temp.est('B'), '[{"codigo":"HGB","valor":"6.8"}]'), 'HGB') ->> 'critico',
  'BAJO', 'corregir el valor recalcula la marca');

-- Sin límites críticos: igual que antes.
select is(pg_temp.valor(public.guardar_resultados(pg_temp.est('A'), '[{"codigo":"PLT","valor":"5"}]'), 'PLT'),
  '{"codigo":"PLT","valor":"5","fuera_rango":true,"bandera":"BAJO","critico":null}'::jsonb,
  'parámetro sin límites críticos: solo fuera de rango, como hoy');
select is(pg_temp.valor(public.guardar_resultados(pg_temp.est('A'), '[{"codigo":"NIT","valor":"Positivo"}]'), 'NIT') ->> 'critico',
  null, 'parámetro de opción: nunca crítico');

-- Límites de detección.
select is(pg_temp.valor(public.guardar_resultados(pg_temp.est('D'), '[{"codigo":"HGB","valor":"<6"}]'), 'HGB') ->> 'critico',
  'BAJO', '<6 con crítico bajo 7: crítico seguro');
select is(pg_temp.valor(public.guardar_resultados(pg_temp.est('D'), '[{"codigo":"HGB","valor":"<8"}]'), 'HGB') ->> 'critico',
  null, '<8 con crítico bajo 7: no se puede saber, no se marca');
select is(pg_temp.valor(public.guardar_resultados(pg_temp.est('D'), '[{"codigo":"HGB","valor":">25"}]'), 'HGB') ->> 'critico',
  'ALTO', '>25 con crítico alto 20: crítico seguro');
select is(pg_temp.valor(public.guardar_resultados(pg_temp.est('D'), '[{"codigo":"HGB","valor":"14"}]'), 'HGB') ->> 'critico',
  null, 'valor normal: no crítico');

-- Lectura: marca y límites congelados; sin valor, los límites que aplicarán.
select is((pg_temp.valor(public.resultados_estudio(pg_temp.est('B')) -> 'parametros', 'HGB') ->> 'critico_bajo')::numeric, 7.0,
  'resultados_estudio devuelve los límites usados');
select is(pg_temp.valor(public.resultados_estudio(pg_temp.est('B')) -> 'parametros', 'HGB') ->> 'critico', 'BAJO',
  'resultados_estudio devuelve critico');
select is(pg_temp.valor(public.resultados_estudio(pg_temp.est('C')) -> 'parametros', 'PLT') -> 'critico_bajo',
  'null'::jsonb, 'sin límite aplicable: critico_bajo null');
reset role;
-- El trigger de rol también aplica a postgres: se actúa como admin.
select pg_temp.como(1);
update public.limite_critico set critico_bajo = 6.0 where parametro_id = pg_temp.param('HGB') and sexo is null and edad_min_meses is null;
select is((select critico_bajo from public.resultado_lab where estudio_id = pg_temp.est('B')), 7.0,
  'cambiar el catálogo no altera el límite congelado');
update public.limite_critico set critico_bajo = 7.0 where parametro_id = pg_temp.param('HGB') and sexo is null and edad_min_meses is null;

-- ---------------------------------------------------------------------------
-- Validar: sin críticos igual que hoy; con críticos, aviso obligatorio
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.como(3);
select public.cambiar_estado(pg_temp.est(n), 'POR_VALIDAR') from unnest(array['A', 'B', 'C']) n;

select is(public.validar_estudio(pg_temp.est('A')) ->> 'criticos', '0', 'sin críticos se valida como hoy');
select is(public.resultados_estudio(pg_temp.est('A')) -> 'notificacion_critico', 'null'::jsonb, 'sin críticos no hay aviso');

select throws_ok($$ select public.validar_estudio(pg_temp.est('B')) $$,
  'P0001', 'Hay valores críticos. Registre a quién avisó (nombre, medio y hora) antes de validar.',
  'no se valida con críticos sin registrar el aviso');
select throws_ok($$ select public.validar_estudio(pg_temp.est('B'), '  ', '') $$,
  'P0001', 'Hay valores críticos. Registre a quién avisó (nombre, medio y hora) antes de validar.',
  'datos en blanco cuentan como sin aviso');
select throws_ok($$ select public.validar_estudio(pg_temp.est('B'), 'Dr. Médico Ficticio') $$,
  '22023', 'Elija cómo avisó: teléfono, presencial o WhatsApp.', 'falta el medio');
select throws_ok($$ select public.validar_estudio(pg_temp.est('B'), null, 'TELEFONO') $$,
  '22023', 'Indique el nombre de quien recibió el aviso (de 2 a 120 caracteres).', 'falta el nombre');
select throws_ok($$ select public.validar_estudio(pg_temp.est('B'), 'Dr. Médico Ficticio', 'CORREO') $$,
  '22023', 'Elija cómo avisó: teléfono, presencial o WhatsApp.', 'medio fuera de la lista');
select throws_ok($$ select public.validar_estudio(pg_temp.est('B'), 'Dr. Médico Ficticio', 'TELEFONO', now() + interval '1 hour') $$,
  '22023', 'La hora del aviso no puede ser futura ni de hace más de 7 días.', 'hora futura');
select is((select estado from public.estudio where id = pg_temp.est('B')), 'POR_VALIDAR', 'tras los rechazos sigue por validar');
select pg_temp.como(1);
select throws_ok($$ select public.validar_estudio(pg_temp.est('B'), 'Dr. Médico Ficticio', 'TELEFONO') $$,
  '42501', 'No tiene permisos para realizar esta operación.', 'el admin sigue sin firmar');

select pg_temp.como(3);
select is((public.validar_estudio(pg_temp.est('B'), ' Dr. Médico Ficticio ', 'telefono', now() - interval '10 minutes') -> 'notificacion')
    - 'notificado_at'::text,
  '{"notificado_a":"Dr. Médico Ficticio","medio":"TELEFONO","registrado_nombre":"Lab T243 Prueba"}'::jsonb,
  'con el aviso se valida y queda registrado');
select is((select estado from public.estudio where id = pg_temp.est('B')), 'COMPLETADO', 'B queda COMPLETADO');
select throws_ok($$ select * from public.notificacion_critico $$, '42501', null, 'nadie lee notificacion_critico directo');
select is(public.resultados_estudio(pg_temp.est('B')) -> 'notificacion_critico' ->> 'medio', 'TELEFONO',
  'resultados_estudio trae el aviso de la versión');

reset role;
select is((select count(*)::int from public.audit_log
           where tabla like '%notificacion_critico' and accion = 'INSERT'
             and despues ->> 'estudio_id' = pg_temp.est('B')::text
             and usuario_id = '00000000-0000-4000-a243-000000000003'), 1,
  'el aviso queda en la auditoría');
select throws_ok($$ update public.notificacion_critico set medio = 'PRESENCIAL' $$,
  '42501', 'Este registro es histórico y no se puede modificar.', 'el aviso no se modifica');
select throws_ok($$ delete from public.notificacion_critico $$, '42501', null, 'el aviso no se borra');

-- ---------------------------------------------------------------------------
-- Lista y resumen de hoy (admin y dueño)
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.como(2);
select throws_ok($$ select * from public.valores_criticos_hoy() $$, '42501', null, 'Recepción no ve la lista');
select throws_ok($$ select public.resumen_valores_criticos_hoy() $$, '42501', null, 'Recepción no ve el resumen');
select pg_temp.como(3);
select throws_ok($$ select * from public.valores_criticos_hoy() $$, '42501', null, 'el técnico no ve la lista');

select pg_temp.como(1);
select results_eq(
  $$ select orden_codigo, parametro, valor, critico, notificado_a, medio
     from public.valores_criticos_hoy() where estudio_id in (pg_temp.est('B'), pg_temp.est('C')) $$,
  $$ values
     ((select codigo from public.orden where id = pg_temp.est('oC')), 'Hemoglobina'::text, '19'::text, 'ALTO'::text, null::text, null::text),
     ((select codigo from public.orden where id = pg_temp.est('oB')), 'Hemoglobina', '6.8', 'BAJO', 'Dr. Médico Ficticio', 'TELEFONO') $$,
  'admin: primero los no avisados, con a quién se avisó');
select is((select count(*)::int from public.valores_criticos_hoy() where estudio_id in (pg_temp.est('A'), pg_temp.est('D'))), 0,
  'no salen los valores no críticos');
select is(public.resumen_valores_criticos_hoy() - 'valores'::text - 'estudios'::text - 'estudios_sin_aviso'::text, '{}'::jsonb, 'resumen: solo contadores');
select pg_temp.como(5);
select cmp_ok((public.resumen_valores_criticos_hoy() ->> 'estudios_sin_aviso')::int, '>=', 1, 'dueño: ve el resumen con C sin aviso');
select isnt_empty($$ select * from public.valores_criticos_hoy() where estudio_id = pg_temp.est('C') $$, 'dueño: ve la lista');
reset role;
select ok(exists (select 1 from public.acceso_expediente a
                  where a.recurso = 'valores_criticos_hoy'
                    and a.paciente_id = (select id from public.paciente where identificacion = 'T243NINA01')),
  'la lista registra el acceso al expediente');

-- Un estudio anulado sale de la lista.
set local role authenticated;
select pg_temp.como(1);
select public.abrir_caja(0);
select public.anular_orden(pg_temp.est('oC'), 'Prueba de anulación TITA-243');
select is((select count(*)::int from public.valores_criticos_hoy() where estudio_id = pg_temp.est('C')), 0,
  'los anulados no salen en la lista');

-- ---------------------------------------------------------------------------
-- Corrección: solo un crítico nuevo exige otro aviso
-- ---------------------------------------------------------------------------
select pg_temp.como(3);
select public.iniciar_correccion(pg_temp.est('B'), 'Se agrega plaquetas');
reset role;
select is((select critico from public.resultado_lab r
           where r.estudio_id = pg_temp.est('B') and r.correccion_id is not null and r.parametro_id = pg_temp.param('HGB')),
  'BAJO', 'la copia de la corrección conserva la marca crítica');
set local role authenticated;
select pg_temp.como(3);
select public.guardar_resultados(pg_temp.est('B'), '[{"codigo":"PLT","valor":"200"}]');
select is(public.firmar_correccion(pg_temp.est('B')) -> 'criticos', '0'::jsonb,
  'el mismo crítico ya avisado no exige otro aviso');

select public.iniciar_correccion(pg_temp.est('B'), 'Hemoglobina mal transcrita');
select public.guardar_resultados(pg_temp.est('B'), '[{"codigo":"HGB","valor":"5.5"}]');
select throws_ok($$ select public.firmar_correccion(pg_temp.est('B')) $$,
  'P0001', 'Hay valores críticos. Registre a quién avisó (nombre, medio y hora) antes de validar.',
  'un crítico nuevo en la corrección exige el aviso');
select is(public.firmar_correccion(pg_temp.est('B'), 'Paciente Ficticio', 'PRESENCIAL') -> 'notificacion' ->> 'medio',
  'PRESENCIAL', 'la corrección se firma con su propio aviso');
select is(public.resultados_estudio(pg_temp.est('B')) -> 'notificacion_critico' ->> 'notificado_a', 'Paciente Ficticio',
  'la versión vigente muestra su aviso');
select is(public.resultados_estudio(pg_temp.est('B'), 1) -> 'notificacion_critico' ->> 'notificado_a', 'Dr. Médico Ficticio',
  'la versión 1 conserva el suyo');

select * from finish();
rollback;
