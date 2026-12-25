-- TITA-285: el Dueño administra cuentas; eliminar cuentas sin historial.
begin;
select plan(25);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-000000000a01', 'admin41@ejemplo.test'),
  ('00000000-0000-4000-a000-000000000a02', 'dueno41@ejemplo.test'),
  ('00000000-0000-4000-a000-000000000a03', 'nueva41@ejemplo.test'),
  ('00000000-0000-4000-a000-000000000a04', 'usada41@ejemplo.test'),
  ('00000000-0000-4000-a000-000000000a05', 'recep41@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol) values
  ('00000000-0000-4000-a000-000000000a01', 'Admin', 'admin'),
  ('00000000-0000-4000-a000-000000000a02', 'Dueño', 'dueno'),
  ('00000000-0000-4000-a000-000000000a03', 'Nueva', 'recepcion'),
  ('00000000-0000-4000-a000-000000000a04', 'Usada', 'recepcion'),
  ('00000000-0000-4000-a000-000000000a05', 'Recepción', 'recepcion');
insert into app.evento_cambio_usuario (usuario_id, evento)
  values ('00000000-0000-4000-a000-000000000a04', 'DISPOSITIVO_REGISTRADO');
-- Deja un solo admin activo (el de la prueba).
update public.perfil_usuario set activo = false
  where rol = 'admin' and id <> '00000000-0000-4000-a000-000000000a01';

create function pg_temp.como(p_id text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated',
    'amr', json_build_array(json_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint)))::text, true);
  select set_config('request.jwt.claim.sub', p_id, true);
$$;

select ok(
  has_table_privilege('service_role', 'public.perfil_usuario', 'select')
  and has_table_privilege('service_role', 'public.perfil_usuario', 'insert')
  and has_table_privilege('service_role', 'public.perfil_usuario', 'update'),
  'la Edge Function (service_role) lee y escribe perfil_usuario');

-- Recepción no puede
select pg_temp.como('00000000-0000-4000-a000-000000000a05');
set local role authenticated;
select throws_ok($$ select public.eliminar_usuario('00000000-0000-4000-a000-000000000a03') $$,
  '42501', null, 'recepción no elimina cuentas');
select throws_ok($$ select * from public.correos_usuarios() $$, '42501', null, 'recepción no lee correos');
select throws_ok($$ select public.revocar_sesiones_usuario('00000000-0000-4000-a000-000000000a01') $$,
  '42501', null, 'revocar sesiones es solo del servidor');

-- Sesión de PIN (sin contraseña en `amr`): no elimina
reset role;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000a02","role":"authenticated","amr":[{"method":"otp","timestamp":1}]}', true),
  set_config('request.jwt.claim.sub', '00000000-0000-4000-a000-000000000a02', true);
set local role authenticated;
select throws_ok($$ select public.eliminar_usuario('00000000-0000-4000-a000-000000000a03') $$,
  '42501', 'Para eliminar una cuenta debe iniciar sesión con su correo y contraseña.',
  'una sesión de PIN no elimina cuentas');

-- Dueño
reset role;
select pg_temp.como('00000000-0000-4000-a000-000000000a02');
set local role authenticated;
select throws_ok($$ select public.eliminar_usuario('00000000-0000-4000-a000-000000000a01') $$,
  '42501', null, 'el dueño no elimina un admin');
select throws_ok($$ select public.eliminar_usuario('00000000-0000-4000-a000-000000000a02') $$,
  '42501', null, 'nadie se elimina');
select is((select count(*)::int from public.correos_usuarios()
           where correo like '%41@ejemplo.test'), 5, 'el dueño ve los correos');
select is(public.eliminar_usuario('00000000-0000-4000-a000-000000000a04') -> 'historial',
  '["inicios de sesión"]'::jsonb, 'con historial no se elimina y dice por qué');
select is((public.eliminar_usuario('00000000-0000-4000-a000-000000000a03', true) ->> 'eliminado'),
  'false', 'solo revisar no borra');
select is((public.eliminar_usuario('00000000-0000-4000-a000-000000000a03') ->> 'eliminado'),
  'true', 'sin historial se elimina');
reset role;
select is((select count(*)::int from auth.users where id = '00000000-0000-4000-a000-000000000a03'), 0,
  'se borra el usuario de Auth');
select is((select usuario_id from public.audit_log
           where accion = 'DELETE' and registro_id = '00000000-0000-4000-a000-000000000a03'),
  '00000000-0000-4000-a000-000000000a02'::uuid, 'la auditoría registra quién eliminó');
select throws_ok($$ delete from public.perfil_usuario where id = '00000000-0000-4000-a000-000000000a04' $$,
  '42501', null, 'el DELETE directo sigue bloqueado');

-- Trigger con la sesión del dueño (mismas reglas que con la service role)
select throws_ok($$ update public.perfil_usuario set nombre = 'X' where id = '00000000-0000-4000-a000-000000000a01' $$,
  '42501', null, 'el dueño no modifica un admin');
select throws_ok($$ update public.perfil_usuario set rol = 'admin' where id = '00000000-0000-4000-a000-000000000a05' $$,
  '42501', null, 'el dueño no asciende a admin');
select throws_ok($$ update public.perfil_usuario set activo = false where id = '00000000-0000-4000-a000-000000000a02' $$,
  '42501', null, 'el dueño no se desactiva');
select lives_ok($$ update public.perfil_usuario set nombre = 'Dueño Nuevo' where id = '00000000-0000-4000-a000-000000000a02' $$,
  'el dueño cambia su nombre');

-- Admin renombra al dueño
select pg_temp.como('00000000-0000-4000-a000-000000000a01');
select lives_ok($$ update public.perfil_usuario set nombre = 'Dueña' where id = '00000000-0000-4000-a000-000000000a02' $$,
  'el admin renombra la cuenta del dueño');

-- Último admin: otro usuario admin inactivo no cuenta
select pg_temp.como('00000000-0000-4000-a000-000000000a05');
select throws_ok($$ update public.perfil_usuario set activo = false where id = '00000000-0000-4000-a000-000000000a01' $$,
  '42501', 'Debe quedar al menos un Administrador activo.', 'no se desactiva el último admin');
select pg_temp.como('00000000-0000-4000-a000-000000000a01');
select throws_ok($$ update public.perfil_usuario set rol = 'recepcion' where id = '00000000-0000-4000-a000-000000000a01' $$,
  '42501', null, 'el admin no se quita el rol');

-- Cierre de sesiones al cambiar la contraseña
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
insert into auth.sessions (id, user_id, created_at, updated_at)
  values (gen_random_uuid(), '00000000-0000-4000-a000-000000000a04', now(), now());
set local role service_role;
select lives_ok($$ select public.revocar_sesiones_usuario('00000000-0000-4000-a000-000000000a04') $$,
  'la service role cierra las sesiones');
reset role;
select is((select count(*)::int from auth.sessions where user_id = '00000000-0000-4000-a000-000000000a04'), 0,
  'no quedan sesiones');

select ok(public.correo_en_uso('ADMIN41@ejemplo.test', '00000000-0000-4000-a000-000000000a04'),
  'detecta el correo de otra cuenta');
select ok(not public.correo_en_uso('admin41@ejemplo.test', '00000000-0000-4000-a000-000000000a01'),
  'el correo propio no cuenta');

select * from finish();
rollback;
