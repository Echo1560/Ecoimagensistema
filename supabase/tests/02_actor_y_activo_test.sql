-- pgTAP — M0-05: actor de la auditoría (JWT y service role) y cambios de `activo`.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(18);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-000000000001', 'admin.prueba@ejemplo.test'),
  ('00000000-0000-4000-a000-000000000002', 'recepcion.prueba@ejemplo.test'),
  ('00000000-0000-4000-a000-000000000003', 'tecnico.prueba@ejemplo.test'),
  ('00000000-0000-4000-a000-000000000004', 'inactivo.prueba@ejemplo.test'),
  ('00000000-0000-4000-a000-000000000006', 'admininactivo.prueba@ejemplo.test'),
  ('00000000-0000-4000-a000-000000000007', 'nuevo.prueba@ejemplo.test');

insert into public.perfil_usuario (id, nombre, rol, area, activo) values
  ('00000000-0000-4000-a000-000000000001', 'Ana Admin Prueba', 'admin', null, true),
  ('00000000-0000-4000-a000-000000000002', 'Rita Recepción Prueba', 'recepcion', null, true),
  ('00000000-0000-4000-a000-000000000003', 'Tomás Técnico Prueba', 'tecnico', 'LAB', true),
  ('00000000-0000-4000-a000-000000000004', 'Iván Inactivo Prueba', 'recepcion', null, false),
  ('00000000-0000-4000-a000-000000000006', 'Olga Admin Inactiva Prueba', 'admin', null, false);

select is(
  (select count(*)::int from public.audit_log where usuario_id is null and tabla = 'public.perfil_usuario'
     and registro_id like '00000000-0000-4000-a000-%'),
  5,
  'sin JWT (migraciones, seeds) el actor es NULL = sistema'
);

-- ---------------------------------------------------------------------------
-- Actor con el JWT del admin
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-a000-000000000001","role":"authenticated"}';
-- Un header x-actor-id enviado con un JWT de usuario se ignora (no suplanta).
set local request.headers = '{"x-actor-id":"00000000-0000-4000-a000-000000000003"}';

update public.perfil_usuario set nombre = 'Rita Editada por Admin'
where id = '00000000-0000-4000-a000-000000000002';
select is(
  (select usuario_id from public.audit_log
   where accion = 'UPDATE' and despues ->> 'nombre' = 'Rita Editada por Admin'),
  '00000000-0000-4000-a000-000000000001'::uuid,
  'una escritura del admin con su JWT deja su usuario_id (el header no lo suplanta)'
);

-- ---------------------------------------------------------------------------
-- Actor con la service role (Edge Function admin-usuarios)
-- ---------------------------------------------------------------------------
reset role;
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
set local request.headers = '{"x-actor-id":"00000000-0000-4000-a000-000000000001"}';

update public.perfil_usuario set nombre = 'Rita Editada por Edge'
where id = '00000000-0000-4000-a000-000000000002';
select is(
  (select usuario_id from public.audit_log
   where accion = 'UPDATE' and despues ->> 'nombre' = 'Rita Editada por Edge'),
  '00000000-0000-4000-a000-000000000001'::uuid,
  'con service role, el actor es el admin del header x-actor-id'
);

insert into public.perfil_usuario (id, nombre, rol) values
  ('00000000-0000-4000-a000-000000000007', 'Nora Nueva Prueba', 'recepcion');
select is(
  (select usuario_id from public.audit_log
   where accion = 'INSERT' and registro_id = '00000000-0000-4000-a000-000000000007'),
  '00000000-0000-4000-a000-000000000001'::uuid,
  'un alta hecha por la Edge Function también registra al admin'
);

set local request.headers = '{}';
select throws_ok(
  $$ update public.perfil_usuario set nombre = 'Sin actor' where id = '00000000-0000-4000-a000-000000000002' $$,
  '42501', 'No se pudo identificar al usuario que realiza la operación.',
  'con service role y sin x-actor-id la escritura se rechaza (el actor nunca queda vacío)'
);

set local request.headers = '{"x-actor-id":"no-es-un-uuid"}';
select throws_ok(
  $$ update public.perfil_usuario set nombre = 'Actor malo' where id = '00000000-0000-4000-a000-000000000002' $$,
  '42501', null, 'un x-actor-id mal formado se rechaza'
);

