-- pgTAP — M6-01 (TITA-173): outbox de notificaciones.
-- Encolado al crear la orden (TURNO) y al completar un estudio (RESULTADO),
-- RLS, despacho por pg_net con la configuración de Vault, respuestas de la
-- Edge Function (enviada, rechazo, proveedor caído, sin respuesta), espera
-- creciente, vencimiento, cancelación y tarea de pg_cron.
-- Las respuestas de pg_net se simulan insertando en net._http_response.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(44);

-- ---------------------------------------------------------------------------
-- Datos de prueba (ficticios)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-a800-000000000001', 'admin.notif@ejemplo.test'),
  ('00000000-0000-4000-a800-000000000002', 'recepcion.notif@ejemplo.test'),
  ('00000000-0000-4000-a800-000000000003', 'lab.notif@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area, registro_profesional, activo) values
  ('00000000-0000-4000-a800-000000000001', 'Admin Notificaciones Prueba', 'admin', null, null, true),
  ('00000000-0000-4000-a800-000000000002', 'Recepción Notificaciones Prueba', 'recepcion', null, null, true),
  ('00000000-0000-4000-a800-000000000003', 'Lab Notificaciones Prueba', 'tecnico', 'LAB', 'PRUEBA-NOTIF-LAB', true);
insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono, correo) values
  ('PASAPORTE', 'NOTIFTEST1', 'Ana', 'Notificación Ficticia', 'F', date '1990-01-01', '0990000801', 'ana.notif@ejemplo.test'),
  ('PASAPORTE', 'NOTIFTEST2', 'Luis', 'Sin Correo Ficticio', 'M', date '1985-05-05', '0990000802', null);
insert into public.servicio (codigo, nombre, area, precio, tiempo_entrega, horas_estimadas) values
  ('TEST-NOTIF-LAB', 'Glucosa de prueba M6-01', 'LAB', 5.00, 'RUTINA', 2),
  ('TEST-NOTIF-ECO', 'Ecografía de prueba M6-01', 'ECO', 20.00, 'RUTINA', 2);

create temp table t_n (n text primary key, id bigint) on commit drop;
grant select, insert on t_n to authenticated;
create function pg_temp.id(p_n text) returns bigint language sql as $$ select id from t_n where n = p_n $$;
grant execute on function pg_temp.id(text) to authenticated;
create function pg_temp.como(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims',
    format('{"sub":"00000000-0000-4000-a800-00000000000%s","role":"authenticated"}', p_n), true) $$;
grant execute on function pg_temp.como(int) to authenticated;
insert into t_n select 'p_correo', id from public.paciente where identificacion = 'NOTIFTEST1';
insert into t_n select 'p_sin', id from public.paciente where identificacion = 'NOTIFTEST2';
insert into t_n select 's_lab', id from public.servicio where codigo = 'TEST-NOTIF-LAB';
insert into t_n select 's_eco', id from public.servicio where codigo = 'TEST-NOTIF-ECO';

-- Respuesta simulada de pg_net para la petición de una notificación.
create function pg_temp.responder(p_notificacion bigint, p_estado int, p_contenido text) returns void
language sql as $$
  insert into net._http_response (id, status_code, content, timed_out, error_msg, created)
  select n.solicitud_id, p_estado, p_contenido, false, null, now()
  from public.notificacion n where n.id = p_notificacion $$;
create function pg_temp.n(p_nombre text) returns public.notificacion language sql as $$
  select * from public.notificacion where id = pg_temp.id(p_nombre) $$;

-- ---------------------------------------------------------------------------
-- 1. Encolar TURNO al crear la orden (Recepción)
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.como(2);
insert into t_n select 'o_correo', (public.crear_orden(pg_temp.id('p_correo'),
  array[pg_temp.id('s_lab'), pg_temp.id('s_eco')]) ->> 'orden_id')::bigint;
insert into t_n select 'o_sin', (public.crear_orden(pg_temp.id('p_sin'),
  array[pg_temp.id('s_lab')]) ->> 'orden_id')::bigint;
reset role;

insert into t_n select 'turno', id from public.notificacion
  where orden_id = pg_temp.id('o_correo') and tipo = 'TURNO';

select is((select count(*)::int from public.notificacion where orden_id = pg_temp.id('o_correo')), 1,
  'crear una orden de un paciente con correo encola una notificación');
select is((select row(canal, tipo, estado, intentos, destinatario)::text from public.notificacion where id = pg_temp.id('turno')),
  row('EMAIL', 'TURNO', 'PENDIENTE', 0, 'ana.notif@ejemplo.test')::text,
  'la notificación es un TURNO por EMAIL, PENDIENTE, sin intentos, al correo del paciente');
