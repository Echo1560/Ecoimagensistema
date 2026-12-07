-- pgTAP — TITA-197: purga de autorizaciones de descuento vencidas o usadas y
-- permisos de pg_net (net.http_*) para anon y authenticated.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(25);

-- ---------------------------------------------------------------------------
-- Datos de prueba (ficticios)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-d000-0000000000c1', 'admin.purga@ejemplo.test'),
  ('00000000-0000-4000-d000-0000000000c2', 'recepcion.purga@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area) values
  ('00000000-0000-4000-d000-0000000000c1', 'Admin Purga Prueba', 'admin', null),
  ('00000000-0000-4000-d000-0000000000c2', 'Recepción Purga Prueba', 'recepcion', null);
insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono, direccion)
values ('PASAPORTE', 'PURGATEST1', 'Ana', 'Purga Ficticia', 'F', date '1991-06-06', '0990000020', 'Calle Ficticia 20');

create temp table t_ctx (clave text primary key, valor text);
grant select, insert, update on t_ctx to authenticated;

-- Cuatro autorizaciones: usada, vencida, vigente y "vence justo ahora".
-- La usada se consume con crear_orden, como en producción.
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-d000-0000000000c1","role":"authenticated"}';
insert into t_ctx values
  ('tok_usada',   (select public.autorizar_descuento(1, 'Convenio usado', '00000000-0000-4000-d000-0000000000c2') ->> 'autorizacion')),
  ('tok_vencida', (select public.autorizar_descuento(1, 'Convenio vencido', '00000000-0000-4000-d000-0000000000c2') ->> 'autorizacion')),
  ('tok_vigente', (select public.autorizar_descuento(1, 'Convenio vigente', '00000000-0000-4000-d000-0000000000c2') ->> 'autorizacion')),
  ('tok_limite',  (select public.autorizar_descuento(1, 'Convenio al límite', '00000000-0000-4000-d000-0000000000c2') ->> 'autorizacion'));

set local request.jwt.claims = '{"sub":"00000000-0000-4000-d000-0000000000c2","role":"authenticated"}';
insert into t_ctx values ('orden_usada', (
  select public.crear_orden(
    (select id from public.paciente where identificacion = 'PURGATEST1'),
    array[(select id from public.servicio where codigo = 'LAB-BH')],
    'ventanilla', null, null, (select valor::uuid from t_ctx where clave = 'tok_usada')) ->> 'orden_id'));
reset role;

-- id de cada autorización, por su token.
insert into t_ctx
select replace(c.clave, 'tok_', 'id_'), a.id::text
from t_ctx c
join app.autorizacion_descuento a on a.token_hash = extensions.digest(c.valor, 'sha256')
where c.clave like 'tok\_%';

-- Envejecer dos autorizaciones (como si hubieran pasado los 10 minutos).
update app.autorizacion_descuento
set created_at = now() - interval '2 hours', expira_at = now() - interval '110 minutes'
where id = (select valor::bigint from t_ctx where clave = 'id_vencida');
update app.autorizacion_descuento
set created_at = now() - interval '10 minutes', expira_at = now()
where id = (select valor::bigint from t_ctx where clave = 'id_limite');

create function pg_temp.id(p_clave text) returns bigint language sql as
  $$ select valor::bigint from t_ctx where clave = p_clave $$;

-- ---------------------------------------------------------------------------
-- Estructura y permisos de la purga
-- ---------------------------------------------------------------------------
select has_function('app', 'purgar_autorizaciones_descuento', array[]::text[], 'existe la función de purga');
select ok(not has_function_privilege('anon', 'app.purgar_autorizaciones_descuento()', 'execute'),
  'anon no ejecuta la purga');
select ok(not has_function_privilege('authenticated', 'app.purgar_autorizaciones_descuento()', 'execute'),
  'authenticated no ejecuta la purga');
