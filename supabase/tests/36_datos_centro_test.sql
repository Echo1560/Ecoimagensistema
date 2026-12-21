-- pgTAP — TITA-241: datos del centro y membrete. Una sola fila; la leen todos
-- los roles (y anon por la RPC pública); la editan SOLO admin y dueño con
-- public.actualizar_datos_centro. Logo en el bucket público `centro`, solo PNG.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(38);

insert into auth.users (id, email) values
  ('00000000-0000-4000-d241-000000000001', 'admin.t241@ejemplo.test'),
  ('00000000-0000-4000-d241-000000000002', 'dueno.t241@ejemplo.test'),
  ('00000000-0000-4000-d241-000000000003', 'recepcion.t241@ejemplo.test'),
  ('00000000-0000-4000-d241-000000000004', 'tecnico.t241@ejemplo.test'),
  ('00000000-0000-4000-d241-000000000005', 'inactivo.t241@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area, activo) values
  ('00000000-0000-4000-d241-000000000001', 'Admin T241 Prueba', 'admin', null, true),
  ('00000000-0000-4000-d241-000000000002', 'Dueño T241 Prueba', 'dueno', null, true),
  ('00000000-0000-4000-d241-000000000003', 'Recepción T241 Prueba', 'recepcion', null, true),
  ('00000000-0000-4000-d241-000000000004', 'Técnico T241 Prueba', 'tecnico', 'ECO', true),
  ('00000000-0000-4000-d241-000000000005', 'Inactivo T241 Prueba', 'admin', null, false);

create function pg_temp.como(p_uid text) returns void language sql
as $$ select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p_uid), true) $$;

-- ---------------------------------------------------------------------------
-- Estructura y valores iniciales
-- ---------------------------------------------------------------------------
select ok((select relrowsecurity from pg_class where oid = 'public.datos_centro'::regclass), 'datos_centro tiene RLS');
select is((select count(*)::int from public.datos_centro), 1, 'hay una sola fila');
select is((select nombre_comercial from public.datos_centro), 'Ecoimagen Rocafuerte',
  'el nombre inicial es el que se imprime hoy');
select ok((select razon_social is null and ruc is null and direccion is null and telefonos is null
                  and correo is null and logo_ruta is null and logo_mono_ruta is null
           from public.datos_centro),
  'el resto arranca vacío: los impresos no cambian hasta editar');
select throws_ok($$ insert into public.datos_centro (id, nombre_comercial) values (2, 'Otro centro') $$,
  '23514', null, 'no se agrega una segunda fila');
select throws_ok($$ delete from public.datos_centro $$, '42501', null, 'la fila no se borra');
select ok(not has_table_privilege('authenticated', 'public.datos_centro', 'insert, update, delete'),
  'authenticated solo tiene SELECT sobre la tabla');
select ok(not has_function_privilege('anon', 'public.actualizar_datos_centro(text, text, text, text, text, text, text)', 'execute'),
  'anon no edita');

-- Bucket
select ok((select public from storage.buckets where id = 'centro'), 'el bucket centro es público');
select is((select file_size_limit from storage.buckets where id = 'centro'), 524288::bigint, 'logo de hasta 512 KB');
select is((select allowed_mime_types from storage.buckets where id = 'centro'), array['image/png'],
  'el bucket solo acepta PNG (un SVG nunca se guarda tal cual)');
select is_empty(
  $$ select 1 from pg_policies
     where schemaname = 'storage' and tablename = 'objects'
       and cmd in ('UPDATE', 'DELETE', 'ALL') and policyname like 'centro%' $$,
  'el bucket centro no tiene políticas de UPDATE ni DELETE'
);

-- ---------------------------------------------------------------------------
-- Lectura: todos los roles; anon por la RPC
-- ---------------------------------------------------------------------------
set local role anon;
select is(public.datos_centro() ->> 'nombre_comercial', 'Ecoimagen Rocafuerte', 'anon lee el membrete por la RPC');
select throws_ok($$ select * from public.datos_centro $$, '42501', null, 'anon no lee la tabla');
reset role;

set local role authenticated;
select pg_temp.como('00000000-0000-4000-d241-000000000003');
select is((select count(*)::int from public.datos_centro), 1, 'recepción lee los datos');
select pg_temp.como('00000000-0000-4000-d241-000000000004');
select is((select count(*)::int from public.datos_centro), 1, 'el técnico lee los datos');
select pg_temp.como('00000000-0000-4000-d241-000000000005');
select is((select count(*)::int from public.datos_centro), 0, 'un usuario inactivo no lee la tabla');

-- ---------------------------------------------------------------------------
-- Edición: solo admin y dueño
-- ---------------------------------------------------------------------------
select pg_temp.como('00000000-0000-4000-d241-000000000003');
select throws_ok($$ select public.actualizar_datos_centro('Centro Recepción') $$,
  '42501', null, 'recepción no edita');
