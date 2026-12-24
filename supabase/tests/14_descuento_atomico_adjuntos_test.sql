-- pgTAP — TITA-194: descuento autorizado antes de crear la orden (atómico),
-- adjunto en la carpeta del usuario, extensión = tipo MIME y limpieza de
-- adjuntos huérfanos.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(46);

-- ---------------------------------------------------------------------------
-- Datos de prueba (ficticios)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-d000-0000000000b1', 'admin.desc@ejemplo.test'),
  ('00000000-0000-4000-d000-0000000000b2', 'recepcion.desc@ejemplo.test'),
  ('00000000-0000-4000-d000-0000000000b3', 'recepcion2.desc@ejemplo.test'),
  ('00000000-0000-4000-d000-0000000000b4', 'tecnico.desc@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area) values
  ('00000000-0000-4000-d000-0000000000b1', 'Admin Descuento Prueba', 'admin', null),
  ('00000000-0000-4000-d000-0000000000b2', 'Recepción Descuento Prueba', 'recepcion', null),
  ('00000000-0000-4000-d000-0000000000b3', 'Recepción Dos Prueba', 'recepcion', null),
  ('00000000-0000-4000-d000-0000000000b4', 'Técnico Descuento Prueba', 'tecnico', 'LAB');
insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono, direccion)
values ('PASAPORTE', 'DESCTEST01', 'Iris', 'Descuento Ficticia', 'F', date '1990-05-05', '0990000010', 'Calle Ficticia 10');

create temp table t_ctx (clave text primary key, valor text);
grant select, insert, update on t_ctx to authenticated, service_role;

-- Suma de todos los contadores (orden y turnos): si no cambia, no se consumió nada.
create function pg_temp.contadores() returns bigint language sql security definer as
  $$ select coalesce(sum(ultimo), 0)::bigint from app.contador $$;
create function pg_temp.ordenes() returns bigint language sql security definer as
  $$ select count(*) from public.orden $$;
grant execute on function pg_temp.contadores(), pg_temp.ordenes() to authenticated;

-- Crea una orden de LAB-BH (6.00) para el paciente de prueba.
create function pg_temp.crear(p_token uuid, p_adjunto text default null) returns jsonb language sql as $$
  select public.crear_orden(
    (select id from public.paciente where identificacion = 'DESCTEST01'),
    array[(select id from public.servicio where codigo = 'LAB-BH')],
    'externa', null, p_adjunto, p_token)