select is((select count(*)::int from cron.job
           where jobname = 'purgar-autorizaciones-descuento' and schedule = '47 * * * *'
             and command = 'select app.purgar_autorizaciones_descuento()'),
  1, 'pg_cron purga las autorizaciones cada hora');
select hasnt_trigger('app', 'autorizacion_descuento', 'autorizacion_descuento_sin_delete',
  'ya no hay bloqueo de DELETE por sentencia');
select has_trigger('app', 'autorizacion_descuento', 'autorizacion_descuento_solo_purga',
  'hay bloqueo de DELETE por fila (solo vencidas o usadas)');

-- ---------------------------------------------------------------------------
-- Un token vigente no se borra; TRUNCATE sigue bloqueado
-- ---------------------------------------------------------------------------
select throws_ok(
  format('delete from app.autorizacion_descuento where id = %s', pg_temp.id('id_vigente')),
  '42501', 'No se puede eliminar una autorización de descuento vigente.',
  'ni postgres puede borrar una autorización vigente'
);
select throws_ok($$ truncate app.autorizacion_descuento $$, '42501', null, 'TRUNCATE sigue bloqueado');

-- ---------------------------------------------------------------------------
-- Purga: borra solo las vencidas o usadas
-- ---------------------------------------------------------------------------
select is(app.purgar_autorizaciones_descuento(), 3, 'la purga borra 3 autorizaciones (usada, vencida y la que vence ahora)');
select ok(not exists (select 1 from app.autorizacion_descuento where id = pg_temp.id('id_usada')),
  'la autorización usada se purgó');
select ok(not exists (select 1 from app.autorizacion_descuento where id = pg_temp.id('id_vencida')),
  'la autorización vencida se purgó');
select ok(not exists (select 1 from app.autorizacion_descuento where id = pg_temp.id('id_limite')),
  'la autorización que vence justo ahora se purgó');
select ok(exists (select 1 from app.autorizacion_descuento where id = pg_temp.id('id_vigente') and usada_at is null),
  'la autorización vigente sigue ahí');
select is(app.purgar_autorizaciones_descuento(), 0, 'una segunda purga no borra nada');

-- La orden conserva el descuento y quién lo autorizó.
select is(
  (select row(o.descuento, o.descuento_motivo, o.descuento_autorizado_por)::text
   from public.orden o where o.id = (select valor::bigint from t_ctx where clave = 'orden_usada')),
  row(1.00::numeric(12,2), 'Convenio usado', '00000000-0000-4000-d000-0000000000c1'::uuid)::text,
  'la orden conserva descuento, motivo y autorizador tras la purga'
);

-- El token vigente sigue sirviendo después de la purga.
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-d000-0000000000c2","role":"authenticated"}';
select is(
  (public.crear_orden(
    (select id from public.paciente where identificacion = 'PURGATEST1'),
    array[(select id from public.servicio where codigo = 'LAB-BH')],
    'ventanilla', null, null, (select valor::uuid from t_ctx where clave = 'tok_vigente')) ->> 'descuento')::numeric,
  1.00, 'la autorización vigente se puede usar después de la purga'
);
reset role;

-- ---------------------------------------------------------------------------
-- El historial sigue en la auditoría
-- ---------------------------------------------------------------------------
select is(
  (select array_agg(l.accion order by l.id) from public.audit_log l
   where l.tabla = 'app.autorizacion_descuento' and l.registro_id = pg_temp.id('id_usada')::text),
  array['INSERT', 'UPDATE', 'DELETE'],
  'la autorización usada deja INSERT, UPDATE (uso) y DELETE (purga) en la auditoría'
);
select is(
  (select array_agg(l.accion order by l.id) from public.audit_log l
   where l.tabla = 'app.autorizacion_descuento' and l.registro_id = pg_temp.id('id_vencida')::text
     and l.accion in ('INSERT', 'DELETE')),
  array['INSERT', 'DELETE'],
  'la autorización vencida deja INSERT y DELETE en la auditoría'
);
select is(
  (select l.antes ->> 'orden_id' from public.audit_log l
   where l.tabla = 'app.autorizacion_descuento' and l.registro_id = pg_temp.id('id_usada')::text
     and l.accion = 'DELETE'),
  (select valor from t_ctx where clave = 'orden_usada'),
  'el DELETE auditado guarda la fila completa (orden en que se usó)'
);
select ok(
  (select l.antes ? 'token_hash' and l.antes ->> 'motivo' = 'Convenio vencido' from public.audit_log l
   where l.tabla = 'app.autorizacion_descuento' and l.registro_id = pg_temp.id('id_vencida')::text
     and l.accion = 'DELETE'),
  'el DELETE auditado de la vencida guarda su motivo y hash'
);