select is((pg_temp.n('turno')).vence_at, now() + interval '2 days', 'el TURNO vence a los 2 días');
select is((select count(*)::int from public.notificacion where orden_id = pg_temp.id('o_sin')), 0,
  'un paciente sin correo no encola nada');
select is((select count(*)::int from public.audit_log where tabla = 'public.notificacion' and accion = 'INSERT'
             and registro_id = pg_temp.id('turno')::text and usuario_id = '00000000-0000-4000-a800-000000000002'), 1,
  'el encolado queda en audit_log con el usuario que creó la orden');

-- Contenido del mensaje: paciente, orden y turnos con sus servicios.
select is(app.contenido_notificacion(pg_temp.id('turno')) ->> 'paciente', 'Ana Notificación Ficticia',
  'el contenido lleva el nombre del paciente');
select is((select jsonb_agg(t ->> 'codigo' order by t ->> 'codigo') from jsonb_array_elements(app.contenido_notificacion(pg_temp.id('turno')) -> 'turnos') t),
  (select jsonb_agg(codigo order by codigo) from public.turno where orden_id = pg_temp.id('o_correo')),
  'el contenido lleva los turnos de la orden');
select ok(app.contenido_notificacion(pg_temp.id('turno')) -> 'turnos' @>
  '[{"area":"Laboratorio","servicios":["Glucosa de prueba M6-01"]}]'::jsonb,
  'cada turno lleva su área y sus servicios');

-- ---------------------------------------------------------------------------
-- 2. RLS y permisos
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.como(2);
select is((select count(*)::int from public.notificacion where id = pg_temp.id('turno')), 1, 'Recepción ve la notificación');
select pg_temp.como(1);
select is((select count(*)::int from public.notificacion where id = pg_temp.id('turno')), 1, 'el admin ve la notificación');
select pg_temp.como(3);
select is((select count(*)::int from public.notificacion), 0, 'un técnico no ve la cola');
select pg_temp.como(2);
select throws_ok($$ insert into public.notificacion (paciente_id, orden_id, tipo, destinatario, vence_at)
                    values (1, 1, 'TURNO', 'x@ejemplo.test', now()) $$, '42501', null,
  'Recepción no puede insertar notificaciones');
select throws_ok($$ update public.notificacion set estado = 'ENVIADA' $$, '42501', null,
  'Recepción no puede cambiar el estado');
reset role;
set local role anon;
select throws_ok($$ select count(*) from public.notificacion $$, '42501', null, 'anon no lee la cola');
reset role;
-- Desde aquí, como pg_cron: sin JWT de usuario (el actor de auditoría es el sistema).
select set_config('request.jwt.claims', '', true);
select ok(not has_function_privilege('authenticated', 'app.despachar_notificaciones(integer)', 'execute')
          and not has_function_privilege('anon', 'app.despachar_notificaciones(integer)', 'execute'),
  'anon/authenticated no ejecutan el despachador');

-- ---------------------------------------------------------------------------
-- 3. Encolar RESULTADO al completar un estudio (un solo aviso por estudio)
-- ---------------------------------------------------------------------------
insert into t_n select 'e_lab', id from public.estudio where orden_id = pg_temp.id('o_correo') and area = 'LAB';
update public.estudio set estado = 'EN_PROCESO' where id = pg_temp.id('e_lab');
update public.estudio set estado = 'POR_VALIDAR' where id = pg_temp.id('e_lab');
select is((select count(*)::int from public.notificacion where estudio_id = pg_temp.id('e_lab')), 0,
  'un estudio que no está COMPLETADO no avisa');
update public.estudio
set estado = 'COMPLETADO', validado_at = now(), validado_por = '00000000-0000-4000-a800-000000000003',
    validado_nombre = 'Lab Notificaciones Prueba', validado_registro = 'PRUEBA-NOTIF-LAB'
where id = pg_temp.id('e_lab');
insert into t_n select 'resultado', id from public.notificacion where estudio_id = pg_temp.id('e_lab');
select is((select row(tipo, estado, orden_id)::text from public.notificacion where id = pg_temp.id('resultado')),
  row('RESULTADO', 'PENDIENTE', pg_temp.id('o_correo'))::text, 'al completar el estudio se encola un RESULTADO');
