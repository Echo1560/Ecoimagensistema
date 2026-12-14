-- pgTAP — TITA-212 (follow-ups de M6-01): endurecimiento de la outbox.
--   * Orden anulada: su notificación no se envía y queda CANCELADA.
--   * Notificación vencida sin haberse intentado: no se envía y queda FALLIDA.
--   * Correo no configurado en la Edge Function (503 + CORREO_NO_CONFIGURADO):
--     NO_CONFIGURADA sin gastar el intento, sin reintentos y con una sola
--     entrada de auditoría; app.reanudar_notificaciones_no_configuradas() la
--     devuelve a PENDIENTE (o FALLIDA si venció).
-- Las respuestas de pg_net se simulan insertando en net._http_response.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(24);

-- ---------------------------------------------------------------------------
-- Datos de prueba (ficticios)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-a812-000000000001', 'admin.notif212@ejemplo.test'),
  ('00000000-0000-4000-a812-000000000002', 'recepcion.notif212@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area, registro_profesional, activo) values
  ('00000000-0000-4000-a812-000000000001', 'Admin TITA-212 Prueba', 'admin', null, null, true),
  ('00000000-0000-4000-a812-000000000002', 'Recepción TITA-212 Prueba', 'recepcion', null, null, true);
insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono, correo) values
  ('PASAPORTE', 'NOTIF212A', 'Eva', 'Endurecer Ficticia', 'F', date '1991-02-03', '0990002121', 'eva.notif212@ejemplo.test');
insert into public.servicio (codigo, nombre, area, precio, tiempo_entrega, horas_estimadas) values
  ('TEST-NOTIF212', 'Ecografía de prueba TITA-212', 'ECO', 20.00, 'RUTINA', 2);

create temp table t_n (n text primary key, id bigint) on commit drop;
grant select, insert on t_n to authenticated;
create function pg_temp.id(p_n text) returns bigint language sql as $$ select id from t_n where n = p_n $$;
grant execute on function pg_temp.id(text) to authenticated;
create function pg_temp.como(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims',
    format('{"sub":"00000000-0000-4000-a812-00000000000%s","role":"authenticated"}', p_n), true) $$;
grant execute on function pg_temp.como(int) to authenticated;
insert into t_n select 'p', id from public.paciente where identificacion = 'NOTIF212A';
insert into t_n select 's', id from public.servicio where codigo = 'TEST-NOTIF212';

create function pg_temp.responder(p_notificacion bigint, p_estado int, p_contenido text) returns void
language sql as $$
  insert into net._http_response (id, status_code, content, timed_out, error_msg, created)
  select n.solicitud_id, p_estado, p_contenido, false, null, now()
  from public.notificacion n where n.id = p_notificacion $$;
create function pg_temp.n(p_nombre text) returns public.notificacion language sql as $$
  select * from public.notificacion where id = pg_temp.id(p_nombre) $$;
-- Peticiones de pg_net hechas para una notificación (por el id del body).
create function pg_temp.peticiones(p_notificacion bigint) returns int language sql as $$
  select count(*)::int from net.http_request_queue q
  where (convert_from(q.body, 'UTF8')::jsonb ->> 'id')::bigint = p_notificacion $$;
create function pg_temp.auditorias(p_notificacion bigint, p_estado text) returns int language sql as $$
  select count(*)::int from public.audit_log
  where tabla = 'public.notificacion' and accion = 'UPDATE'
    and registro_id = p_notificacion::text and despues ->> 'estado' = p_estado
    and antes ->> 'estado' is distinct from p_estado $$;
create function pg_temp.auditorias_total(p_notificacion bigint) returns int language sql as $$
  select count(*)::int from public.audit_log
  where tabla = 'public.notificacion' and registro_id = p_notificacion::text $$;

