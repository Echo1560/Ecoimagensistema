-- TITA-287: el cambio de correo o contraseña queda en la auditoría.
begin;
select plan(7);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-000000000b01', 'admin43@ejemplo.test'),
  ('00000000-0000-4000-a000-000000000b02', 'recep43@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol) values
  ('00000000-0000-4000-a000-000000000b01', 'Admin', 'admin'),
  ('00000000-0000-4000-a000-000000000b02', 'Recepción', 'recepcion');

-- Un usuario no la llama
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000b01","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.registrar_cambio_acceso('00000000-0000-4000-a000-000000000b02', true, true) $$,
  '42501', null, 'registrar el cambio es solo del servidor');
reset role;

-- La Edge Function, sin actor
select set_config('request.jwt.claims', '{"role":"service_role"}', true),
       set_config('request.jwt.claim.sub', '', true),
       set_config('request.headers', '{}', true);
set local role service_role;
select throws_ok($$ select public.registrar_cambio_acceso('00000000-0000-4000-a000-000000000b02', true, false) $$,
  '42501', null, 'sin x-actor-id se rechaza');

-- Con actor
select set_config('request.headers', '{"x-actor-id":"00000000-0000-4000-a000-000000000b01"}', true);
select lives_ok($$ select public.registrar_cambio_acceso('00000000-0000-4000-a000-000000000b02', false, true) $$,
  'la service role registra el cambio');
select throws_ok($$ select public.registrar_cambio_acceso('00000000-0000-4000-a000-000000000b02', false, false) $$,
  '22023', null, 'hay que decir qué se cambió');
select throws_ok($$ select public.registrar_cambio_acceso('00000000-0000-4000-a000-000000000bff', true, false) $$,
  'P0002', null, 'la cuenta debe existir');
reset role;

select is((select usuario_id from public.audit_log
           where accion = 'UPDATE' and registro_id = '00000000-0000-4000-a000-000000000b02'),
  '00000000-0000-4000-a000-000000000b01'::uuid, 'queda quién lo cambió');
select is((select despues from public.audit_log
           where accion = 'UPDATE' and registro_id = '00000000-0000-4000-a000-000000000b02'),
  '{"id":"00000000-0000-4000-a000-000000000b02","contrasena_cambiada":true}'::jsonb,
  'queda qué se cambió, sin valores');

select * from finish();
rollback;
