-- pgTAP — M0-08: usuarios demo cargados por supabase/seed.sql en `db reset`.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(9);

select results_eq(
  $$ select rol, coalesce(area, '-') from public.perfil_usuario
     where id::text like '00000000-0000-4000-8000-%' and activo
     order by rol, area $$,
  $$ values ('admin', '-'), ('dueno', '-'), ('recepcion', '-'), ('tecnico', 'DEN'), ('tecnico', 'ECO'), ('tecnico', 'LAB'), ('tecnico', 'RX') $$,
  'hay un usuario demo activo por rol y un técnico por área'
);

select is(
  (select count(*)::int from auth.users u
   join public.perfil_usuario p on p.id = u.id
   where u.id::text like '00000000-0000-4000-8000-%'
     and u.email like '%@ejemplo.test'
     and u.email_confirmed_at is not null
     and u.aud = 'authenticated' and u.role = 'authenticated'),
  7,
  'los 7 usuarios demo existen en Auth, confirmados y con correo @ejemplo.test'
);

select is(
  (select count(*)::int from auth.users
   where id::text like '00000000-0000-4000-8000-%'
     and encrypted_password = extensions.crypt('Demo2026!', encrypted_password)),
  7,
  'todos aceptan la contraseña demo documentada en el README'
);

select is(
  (select count(*)::int from auth.users
   where id::text like '00000000-0000-4000-8000-%'
     and (confirmation_token is null or recovery_token is null
          or email_change_token_new is null or email_change is null)),
  0,
  'las columnas de token de Auth no son NULL (si no, GoTrue rechaza el login)'
);

select is(
  (select count(*)::int from auth.identities i
   join auth.users u on u.id = i.user_id
   where u.id::text like '00000000-0000-4000-8000-%'
     and i.provider = 'email' and i.provider_id = u.id::text),
  7,
  'cada usuario demo tiene su identidad email'
);

select is(
  (select count(*)::int from auth.users
   where id::text like '00000000-0000-4000-8000-%'
     and email not like '%@ejemplo.test'),
  0,
  'ningún usuario del seed tiene correo fuera del dominio ficticio @ejemplo.test'
);

select is(
  (select count(*)::int from public.paciente
   where created_by is null and (correo is null or correo like '%@ejemplo.test')),
  10,
  'el seed carga 10 pacientes ficticios (M1-01) con correo @ejemplo.test o sin correo'
);

-- Los helpers de rol funcionan con el JWT de un usuario demo.
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(app.es_admin(), true, 'el admin demo es admin');

set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000003","role":"authenticated"}';
select is(app.area_actual(), 'LAB', 'el laboratorista demo pertenece a LAB');

select * from finish();
rollback;