$$;
grant execute on function pg_temp.crear(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Estructura y permisos
-- ---------------------------------------------------------------------------
select has_function('public', 'crear_orden', array['bigint', 'bigint[]', 'text', 'text', 'text', 'uuid', 'bigint'],
  'crear_orden acepta la autorización de descuento');
select hasnt_function('public', 'crear_orden', array['bigint', 'bigint[]', 'text', 'text', 'text'],
  'ya no existe la firma de 5 parámetros (no hay dos crear_orden)');
select has_function('public', 'autorizar_descuento', array['numeric', 'text', 'uuid'], 'existe autorizar_descuento');
select has_table('app', 'autorizacion_descuento', 'existe app.autorizacion_descuento');
select hasnt_column('app', 'autorizacion_descuento', 'token', 'el token no se guarda en claro');
select ok(not has_function_privilege('anon', 'public.autorizar_descuento(numeric, text, uuid)', 'execute'),
  'anon no ejecuta autorizar_descuento');
select ok(not has_function_privilege('authenticated', 'public.adjuntos_orden_huerfanos(interval, int)', 'execute'),
  'un usuario no lista adjuntos huérfanos (solo service_role)');
select ok(has_function_privilege('service_role', 'public.adjuntos_orden_huerfanos(interval, int)', 'execute'),
  'service_role lista adjuntos huérfanos');

-- ---------------------------------------------------------------------------
-- autorizar_descuento: solo admin, datos válidos
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-d000-0000000000b2","role":"authenticated"}';
select throws_ok(
  $$ select public.autorizar_descuento(2, 'Convenio', '00000000-0000-4000-d000-0000000000b2') $$,
  '42501', 'No tiene permisos para realizar esta operación.', 'recepción no puede autorizar descuentos'
);
select throws_ok($$ select count(*) from app.autorizacion_descuento $$, '42501', null,
  'recepción no lee las autorizaciones');

set local request.jwt.claims = '{"sub":"00000000-0000-4000-d000-0000000000b1","role":"authenticated"}';
select throws_ok(
  $$ select public.autorizar_descuento(0, 'Convenio', '00000000-0000-4000-d000-0000000000b2') $$,
  '22023', null, 'descuento 0 rechazado'
);
select throws_ok(
  $$ select public.autorizar_descuento(1.005, 'Convenio', '00000000-0000-4000-d000-0000000000b2') $$,
  '22023', null, 'descuento con más de 2 decimales rechazado'
);
select throws_ok(
  $$ select public.autorizar_descuento(2, '   ', '00000000-0000-4000-d000-0000000000b2') $$,
  '22023', 'Indique el motivo del descuento.', 'descuento sin motivo rechazado'
);
select throws_ok(
  $$ select public.autorizar_descuento(2, 'Convenio', '00000000-0000-4000-d000-0000000000b4') $$,
  '22023', 'El usuario que cobra la orden no es válido.', 'no se autoriza para un técnico'
);

insert into t_ctx values
  ('ok',      public.autorizar_descuento(2, '  Paciente   de convenio ', '00000000-0000-4000-d000-0000000000b2') ->> 'autorizacion'),
  ('grande',  public.autorizar_descuento(10, 'Mayor que el subtotal', '00000000-0000-4000-d000-0000000000b2') ->> 'autorizacion'),
  ('vencida', public.autorizar_descuento(1, 'Se vence', '00000000-0000-4000-d000-0000000000b2') ->> 'autorizacion');
select is((select count(*)::int from t_ctx where valor ~ '^[0-9a-f-]{36}$'), 3, 'admin obtiene tokens de autorización');
reset role;

select is(
  (select count(*)::int from app.autorizacion_descuento a join t_ctx c
     on a.token_hash = extensions.digest(c.valor, 'sha256')),
  3, 'solo se guarda el SHA-256 de cada token'
);
select is(
  (select motivo from app.autorizacion_descuento a join t_ctx c
     on a.token_hash = extensions.digest(c.valor, 'sha256') where c.clave = 'ok'),
  'Paciente de convenio', 'el motivo se normaliza'
);
-- Vencer una de las autorizaciones.
update app.autorizacion_descuento a
set created_at = now() - interval '1 hour', expira_at = now() - interval '1 minute'
from t_ctx c where c.clave = 'vencida' and a.token_hash = extensions.digest(c.valor, 'sha256');

insert into t_ctx values ('contadores', pg_temp.contadores()::text), ('ordenes', pg_temp.ordenes()::text);

-- ---------------------------------------------------------------------------
-- crear_orden con autorización inválida: no crea nada ni avanza contadores
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-d000-0000000000b2","role":"authenticated"}';
select throws_ok(
  $$ select pg_temp.crear('5f0c7a3e-1111-4111-8111-000000000000') $$,
  'P0001', 'La autorización del descuento no es válida o ya venció. Pida al Administrador que la autorice de nuevo.',
  'token inexistente (clave de Admin incorrecta) rechazado'
);
select throws_ok(
  $$ select pg_temp.crear((select valor::uuid from t_ctx where clave = 'vencida')) $$,
  'P0001', null, 'autorización vencida rechazada'
);
select throws_ok(
  $$ select pg_temp.crear((select valor::uuid from t_ctx where clave = 'grande')) $$,
  '22023', 'El descuento no puede ser mayor que el subtotal de la orden.', 'descuento mayor que el subtotal rechazado'
);

set local request.jwt.claims = '{"sub":"00000000-0000-4000-d000-0000000000b3","role":"authenticated"}';
select throws_ok(
  $$ select pg_temp.crear((select valor::uuid from t_ctx where clave = 'ok')) $$,
  'P0001', null, 'otro cajero no puede usar una autorización que no es suya'
);

select is(pg_temp.ordenes(), (select valor::bigint from t_ctx where clave = 'ordenes'),
  'con autorizaciones inválidas no se creó ninguna orden');
select is(pg_temp.contadores(), (select valor::bigint from t_ctx where clave = 'contadores'),
  'con autorizaciones inválidas no avanzó ningún contador (orden ni turnos)');

-- ---------------------------------------------------------------------------
-- crear_orden con autorización válida: orden con descuento en la misma transacción
-- ---------------------------------------------------------------------------
set local request.jwt.claims = '{"sub":"00000000-0000-4000-d000-0000000000b2","role":"authenticated"}';
insert into t_ctx values ('orden', pg_temp.crear((select valor::uuid from t_ctx where clave = 'ok'))::text);
reset role;

select is((select (valor::jsonb ->> 'descuento')::numeric from t_ctx where clave = 'orden'), 2.00, 'devuelve el descuento');
select is((select (valor::jsonb ->> 'total')::numeric from t_ctx where clave = 'orden'), 4.00, 'devuelve el total con descuento');
select results_eq(
  $$ select descuento, descuento_motivo, descuento_autorizado_por, total, estado_pago
     from public.orden where id = (select (valor::jsonb ->> 'orden_id')::bigint from t_ctx where clave = 'orden') $$,
  $$ values (2.00::numeric(12,2), 'Paciente de convenio'::text, '00000000-0000-4000-d000-0000000000b1'::uuid,
             4.00::numeric(12,2), 'PENDIENTE'::text) $$,
  'la orden nace con el descuento, el motivo y el Admin como autorizador'
);
select ok(
  (select a.usada_at is not null and a.orden_id = (select (valor::jsonb ->> 'orden_id')::bigint from t_ctx where clave = 'orden')
   from app.autorizacion_descuento a join t_ctx c on a.token_hash = extensions.digest(c.valor, 'sha256')
   where c.clave = 'ok'),
  'la autorización queda usada y ligada a la orden'
);

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-d000-0000000000b2","role":"authenticated"}';
select throws_ok(
  $$ select pg_temp.crear((select valor::uuid from t_ctx where clave = 'ok')) $$,
  'P0001', null, 'una autorización no se usa dos veces'
);
select lives_ok($$ select pg_temp.crear(null) $$, 'sin autorización la orden se crea sin descuento, como antes');
reset role;

-- ---------------------------------------------------------------------------
-- Adjunto: carpeta del usuario que crea la orden
-- ---------------------------------------------------------------------------
insert into storage.objects (bucket_id, name, owner_id, metadata) values
  ('adjuntos-orden', '00000000-0000-4000-d000-0000000000b1/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.pdf',
   '00000000-0000-4000-d000-0000000000b1', '{"mimetype":"application/pdf"}'),
  ('adjuntos-orden', '00000000-0000-4000-d000-0000000000b2/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.pdf',
   '00000000-0000-4000-d000-0000000000b2', '{"mimetype":"application/pdf"}');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-d000-0000000000b2","role":"authenticated"}';
select throws_ok(
  $$ select pg_temp.crear(null, '00000000-0000-4000-d000-0000000000b1/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.pdf') $$,
  '22023', 'El adjunto de la orden no es válido. Debe subirlo el mismo usuario que crea la orden.',
  'un adjunto en la carpeta de otro usuario se rechaza'
);
select lives_ok(
  $$ select pg_temp.crear(null, '00000000-0000-4000-d000-0000000000b2/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.pdf') $$,
  'un adjunto en la carpeta propia se acepta'
);
reset role;

-- ---------------------------------------------------------------------------
-- Extensión = tipo MIME
-- ---------------------------------------------------------------------------
select ok(app.adjunto_orden_mime_coincide('u/x.pdf', 'application/pdf') and app.adjunto_orden_mime_coincide('u/x.JPG', 'image/jpeg')
          and app.adjunto_orden_mime_coincide('u/x.jpeg', 'image/jpeg') and app.adjunto_orden_mime_coincide('u/x.webp', 'image/webp'),
  'extensiones con su tipo MIME coinciden');
select ok(not app.adjunto_orden_mime_coincide('u/x.pdf', 'image/png') and not app.adjunto_orden_mime_coincide('u/x.png', 'application/pdf')
          and not app.adjunto_orden_mime_coincide('u/x.pdf', null),
  'extensión y tipo MIME distintos (o sin tipo) no coinciden');

-- La API de Storage inserta la fila final como service_role con metadata.mimetype.
set local role service_role;
select throws_ok(
  $$ insert into storage.objects (bucket_id, name, owner_id, metadata)
     values ('adjuntos-orden', '00000000-0000-4000-d000-0000000000b2/cccccccc-cccc-4ccc-8ccc-cccccccccccc.pdf',
             '00000000-0000-4000-d000-0000000000b2', '{"mimetype":"image/png"}') $$,
  '22023', 'El tipo del archivo no coincide con su extensión. Suba un PDF o una imagen JPG, PNG o WEBP.',
  'subida rechazada: .pdf con tipo de imagen'
);
select throws_ok(
  $$ insert into storage.objects (bucket_id, name, owner_id, metadata)
     values ('adjuntos-orden', '00000000-0000-4000-d000-0000000000b2/dddddddd-dddd-4ddd-8ddd-dddddddddddd.png',
             '00000000-0000-4000-d000-0000000000b2', '{"mimetype":"application/pdf"}') $$,
  '22023', null, 'subida rechazada: imagen con tipo PDF'
);
select lives_ok(
  $$ insert into storage.objects (bucket_id, name, owner_id, metadata)
     values ('adjuntos-orden', '00000000-0000-4000-d000-0000000000b2/eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee.png',
             '00000000-0000-4000-d000-0000000000b2', '{"mimetype":"image/png"}') $$,
  'subida aceptada: .png con image/png'
);
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-d000-0000000000b2","role":"authenticated"}';
select throws_ok(
  $$ insert into storage.objects (bucket_id, name, owner_id, metadata)
     values ('adjuntos-orden', '00000000-0000-4000-d000-0000000000b2/ffffffff-ffff-4fff-8fff-ffffffffffff.webp',
             '00000000-0000-4000-d000-0000000000b2', '{"mimetype":"application/pdf"}') $$,
  '22023', null, 'un usuario tampoco sube un archivo con extensión y tipo distintos'
);
reset role;
select ok(
  (select with_check from pg_policies
   where schemaname = 'storage' and tablename = 'objects' and policyname = 'adjuntos_orden_insert')
  like '%adjunto_orden_mime_coincide%',
  'la política INSERT también cruza la extensión con metadata->>mimetype'
);

-- ---------------------------------------------------------------------------
-- Adjuntos huérfanos
-- ---------------------------------------------------------------------------
insert into storage.objects (bucket_id, name, owner_id, metadata, created_at) values
  ('adjuntos-orden', '00000000-0000-4000-d000-0000000000b2/10000000-0000-4000-8000-000000000001.pdf',
   '00000000-0000-4000-d000-0000000000b2', '{"mimetype":"application/pdf"}', now() - interval '48 hours'),
  ('adjuntos-orden', '00000000-0000-4000-d000-0000000000b2/10000000-0000-4000-8000-000000000002.pdf',
   '00000000-0000-4000-d000-0000000000b2', '{"mimetype":"application/pdf"}', now() - interval '2 hours'),
  ('adjuntos-orden', '00000000-0000-4000-d000-0000000000b2/10000000-0000-4000-8000-000000000003.pdf',
   '00000000-0000-4000-d000-0000000000b2', '{"mimetype":"application/pdf"}', now() - interval '48 hours');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-d000-0000000000b2","role":"authenticated"}';
select lives_ok(
  $$ select pg_temp.crear(null, '00000000-0000-4000-d000-0000000000b2/10000000-0000-4000-8000-000000000003.pdf') $$,
  'una orden usa el adjunto antiguo 3'
);
reset role;
-- Los objetos de arriba (bbbb y eeee) son de ahora: no son huérfanos todavía.

set local role service_role;
select results_eq(
  $$ select n from public.adjuntos_orden_huerfanos(interval '24 hours') n
     where n like '00000000-0000-4000-d000-%' $$,
  $$ values ('00000000-0000-4000-d000-0000000000b2/10000000-0000-4000-8000-000000000001.pdf'::text) $$,
  'huérfanos: solo los objetos sin orden y más antiguos que el umbral'
);
select results_eq(
  $$ select n from public.adjuntos_orden_huerfanos(interval '1 hour') n
     where n like '00000000-0000-4000-d000-%' order by n $$,
  $$ values ('00000000-0000-4000-d000-0000000000b2/10000000-0000-4000-8000-000000000001.pdf'::text),
            ('00000000-0000-4000-d000-0000000000b2/10000000-0000-4000-8000-000000000002.pdf'::text) $$,
  'huérfanos: con un umbral menor entra también el de 2 horas'
);
select results_eq(
  $$ select count(*)::int from public.adjuntos_orden_huerfanos(interval '1 second') n
     where n like '00000000-0000-4000-d000-%' $$,
  $$ values (2) $$,
  'huérfanos: el umbral mínimo es 1 hora (los recién subidos nunca se listan)'
);
reset role;

-- El borrado (lo hace la API de Storage) no puede tocar un adjunto en uso.
select set_config('storage.allow_delete_query', 'true', true);
select throws_ok(
  $$ delete from storage.objects
     where bucket_id = 'adjuntos-orden'
       and name = '00000000-0000-4000-d000-0000000000b2/10000000-0000-4000-8000-000000000003.pdf' $$,
  'P0001', 'El adjunto pertenece a una orden y no se puede borrar.',
  'no se borra un adjunto que una orden referencia'
);
select lives_ok(
  $$ delete from storage.objects
     where bucket_id = 'adjuntos-orden'
       and name = '00000000-0000-4000-d000-0000000000b2/10000000-0000-4000-8000-000000000001.pdf' $$,
  'un huérfano sí se puede borrar'
);
select set_config('storage.allow_delete_query', 'false', true);

-- Programación
select is((select count(*)::int from cron.job where jobname = 'limpiar-adjuntos-huerfanos' and schedule = '17 * * * *'),
  1, 'pg_cron programa la limpieza cada hora');
select ok(app.solicitar_limpieza_adjuntos() is null or exists (
            select 1 from vault.decrypted_secrets where name = 'limpieza_adjuntos_url'),
  'sin secretos en Vault la tarea no hace nada');

select * from finish();
rollback;