select is((pg_temp.n('resultado')).vence_at, now() + interval '7 days', 'el RESULTADO vence a los 7 días');
select is(app.contenido_notificacion(pg_temp.id('resultado')) - 'fecha' - 'turnos',
  jsonb_build_object('paciente', 'Ana Notificación Ficticia', 'orden', (select codigo from public.orden where id = pg_temp.id('o_correo')),
                     'servicio', 'Glucosa de prueba M6-01', 'area', 'Laboratorio'),
  'el RESULTADO lleva el servicio y el área, sin valores clínicos');
update public.estudio set estado = 'ENTREGADO' where id = pg_temp.id('e_lab');
select is((select count(*)::int from public.notificacion where estudio_id = pg_temp.id('e_lab')), 1,
  'entregar el estudio no encola otro aviso');

-- ---------------------------------------------------------------------------
-- 4. Despacho sin configuración: nada sale, todo queda PENDIENTE
-- ---------------------------------------------------------------------------
select is(app.despachar_notificaciones() ->> 'solicitadas', '0', 'sin Vault no se solicita ningún envío');
select is((select count(*)::int from public.notificacion where estado = 'PENDIENTE'
             and id in (pg_temp.id('turno'), pg_temp.id('resultado'))), 2, 'sin Vault las notificaciones siguen PENDIENTE');

-- ---------------------------------------------------------------------------
-- 5. Despacho con configuración: una petición de pg_net por notificación
-- ---------------------------------------------------------------------------
select vault.create_secret('http://kong:8000/functions/v1/enviar-notificaciones', 'notificaciones_url');
select vault.create_secret(repeat('s', 40), 'notificaciones_secreto');

select is(app.despachar_notificaciones() ->> 'solicitadas', '2', 'con Vault se solicitan las 2 pendientes');
select is((select count(*)::int from public.notificacion where estado = 'ENVIANDO' and intentos = 1
             and solicitud_id is not null and payload is not null
             and id in (pg_temp.id('turno'), pg_temp.id('resultado'))), 2,
  'quedan ENVIANDO, con 1 intento, la petición y el contenido enviado');
select ok(exists (select 1 from net.http_request_queue q
                  where q.id = (pg_temp.n('turno')).solicitud_id
                    and q.url = 'http://kong:8000/functions/v1/enviar-notificaciones'
                    and q.headers ->> 'x-notificaciones-secreto' = repeat('s', 40)
                    and convert_from(q.body, 'UTF8')::jsonb @> jsonb_build_object('id', pg_temp.id('turno'), 'tipo', 'TURNO',
                                                                     'destinatario', 'ana.notif@ejemplo.test')),
  'la petición va a la función con el secreto, el id, el tipo y el destinatario');
select is(app.despachar_notificaciones() ->> 'solicitadas', '0', 'una notificación ENVIANDO no se vuelve a solicitar');

-- ---------------------------------------------------------------------------
-- 6. Respuestas: enviada y proveedor caído (reintento con espera)
-- ---------------------------------------------------------------------------
select pg_temp.responder(pg_temp.id('resultado'), 200, '{"enviada":true,"id_proveedor":"x"}');
select pg_temp.responder(pg_temp.id('turno'), 503, '{"message":"No se pudo conectar con el proveedor de correo."}');
select is(app.despachar_notificaciones() - 'canceladas' - 'no_configuradas',
  '{"enviadas":1,"reintentos":1,"fallidas":0,"solicitadas":0}'::jsonb, 'el resumen cuenta una enviada y un reintento');
select is((select row(estado, enviada_at is not null)::text from public.notificacion where id = pg_temp.id('resultado')),
  row('ENVIADA', true)::text, 'HTTP 200 → ENVIADA con fecha de envío');
select is((select row(estado, intentos, ultimo_error)::text from public.notificacion where id = pg_temp.id('turno')),
  row('PENDIENTE', 1, 'No se pudo conectar con el proveedor de correo.')::text,
  'proveedor caído → PENDIENTE con sus intentos y el error');
select is((pg_temp.n('turno')).proximo_intento_at, now() + interval '1 minute', 'primer reintento en 1 minuto');
select is(app.despachar_notificaciones() ->> 'solicitadas', '0', 'no se reintenta antes de su hora');

-- Segundo intento: vuelve a salir y, si falla otra vez, espera 2 minutos.
update public.notificacion set proximo_intento_at = now() - interval '1 second' where id = pg_temp.id('turno');
select is(app.despachar_notificaciones() ->> 'solicitadas', '1', 'a su hora se reintenta');
select pg_temp.responder(pg_temp.id('turno'), 500, 'Internal Server Error');
select app.despachar_notificaciones();
select is((select row(estado, intentos, ultimo_error)::text from public.notificacion where id = pg_temp.id('turno')),
  row('PENDIENTE', 2, 'Internal Server Error')::text, 'una respuesta que no es JSON guarda el texto como error');
