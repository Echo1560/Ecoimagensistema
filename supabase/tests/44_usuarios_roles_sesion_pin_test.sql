-- TITA-289: una sesión de PIN no cambia roles, no (des)activa ni da de alta
-- perfiles; el aviso de un cambio que falló se puede retirar.
begin;
select plan(14);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-000000000c01', 'admin44@ejemplo.test'),
  ('00000000-0000-4000-a000-000000000c02', 'recep44@ejemplo.test'),
  ('00000000-0000-4000-a000-000000000c03', 'nueva44@ejemplo.test'),
  ('00000000-0000-4000-a000-000000000c04', 'admin44b@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol) values
  ('00000000-0000-4000-a000-000000000c01', 'Admin', 'admin'),
  ('00000000-0000-4000-a000-000000000c02', 'Recepción', 'recepcion'),
  ('00000000-0000-4000-a000-000000000c04', 'Otro admin', 'admin');

create function pg_temp.como(p_metodo text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object(
    'sub', '00000000-0000-4000-a000-000000000c01', 'role', 'authenticated',
    'amr', json_build_array(json_build_object('method', p_metodo, 'timestamp', extract(epoch from now())::bigint)))::text, true);
  select set_config('request.jwt.claim.sub', '00000000-0000-4000-a000-000000000c01', true);
$$;

-- Admin con sesión de PIN
select pg_temp.como('otp');
set local role authenticated;
select throws_ok($$ update public.perfil_usuario set rol = 'admin' where id = '00000000-0000-4000-a000-000000000c02' $$,
  '42501', 'Para cambiar roles, activar o crear cuentas debe iniciar sesión con su correo y contraseña.',
  'una sesión de PIN no cambia roles');
select throws_ok($$ update public.perfil_usuario set activo = false where id = '00000000-0000-4000-a000-000000000c02' $$,
  '42501', null, 'una sesión de PIN no desactiva');
select throws_ok($$ insert into public.perfil_usuario (id, nombre, rol) values ('00000000-0000-4000-a000-000000000c03', 'Nueva', 'admin') $$,
  '42501', null, 'una sesión de PIN no da de alta perfiles');
select lives_ok($$ update public.perfil_usuario set nombre = 'Recepción 1' where id = '00000000-0000-4000-a000-000000000c02' $$,
  'una sesión de PIN sí cambia el nombre');

-- Con contraseña
reset role;
select pg_temp.como('password');
set local role authenticated;
select lives_ok($$ update public.perfil_usuario set rol = 'dueno', activo = false where id = '00000000-0000-4000-a000-000000000c02' $$,
  'con contraseña sí cambia rol y activo');
select lives_ok($$ insert into public.perfil_usuario (id, nombre, rol) values ('00000000-0000-4000-a000-000000000c03', 'Nueva', 'recepcion') $$,
  'con contraseña sí da de alta');
select throws_ok($$ select public.retirar_anuncio_cambio_acceso('00000000-0000-4000-a000-000000000c02') $$,
  '42501', null, 'retirar el aviso es solo del servidor');

-- La Edge Function (service role) anuncia y retira
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true),
       set_config('request.jwt.claim.sub', '', true),
       set_config('request.headers', '{"x-actor-id":"00000000-0000-4000-a000-000000000c01"}', true);
set local role service_role;
select lives_ok($$ update public.perfil_usuario set activo = true where id = '00000000-0000-4000-a000-000000000c02' $$,
  'la service role no depende del amr (lo exige la Edge Function)');
select public.anunciar_cambio_acceso('00000000-0000-4000-a000-000000000c02', true, true);
select set_config('request.headers', '{"x-actor-id":"00000000-0000-4000-a000-000000000c04"}', true);
select public.retirar_anuncio_cambio_acceso('00000000-0000-4000-a000-000000000c02');
reset role;
select is((select count(*)::int from app.aviso_cambio_acceso
           where usuario_id = '00000000-0000-4000-a000-000000000c02'), 2,
  'otro actor no retira un aviso ajeno');
set local role service_role;
select set_config('request.headers', '{}', true);
select throws_ok($$ select public.retirar_anuncio_cambio_acceso('00000000-0000-4000-a000-000000000c02') $$,
  '42501', null, 'sin x-actor-id se rechaza');
select set_config('request.headers', '{"x-actor-id":"00000000-0000-4000-a000-000000000c01"}', true);
select lives_ok($$ select public.retirar_anuncio_cambio_acceso('00000000-0000-4000-a000-000000000c02') $$,
  'la service role retira su aviso');
reset role;
select is((select count(*)::int from app.aviso_cambio_acceso
           where usuario_id = '00000000-0000-4000-a000-000000000c02'), 0, 'no queda aviso');

-- Sin aviso, el cambio de contraseña vuelve a rechazarse.
select throws_ok($$
  update auth.users set encrypted_password = 'carrera', reauthentication_token = ''
  where id = '00000000-0000-4000-a000-000000000c02'
$$, '42501', null, 'tras retirar el aviso no pasa un cambio de contraseña');

-- Sistema (psql, seed): sin JWT.
select set_config('request.jwt.claims', '', true), set_config('request.headers', '', true);
select lives_ok($$ update public.perfil_usuario set rol = 'recepcion' where id = '00000000-0000-4000-a000-000000000c02' $$,
  'el SQL directo sigue pudiendo');

select * from finish();
rollback;