-- ---------------------------------------------------------------------------
-- pg_net (net.http_*)
-- ---------------------------------------------------------------------------
-- Regla efectiva: ninguna función que anon o authenticated puedan ejecutar
-- (fuera de las de la propia extensión y de las de trigger, que no se pueden
-- llamar directamente) llama a net.* ni a la tarea que lo usa.
select is(
  (select coalesce(array_agg(p.oid::regprocedure::text order by 1), '{}')
   from pg_catalog.pg_proc p
   where p.pronamespace not in ('net'::regnamespace, 'pg_catalog'::regnamespace, 'information_schema'::regnamespace)
     and not exists (select 1 from pg_catalog.pg_depend d
                     where d.classid = 'pg_catalog.pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
     and p.prorettype not in ('trigger'::regtype, 'event_trigger'::regtype)
     and p.prosrc ~* '(\mnet\.|solicitar_limpieza_adjuntos)'
     and (has_function_privilege('anon', p.oid, 'execute')
          or has_function_privilege('authenticated', p.oid, 'execute'))),
  '{}'::text[],
  'anon/authenticated no ejecutan ninguna función que llame a net.*'
);
select ok(not has_function_privilege('authenticated', 'app.solicitar_limpieza_adjuntos()', 'execute')
          and not has_function_privilege('anon', 'app.solicitar_limpieza_adjuntos()', 'execute'),
  'anon/authenticated no ejecutan solicitar_limpieza_adjuntos');

-- REVOKE directo: solo comprobable si el rol que migró pudo hacerlo (dueño de
-- net.http_* o superusuario). En Supabase el dueño es supabase_admin y migra
-- postgres, así que se omite (ver la cabecera de la migración 20261205050000).
create function pg_temp.revocable(p_fn regprocedure) returns boolean language sql as $$
  select r.rolsuper or pg_catalog.pg_has_role(current_user, p.proowner, 'USAGE')
  from pg_catalog.pg_proc p, pg_catalog.pg_roles r
  where p.oid = p_fn and r.rolname = current_user
$$;
select case when pg_temp.revocable('net.http_post(text, jsonb, jsonb, jsonb, integer)')
  then ok(not has_function_privilege('anon', 'net.http_post(text, jsonb, jsonb, jsonb, integer)', 'execute')
          and not has_function_privilege('authenticated', 'net.http_post(text, jsonb, jsonb, jsonb, integer)', 'execute'),
          'anon/authenticated no ejecutan net.http_post')
  else skip('net.http_post lo concede supabase_admin; postgres no puede revocarlo', 1) end;
select case when pg_temp.revocable('net.http_get(text, jsonb, jsonb, integer)')
  then ok(not has_function_privilege('anon', 'net.http_get(text, jsonb, jsonb, integer)', 'execute')
          and not has_function_privilege('authenticated', 'net.http_get(text, jsonb, jsonb, integer)', 'execute'),
          'anon/authenticated no ejecutan net.http_get')
  else skip('net.http_get lo concede supabase_admin; postgres no puede revocarlo', 1) end;
select ok(has_function_privilege('postgres', 'net.http_post(text, jsonb, jsonb, jsonb, integer)', 'execute'),
  'postgres (rol de pg_cron) sigue ejecutando net.http_post');

select * from finish();
rollback;