set local request.headers = '{"x-actor-id":"00000000-0000-4000-a000-000000000006"}';
select throws_ok(
  $$ update public.perfil_usuario set nombre = 'Actor inactivo' where id = '00000000-0000-4000-a000-000000000002' $$,
  '42501', null, 'un x-actor-id de un usuario inactivo se rechaza'
);

set local request.headers = '{"x-actor-id":"00000000-0000-4000-a000-0000000000ff"}';
select throws_ok(
  $$ update public.perfil_usuario set nombre = 'Actor inexistente' where id = '00000000-0000-4000-a000-000000000002' $$,
  '42501', null, 'un x-actor-id que no es un usuario se rechaza'
);

-- La service role (con actor) puede activar y desactivar.
set local request.headers = '{"x-actor-id":"00000000-0000-4000-a000-000000000001"}';
select results_eq(
  $$ update public.perfil_usuario set activo = false
     where id = '00000000-0000-4000-a000-000000000007' returning activo $$,
  array[false],
  'la service role puede desactivar un usuario'
);

-- ---------------------------------------------------------------------------
-- `activo`: solo el admin (o la service role) lo cambia; nadie se reactiva solo
-- ---------------------------------------------------------------------------
reset role;
reset request.headers;
set local role authenticated;

set local request.jwt.claims = '{"sub":"00000000-0000-4000-a000-000000000004","role":"authenticated"}';
select is_empty(
  $$ update public.perfil_usuario set activo = true
     where id = '00000000-0000-4000-a000-000000000004' returning id $$,
  'un usuario inactivo no puede reactivarse'
);

set local request.jwt.claims = '{"sub":"00000000-0000-4000-a000-000000000006","role":"authenticated"}';
select is_empty(
  $$ update public.perfil_usuario set activo = true
     where id = '00000000-0000-4000-a000-000000000006' returning id $$,
  'un admin inactivo tampoco puede reactivarse'
);

set local request.jwt.claims = '{"sub":"00000000-0000-4000-a000-000000000002","role":"authenticated"}';
select is_empty(
  $$ update public.perfil_usuario set activo = false
     where id = '00000000-0000-4000-a000-000000000003' returning id $$,
  'recepción no puede desactivar a otro usuario'
);
select is_empty(
  $$ update public.perfil_usuario set activo = true
     where id = '00000000-0000-4000-a000-000000000004' returning id $$,
  'recepción no puede reactivar a otro usuario'
);

set local request.jwt.claims = '{"sub":"00000000-0000-4000-a000-000000000003","role":"authenticated"}';
select is_empty(
  $$ update public.perfil_usuario set activo = false
     where id = '00000000-0000-4000-a000-000000000002' returning id $$,
  'un técnico no puede desactivar a otro usuario'
);

set local request.jwt.claims = '{"sub":"00000000-0000-4000-a000-000000000001","role":"authenticated","amr":[{"method":"password","timestamp":1}]}';
select results_eq(
  $$ update public.perfil_usuario set activo = false
     where id = '00000000-0000-4000-a000-000000000003' returning activo $$,
  array[false],
  'el admin puede desactivar a otro usuario'
);
select results_eq(
  $$ update public.perfil_usuario set activo = true
     where id = '00000000-0000-4000-a000-000000000004' returning activo $$,
  array[true],
  'el admin puede reactivar a otro usuario'
);
select throws_ok(
  $$ update public.perfil_usuario set activo = false where id = '00000000-0000-4000-a000-000000000001' $$,
  '42501', 'No puede cambiar su propio rol ni desactivar su propia cuenta.',
  'el admin no puede desactivarse a sí mismo'
);

reset role;
reset request.jwt.claims;
select results_eq(
  $$ select id, activo from public.perfil_usuario
     where id in ('00000000-0000-4000-a000-000000000002', '00000000-0000-4000-a000-000000000006')
     order by id $$,
  $$ values ('00000000-0000-4000-a000-000000000002'::uuid, true),
            ('00000000-0000-4000-a000-000000000006'::uuid, false) $$,
  'los intentos rechazados no cambiaron nada'
);

select * from finish();
rollback;