select is((pg_temp.n('turno')).proximo_intento_at, now() + interval '2 minutes', 'la espera crece: 2 minutos');

-- Sin respuesta de pg_net: se espera hasta el plazo y luego se reintenta.
update public.notificacion set proximo_intento_at = now() - interval '1 second' where id = pg_temp.id('turno');
select app.despachar_notificaciones();
select is((pg_temp.n('turno')).estado, 'ENVIANDO', 'tercer intento en curso');
select app.despachar_notificaciones();
select is((pg_temp.n('turno')).estado, 'ENVIANDO', 'sin respuesta y dentro del plazo sigue ENVIANDO');
update public.notificacion set proximo_intento_at = now() - interval '1 second' where id = pg_temp.id('turno');
select app.despachar_notificaciones();
select is((select row(estado, intentos, ultimo_error)::text from public.notificacion where id = pg_temp.id('turno')),
  row('PENDIENTE', 3, 'Sin respuesta de la función de envío.')::text, 'sin respuesta pasado el plazo → reintento');

-- Vencida: ya no se intenta más.
update public.notificacion set vence_at = now() - interval '1 second' where id = pg_temp.id('turno');
select app.despachar_notificaciones();
select is((select row(estado, ultimo_error)::text from public.notificacion where id = pg_temp.id('turno')),
  row('FALLIDA', 'Venció sin poder enviarse. Último error: Sin respuesta de la función de envío.')::text,
  'una PENDIENTE vencida queda FALLIDA');

-- ---------------------------------------------------------------------------
-- 7. Rechazo definitivo (422) y cancelación
-- ---------------------------------------------------------------------------
insert into public.notificacion (paciente_id, orden_id, tipo, destinatario, vence_at)
values (pg_temp.id('p_correo'), pg_temp.id('o_sin'), 'TURNO', 'ana.notif@ejemplo.test', now() + interval '1 day');
insert into t_n select 'rechazo', id from public.notificacion where orden_id = pg_temp.id('o_sin') and tipo = 'TURNO';
select app.despachar_notificaciones();
select pg_temp.responder(pg_temp.id('rechazo'), 422, '{"message":"El proveedor de correo respondió 422: Invalid `to` field."}');
select app.despachar_notificaciones();
select is((select row(estado, ultimo_error)::text from public.notificacion where id = pg_temp.id('rechazo')),
  row('FALLIDA', 'El proveedor de correo respondió 422: Invalid `to` field.')::text,
  'HTTP 422 → FALLIDA sin reintentos');

-- Paciente que se queda sin correo: se cancela lo pendiente.
set local role authenticated;
select pg_temp.como(2);
insert into t_n select 'o_otra', (public.crear_orden(pg_temp.id('p_correo'), array[pg_temp.id('s_eco')]) ->> 'orden_id')::bigint;
reset role;
select set_config('request.jwt.claims', '', true);
insert into t_n select 'cancelar', id from public.notificacion where orden_id = pg_temp.id('o_otra');
update public.paciente set correo = null where id = pg_temp.id('p_correo');
select app.despachar_notificaciones();
select is((select row(estado, ultimo_error, intentos)::text from public.notificacion where id = pg_temp.id('cancelar')),
  row('CANCELADA', 'El paciente ya no tiene correo.', 0)::text, 'paciente sin correo → CANCELADA sin enviarse');

-- ---------------------------------------------------------------------------
-- 8. Integridad, auditoría y tarea programada
-- ---------------------------------------------------------------------------
select throws_ok(format($$ insert into public.notificacion (paciente_id, orden_id, estudio_id, tipo, destinatario, vence_at)
                           values (%s, %s, %s, 'TURNO', 'x@ejemplo.test', now()) $$,
                         pg_temp.id('p_correo'), pg_temp.id('o_correo'), pg_temp.id('e_lab')),
  '23514', null, 'un TURNO no lleva estudio');
select throws_ok($$ delete from public.notificacion where id = $$ || pg_temp.id('turno'), '42501', null,
  'la cola no se borra');
select ok(exists (select 1 from public.audit_log where tabla = 'public.notificacion' and accion = 'UPDATE'
                    and registro_id = pg_temp.id('resultado')::text and usuario_id is null
                    and despues ->> 'estado' = 'ENVIADA'),
  'el despacho queda en audit_log como sistema');
select is((select count(*)::int from cron.job where jobname = 'enviar-notificaciones' and schedule = '*/2 * * * *'),
  1, 'pg_cron despacha cada 2 minutos');

select * from finish();
rollback;
