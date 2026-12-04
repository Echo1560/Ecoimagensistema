-- pgTAP — M1-07: adjunto de la orden externa (bucket privado, políticas de
-- Storage y trigger de public.orden). El tipo MIME y el tamaño los aplica el
-- servicio Storage a partir de la configuración del bucket; aquí se verifica esa
-- configuración y todo lo que se decide en la BD.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(27);

-- ---------------------------------------------------------------------------
-- Datos de prueba (ficticios)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-c000-0000000000a1', 'admin.adj@ejemplo.test'),
  ('00000000-0000-4000-c000-0000000000a2', 'recepcion.adj@ejemplo.test'),
  ('00000000-0000-4000-c000-0000000000a3', 'tecnico.adj@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area) values
  ('00000000-0000-4000-c000-0000000000a1', 'Admin Adjunto Prueba', 'admin', null),
  ('00000000-0000-4000-c000-0000000000a2', 'Recepción Adjunto Prueba', 'recepcion', null),
  ('00000000-0000-4000-c000-0000000000a3', 'Técnico Adjunto Prueba', 'tecnico', 'LAB');
insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono, direccion)
values ('PASAPORTE', 'ADJTEST01', 'Eva', 'Adjunto Ficticia', 'F', date '1992-02-02', '0990000009', 'Calle Ficticia 9');

-- Archivos ya subidos (para probar SELECT, UPDATE, DELETE y el trigger).
insert into storage.objects (bucket_id, name, owner_id) values
  ('adjuntos-orden', '00000000-0000-4000-c000-0000000000a2/11111111-1111-4111-8111-111111111111.pdf',
   '00000000-0000-4000-c000-0000000000a2'),
  ('adjuntos-orden', '00000000-0000-4000-c000-0000000000a1/22222222-2222-4222-8222-222222222222.pdf',
   '00000000-0000-4000-c000-0000000000a1');

-- Cuenta filas visibles; si el rol ni siquiera tiene privilegio, cuenta 0.
create function pg_temp.visibles() returns int language plpgsql as $$
begin
  return (select count(*)::int from storage.objects where bucket_id = 'adjuntos-orden');
exception when insufficient_privilege then
  return 0;
end $$;
grant execute on function pg_temp.visibles() to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Bucket: privado, 5 MB, solo PDF/JPG/PNG/WEBP (lo aplica Storage)
-- ---------------------------------------------------------------------------
select is((select public from storage.buckets where id = 'adjuntos-orden'), false, 'el bucket es privado');
select is((select file_size_limit from storage.buckets where id = 'adjuntos-orden'), 5242880::bigint,
  'el bucket rechaza archivos de más de 5 MB');
select is(
  (select array(select unnest(allowed_mime_types) order by 1) from storage.buckets where id = 'adjuntos-orden'),
  array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
  'el bucket solo admite PDF, JPG, PNG y WEBP (rechaza cualquier otro tipo MIME)'
);

-- ---------------------------------------------------------------------------
-- Formato de ruta
-- ---------------------------------------------------------------------------
select ok(app.adjunto_orden_ruta_valida('00000000-0000-4000-c000-0000000000a2/11111111-1111-4111-8111-111111111111.pdf'),
  'ruta <uid>/<uuid>.pdf válida');
select ok(app.adjunto_orden_ruta_valida('00000000-0000-4000-c000-0000000000a2/11111111-1111-4111-8111-111111111111.webp'),
  'ruta con extensión webp válida');
select ok(not app.adjunto_orden_ruta_valida('ordenes/externa-demo.pdf'), 'ruta con nombre libre inválida');
select ok(not app.adjunto_orden_ruta_valida('00000000-0000-4000-c000-0000000000a2/11111111-1111-4111-8111-111111111111.exe'),
  'extensión no permitida inválida');
select ok(not app.adjunto_orden_ruta_valida('00000000-0000-4000-c000-0000000000a2/../11111111-1111-4111-8111-111111111111.pdf'),
  'ruta con ../ inválida');
select ok(not app.adjunto_orden_ruta_valida(null), 'ruta NULL inválida');

-- ---------------------------------------------------------------------------
-- Políticas de Storage
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-c000-0000000000a2","role":"authenticated"}';

-- El bloqueo de DELETE por SQL es de la plataforma; por la API de Storage lo que
-- impide borrar o reemplazar es que no exista política para ello.
select is_empty(
  $$ select 1 from pg_policies
     where schemaname = 'storage' and tablename = 'objects' and cmd in ('UPDATE', 'DELETE', 'ALL') $$,
  'no hay políticas de UPDATE/DELETE sobre storage.objects'
);

