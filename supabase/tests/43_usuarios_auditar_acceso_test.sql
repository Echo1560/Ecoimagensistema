-- TITA-287/288: el cambio de correo o contraseña queda en la auditoría y el
-- cambio directo en Auth (lo que hace PUT /auth/v1/user) se rechaza.
begin;
select plan(13);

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
select throws_ok($$ select public.anunciar_cambio_acceso('00000000-0000-4000-a000-000000000b02', true, true) $$,
  '42501', null, 'anunciar el cambio es solo del servidor');
reset role;

-- La Edge Function, sin actor
select set_config('request.jwt.claims', '{"role":"service_role"}', true),
       set_config('request.jwt.claim.sub', '', true),
       set_config('request.headers', '{}', true);
set local role service_role;
select throws_ok($$ select public.anunciar_cambio_acceso('00000000-0000-4000-a000-000000000b02', true, false) $$,
  '42501', null, 'sin x-actor-id se rechaza');

-- Con actor
select set_config('request.headers', '{"x-actor-id":"00000000-0000-4000-a000-000000000b01"}', true);
select throws_ok($$ select public.anunciar_cambio_acceso('00000000-0000-4000-a000-000000000b02', false, false) $$,
  '22023', null, 'hay que decir qué se va a cambiar');
select throws_ok($$ select public.anunciar_cambio_acceso('00000000-0000-4000-a000-000000000bff', true, false) $$,
  'P0002', null, 'la cuenta debe existir');
select lives_ok($$ select public.anunciar_cambio_acceso('00000000-0000-4000-a000-000000000b02', false, true) $$,
  'la service role anuncia el cambio');
reset role;

insert into auth.sessions (id, user_id)
  values (gen_random_uuid(), '00000000-0000-4000-a000-000000000b02');

-- Cambio directo: escribe como GoTrue y conserva la sesión que lo pide.
select throws_ok($$
  update auth.users set email_change = 'otro43@ejemplo.test'
  where id = '00000000-0000-4000-a000-000000000b02'
$$, '42501', null, 'no se cambia el correo directamente');
select throws_ok($$
  update auth.users set encrypted_password = 'x', reauthentication_token = ''
  where id = '00000000-0000-4000-a000-000000000b02';
  set constraints all immediate
$$, '42501', null, 'no se cambia la contraseña con la sesión abierta');
set constraints all deferred;

-- Re-cifrado al iniciar sesión: no es un cambio de contraseña.
select lives_ok($$
  update auth.users set encrypted_password = 'recifrada'
  where id = '00000000-0000-4000-a000-000000000b02';
  set constraints all immediate
$$, 're-cifrar el hash no se bloquea');
set constraints all deferred;

-- API de administración: cierra las sesiones en la misma transacción.
select lives_ok($$
  update auth.users set encrypted_password = 'nueva', reauthentication_token = ''
  where id = '00000000-0000-4000-a000-000000000b02';
  delete from auth.sessions where user_id = '00000000-0000-4000-a000-000000000b02';
  set constraints all immediate
$$, 'la API de administración sí cambia la contraseña');

select is((select jsonb_agg(jsonb_build_object('actor', usuario_id, 'despues', despues))
           from public.audit_log
           where accion = 'UPDATE' and registro_id = '00000000-0000-4000-a000-000000000b02'),
  '[{"actor":"00000000-0000-4000-a000-000000000b01","despues":{"id":"00000000-0000-4000-a000-000000000b02","contrasena_cambiada":true}}]'::jsonb,
  'una sola fila: quién y qué, sin valores (el re-cifrado no cuenta)');

-- El estado que deja un cierre de sesión en paralelo: sin sesiones y sin anuncio.
select throws_ok($$
  update auth.users set encrypted_password = 'carrera', reauthentication_token = ''
  where id = '00000000-0000-4000-a000-000000000b02'
$$, '42501', null, 'sin anuncio y sin sesiones se rechaza');

-- Correo sin anuncio (panel de Supabase, SQL): queda auditado sin actor.
update auth.users set email = 'nuevo43@ejemplo.test'
  where id = '00000000-0000-4000-a000-000000000b02';
select is((select count(*)::int from public.audit_log
           where registro_id = '00000000-0000-4000-a000-000000000b02'
             and usuario_id is null and despues ? 'correo_cambiado'),
  1, 'un cambio sin anuncio también queda, sin actor');
select is((select count(*)::int from app.aviso_cambio_acceso), 0, 'el aviso se consume');

select * from finish();
rollback;