-- Tres órdenes del mismo paciente, creadas por Recepción: cada una encola un TURNO.
set local role authenticated;
select pg_temp.como(2);
insert into t_n select 'o_anulada', (public.crear_orden(pg_temp.id('p'), array[pg_temp.id('s')]) ->> 'orden_id')::bigint;
insert into t_n select 'o_vencida', (public.crear_orden(pg_temp.id('p'), array[pg_temp.id('s')]) ->> 'orden_id')::bigint;
insert into t_n select 'o_sin_correo', (public.crear_orden(pg_temp.id('p'), array[pg_temp.id('s')]) ->> 'orden_id')::bigint;
reset role;
insert into t_n select 'anulada', id from public.notificacion where orden_id = pg_temp.id('o_anulada') and tipo = 'TURNO';
insert into t_n select 'vencida', id from public.notificacion where orden_id = pg_temp.id('o_vencida') and tipo = 'TURNO';
insert into t_n select 'sin_correo', id from public.notificacion where orden_id = pg_temp.id('o_sin_correo') and tipo = 'TURNO';

-- Anular la primera orden (admin) y vencer la segunda antes de su primer intento.
set local role authenticated;
select pg_temp.como(1);
select public.anular_orden(pg_temp.id('o_anulada'), 'Paciente desistió (prueba TITA-212)');
reset role;
select set_config('request.jwt.claims', '', true);
update public.notificacion set vence_at = now() - interval '1 second' where id = pg_temp.id('vencida');

-- Configuración de Vault: el despachador sí envía.
select vault.create_secret('http://kong:8000/functions/v1/enviar-notificaciones', 'notificaciones_url');
select vault.create_secret(repeat('s', 40), 'notificaciones_secreto');

select is(app.despachar_notificaciones() - 'enviadas' - 'reintentos' - 'no_configuradas',
  '{"canceladas":1,"fallidas":1,"solicitadas":1}'::jsonb,
  'la pasada cancela la anulada, vence la vencida y solo solicita la vigente');

-- ---------------------------------------------------------------------------
-- 1. Orden anulada
-- ---------------------------------------------------------------------------
select is((select row(estado, intentos, ultimo_error, enviada_at is null)::text from public.notificacion where id = pg_temp.id('anulada')),
  row('CANCELADA', 0, 'La orden fue anulada.', true)::text,
  'orden anulada → CANCELADA, sin intentos ni envío');
select is(pg_temp.peticiones(pg_temp.id('anulada')), 0, 'la notificación de una orden anulada no llega a la función');
select is(app.despachar_notificaciones() ->> 'solicitadas', '0', 'una CANCELADA no se vuelve a solicitar');
select is((pg_temp.n('anulada')).estado, 'CANCELADA', 'CANCELADA es definitiva');

-- ---------------------------------------------------------------------------
-- 2. Notificación vencida sin haberse intentado
-- ---------------------------------------------------------------------------
select is((select row(estado, intentos, ultimo_error, enviada_at is null)::text from public.notificacion where id = pg_temp.id('vencida')),
  row('FALLIDA', 0, 'Venció sin poder enviarse.', true)::text,
  'vencida → FALLIDA, sin intentos y con el motivo');
select is(pg_temp.peticiones(pg_temp.id('vencida')), 0, 'una notificación vencida no llega a la función');

-- ---------------------------------------------------------------------------
-- 3. Correo no configurado en la Edge Function
-- ---------------------------------------------------------------------------
select is((select row(estado, intentos)::text from public.notificacion where id = pg_temp.id('sin_correo')),
  row('ENVIANDO', 1)::text, 'la vigente sale con su primer intento');
select pg_temp.responder(pg_temp.id('sin_correo'), 503,
  '{"codigo":"CORREO_NO_CONFIGURADO","message":"El correo no está configurado (CORREO_API_KEY / CORREO_REMITENTE ausentes o no válidos)."}');
select is(app.despachar_notificaciones() - 'canceladas' - 'fallidas',
  '{"enviadas":0,"reintentos":0,"no_configuradas":1,"solicitadas":0}'::jsonb,
  'el resumen la cuenta como no configurada, no como reintento');
select is((select row(estado, intentos, solicitud_id is null, ultimo_error)::text from public.notificacion where id = pg_temp.id('sin_correo')),
  row('NO_CONFIGURADA', 0, true, 'El correo no está configurado (CORREO_API_KEY / CORREO_REMITENTE ausentes o no válidos).')::text,
  '503 + CORREO_NO_CONFIGURADO → NO_CONFIGURADA, el intento no se gasta y el error lo explica');
select is(pg_temp.auditorias(pg_temp.id('sin_correo'), 'NO_CONFIGURADA'), 1,
  'una sola entrada de auditoría al pasar a NO_CONFIGURADA');