select throws_ok($$ update public.datos_centro set nombre_comercial = 'X' $$,
  '42501', null, 'recepción no edita la tabla directamente');
select pg_temp.como('00000000-0000-4000-d241-000000000004');
select throws_ok($$ select public.actualizar_datos_centro('Centro Técnico') $$,
  '42501', null, 'el técnico no edita');
select pg_temp.como('00000000-0000-4000-d241-000000000005');
select throws_ok($$ select public.actualizar_datos_centro('Centro Inactivo') $$,
  '42501', null, 'un admin inactivo no edita');

select pg_temp.como('00000000-0000-4000-d241-000000000001');
select is(
  public.actualizar_datos_centro('  Ecoimagen Prueba  ', 'Ecoimagen Prueba S.A.', '0999999999001',
    'Av. Ficticia 123, Rocafuerte', '05 000 0000', 'Centro@Ejemplo.test', null) ->> 'nombre_comercial',
  'Ecoimagen Prueba', 'el admin edita (los espacios se recortan)');
select is((select correo from public.datos_centro), 'centro@ejemplo.test', 'el correo se guarda en minúsculas');
select is((select updated_by::text from public.datos_centro), '00000000-0000-4000-d241-000000000001',
  'queda quién editó');
select ok(exists (select 1 from public.audit_log where tabla = 'public.datos_centro' and accion = 'UPDATE'),
  'la edición queda en auditoría');

select pg_temp.como('00000000-0000-4000-d241-000000000002');
select lives_ok($$ select public.actualizar_datos_centro('Ecoimagen Dueño', null, '', '  ', null, null, null) $$,
  'el dueño edita');
select ok((select razon_social is null and ruc is null and direccion is null from public.datos_centro),
  'los campos vacíos quedan sin dato');

select throws_ok($$ select public.actualizar_datos_centro('   ') $$, '22023', null, 'el nombre es obligatorio');
select throws_ok($$ select public.actualizar_datos_centro('Centro', null, '123') $$, '22023', null, 'RUC de 13 dígitos');
select throws_ok($$ select public.actualizar_datos_centro('Centro', null, null, null, null, 'no-es-correo') $$,
  '22023', null, 'correo inválido');

-- ---------------------------------------------------------------------------
-- Logo
-- ---------------------------------------------------------------------------
select pg_temp.como('00000000-0000-4000-d241-000000000003');
select throws_ok(
  $$ insert into storage.objects (bucket_id, name, owner_id)
     values ('centro', 'logo/11111111-1111-4111-8111-111111111111.png', '00000000-0000-4000-d241-000000000003') $$,
  '42501', null, 'recepción no sube un logo');

select pg_temp.como('00000000-0000-4000-d241-000000000002');
select throws_ok(
  $$ insert into storage.objects (bucket_id, name, owner_id)
     values ('centro', 'logo/11111111-1111-4111-8111-111111111111.svg', '00000000-0000-4000-d241-000000000002') $$,
  '22023', null, 'no se sube un SVG (ni otra ruta que logo/<uuid>.png)');
select throws_ok(
  $$ insert into storage.objects (bucket_id, name, owner_id, metadata)
     values ('centro', 'logo/11111111-1111-4111-8111-111111111111.png', '00000000-0000-4000-d241-000000000002',
             '{"mimetype":"image/svg+xml"}') $$,
  '22023', null, 'no se sube otro tipo con extensión .png');
select lives_ok(
  $$ insert into storage.objects (bucket_id, name, owner_id) values
       ('centro', 'logo/11111111-1111-4111-8111-111111111111.png', '00000000-0000-4000-d241-000000000002'),
       ('centro', 'logo/11111111-1111-4111-8111-111111111111-mono.png', '00000000-0000-4000-d241-000000000002'),
       ('centro', 'logo/22222222-2222-4222-8222-222222222222.png', '00000000-0000-4000-d241-000000000002') $$,
  'el dueño sube el logo a color y en blanco y negro');

select throws_ok(
  $$ select public.actualizar_datos_centro('Centro', null, null, null, null, null, 'logo/22222222-2222-4222-8222-222222222222.png') $$,
  '22023', null, 'no se acepta un logo sin su versión en blanco y negro');
select throws_ok(
  $$ select public.actualizar_datos_centro('Centro', null, null, null, null, null, 'logo/33333333-3333-4333-8333-333333333333.png') $$,
  '22023', null, 'no se acepta un logo que no está en el bucket');
select is(
  public.actualizar_datos_centro('Centro', null, null, null, null, null, 'logo/11111111-1111-4111-8111-111111111111.png') ->> 'logo_mono_ruta',
  'logo/11111111-1111-4111-8111-111111111111-mono.png', 'con el logo subido, guarda las dos rutas');
select is(
  public.actualizar_datos_centro('Centro', null, null, null, null, null, null) ->> 'logo_ruta',
  null, 'sin logo, se quita');

select * from finish();
rollback;