select lives_ok(
  $$ insert into storage.objects (bucket_id, name, owner_id)
     values ('adjuntos-orden', '00000000-0000-4000-c000-0000000000a2/33333333-3333-4333-8333-333333333333.png',
             '00000000-0000-4000-c000-0000000000a2') $$,
  'recepción sube un archivo a su propia carpeta con ruta válida'
);
select throws_ok(
  $$ insert into storage.objects (bucket_id, name, owner_id)
     values ('adjuntos-orden', '00000000-0000-4000-c000-0000000000a1/44444444-4444-4444-8444-444444444444.pdf',
             '00000000-0000-4000-c000-0000000000a2') $$,
  '42501', null, 'recepción no sube a la carpeta de otro usuario'
);
select throws_ok(
  $$ insert into storage.objects (bucket_id, name, owner_id)
     values ('adjuntos-orden', 'ordenes/externa-demo.pdf', '00000000-0000-4000-c000-0000000000a2') $$,
  '42501', null, 'recepción no sube con un formato de ruta inválido'
);
select throws_ok(
  $$ insert into storage.objects (bucket_id, name, owner_id)
     values ('adjuntos-orden', '00000000-0000-4000-c000-0000000000a2/55555555-5555-4555-8555-555555555555.exe',
             '00000000-0000-4000-c000-0000000000a2') $$,
  '42501', null, 'recepción no sube una extensión no permitida'
);

select is(pg_temp.visibles(), 3, 'recepción ve los adjuntos (para URL firmada)');
select is_empty(
  $$ update storage.objects set name = name || 'x' where bucket_id = 'adjuntos-orden' returning 1 $$,
  'recepción no puede modificar adjuntos (sin política de UPDATE)'
);
select throws_ok(
  $$ delete from storage.objects where bucket_id = 'adjuntos-orden' $$,
  null::char(5), 'Direct deletion from storage tables is not allowed. Use the Storage API instead.',
  'recepción no puede borrar adjuntos por SQL'
);

set local request.jwt.claims = '{"sub":"00000000-0000-4000-c000-0000000000a1","role":"authenticated"}';
select is(pg_temp.visibles(), 3, 'admin ve los adjuntos');
select throws_ok(
  $$ delete from storage.objects where bucket_id = 'adjuntos-orden' $$,
  null::char(5), 'Direct deletion from storage tables is not allowed. Use the Storage API instead.',
  'ni el admin puede borrar adjuntos por SQL'
);

set local request.jwt.claims = '{"sub":"00000000-0000-4000-c000-0000000000a3","role":"authenticated"}';
select is(pg_temp.visibles(), 0, 'un técnico no ve ningún adjunto');
select throws_ok(
  $$ insert into storage.objects (bucket_id, name, owner_id)
     values ('adjuntos-orden', '00000000-0000-4000-c000-0000000000a3/77777777-7777-4777-8777-777777777777.pdf',
             '00000000-0000-4000-c000-0000000000a3') $$,
  '42501', null, 'un técnico no sube adjuntos'
);

reset request.jwt.claims;
set local role anon;
select is(pg_temp.visibles(), 0, 'anon no ve adjuntos');
select throws_ok(
  $$ insert into storage.objects (bucket_id, name)
     values ('adjuntos-orden', '00000000-0000-4000-c000-0000000000a2/88888888-8888-4888-8888-888888888888.pdf') $$,
  '42501', null, 'anon no sube adjuntos'
);
reset role;

-- ---------------------------------------------------------------------------
-- Trigger de public.orden
-- ---------------------------------------------------------------------------
create temp table t_adj (orden_id bigint);
grant insert, select on t_adj to authenticated;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-c000-0000000000a2","role":"authenticated"}';
insert into t_adj select (public.crear_orden(
  (select id from public.paciente where identificacion = 'ADJTEST01'),
  array[(select id from public.servicio where codigo = 'LAB-BH')], 'externa', 'Dr. Ficticio', null) ->> 'orden_id')::bigint;
reset role;

select throws_ok(
  $$ update public.orden set adjunto_orden = 'ordenes/externa-demo.pdf' where id = (select orden_id from t_adj) $$,
  '22023', 'El adjunto de la orden no es válido. Solo se admite un PDF o una imagen subida por el sistema.',
  'trigger: rechaza un formato de ruta inválido'
);
select throws_ok(
  $$ update public.orden set adjunto_orden = '00000000-0000-4000-c000-0000000000a2/99999999-9999-4999-8999-999999999999.pdf'
     where id = (select orden_id from t_adj) $$,
  '22023', 'El adjunto de la orden no existe. Vuelva a subir el archivo.',
  'trigger: rechaza una ruta que no existe en el bucket'
);
select throws_ok(
  $$ update public.orden set adjunto_orden = '00000000-0000-4000-c000-0000000000a2/11111111-1111-4111-8111-111111111111.gif'
     where id = (select orden_id from t_adj) $$,
  '22023', 'El adjunto de la orden no es válido. Solo se admite un PDF o una imagen subida por el sistema.',
  'trigger: rechaza una extensión no permitida'
);
select lives_ok(
  $$ update public.orden set adjunto_orden = '00000000-0000-4000-c000-0000000000a2/11111111-1111-4111-8111-111111111111.pdf'
     where id = (select orden_id from t_adj) $$,
  'trigger: acepta una ruta válida que existe en el bucket'
);

select * from finish();
rollback;