-- No se reintenta sola, aunque pasen las horas.
update public.notificacion set proximo_intento_at = now() - interval '2 hours' where id = pg_temp.id('sin_correo');
insert into t_n values ('auditorias_antes', pg_temp.auditorias_total(pg_temp.id('sin_correo')));
select is(app.despachar_notificaciones() ->> 'solicitadas', '0', 'una NO_CONFIGURADA no se reintenta');
select app.despachar_notificaciones();
select is((select row(estado, intentos)::text from public.notificacion where id = pg_temp.id('sin_correo')),
  row('NO_CONFIGURADA', 0)::text, 'sigue NO_CONFIGURADA, sin intentos');
select is(pg_temp.peticiones(pg_temp.id('sin_correo')), 1, 'solo hubo una petición a la función');
select is(pg_temp.auditorias_total(pg_temp.id('sin_correo'))::bigint, pg_temp.id('auditorias_antes'),
  'las pasadas siguientes no agregan auditoría');

-- Un 503 sin el código (proveedor caído) se sigue reintentando como antes.
set local role authenticated;
select pg_temp.como(2);
insert into t_n select 'o_caido', (public.crear_orden(pg_temp.id('p'), array[pg_temp.id('s')]) ->> 'orden_id')::bigint;
reset role;
select set_config('request.jwt.claims', '', true);
insert into t_n select 'caido', id from public.notificacion where orden_id = pg_temp.id('o_caido') and tipo = 'TURNO';
select app.despachar_notificaciones();
select pg_temp.responder(pg_temp.id('caido'), 503, '{"message":"No se pudo conectar con el proveedor de correo."}');
select app.despachar_notificaciones();
select is((select row(estado, intentos)::text from public.notificacion where id = pg_temp.id('caido')),
  row('PENDIENTE', 1)::text, 'un 503 sin CORREO_NO_CONFIGURADO sigue siendo un reintento');

-- Un JSON con otro código o un cuerpo que no es JSON tampoco aparca.
select is(app.codigo_respuesta('no es json'), null, 'codigo_respuesta tolera un cuerpo que no es JSON');
select is(app.codigo_respuesta('{"message":"x"}'), null, 'sin "codigo" devuelve NULL');

-- ---------------------------------------------------------------------------
-- 4. Reanudar después de configurar el correo
-- ---------------------------------------------------------------------------
-- Una segunda NO_CONFIGURADA ya vencida (forzada) para probar las dos ramas.
update public.notificacion
set estado = 'NO_CONFIGURADA', solicitud_id = null, ultimo_error = 'El correo no está configurado.',
    vence_at = now() - interval '1 second'
where id = pg_temp.id('caido');

select ok(not has_function_privilege('authenticated', 'app.reanudar_notificaciones_no_configuradas()', 'execute')
          and not has_function_privilege('anon', 'app.reanudar_notificaciones_no_configuradas()', 'execute'),
  'anon/authenticated no pueden reanudar');
select is(app.reanudar_notificaciones_no_configuradas(), '{"reanudadas":1,"vencidas":1}'::jsonb,
  'reanudar devuelve la vigente a PENDIENTE y vence la vencida');
select is((select row(estado, intentos, ultimo_error)::text from public.notificacion where id = pg_temp.id('sin_correo')),
  row('PENDIENTE', 0, null::text)::text, 'la vigente queda PENDIENTE, lista para su primer intento');
select is((select row(estado, ultimo_error)::text from public.notificacion where id = pg_temp.id('caido')),
  row('FALLIDA', 'Venció sin poder enviarse. Último error: El correo no está configurado.')::text,
  'la vencida queda FALLIDA con el motivo');
select is(app.despachar_notificaciones() ->> 'solicitadas', '1', 'la reanudada sale en la siguiente pasada');
select pg_temp.responder(pg_temp.id('sin_correo'), 200, '{"enviada":true,"id_proveedor":"x"}');
select app.despachar_notificaciones();
select is((select row(estado, intentos)::text from public.notificacion where id = pg_temp.id('sin_correo')),
  row('ENVIADA', 1)::text, 'con el correo configurado se envía en su primer intento');

select * from finish();
rollback;
