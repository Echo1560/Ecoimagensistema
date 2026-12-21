-- pgTAP — TITA-246: cambio rápido de usuario con PIN.
-- Definir PIN solo con sesión por contraseña, hash bcrypt (nunca en claro),
-- registro del navegador (12 h desde el inicio con contraseña), lista de la
-- pantalla de bloqueo, verificación con 5 fallos = bloqueo que exige contraseña,
-- auditoría y privilegios (anon y authenticated no verifican PIN).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(51);

-- ---------------------------------------------------------------------------
-- Datos de prueba (ficticios)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-a246-000000000001', 'admin.pin@ejemplo.test'),
  ('00000000-0000-4000-a246-000000000002', 'recepcion.pin@ejemplo.test'),
  ('00000000-0000-4000-a246-000000000003', 'recepcion2.pin@ejemplo.test'),
  ('00000000-0000-4000-a246-000000000004', 'inactivo.pin@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area, activo) values
  ('00000000-0000-4000-a246-000000000001', 'Admin PIN Prueba', 'admin', null, true),
  ('00000000-0000-4000-a246-000000000002', 'Ana PIN Prueba', 'recepcion', null, true),
  ('00000000-0000-4000-a246-000000000003', 'Beto PIN Prueba', 'recepcion', null, true),
  ('00000000-0000-4000-a246-000000000004', 'Inactivo PIN Prueba', 'recepcion', null, true);

-- Navegadores ficticios (secreto de 64 hex).
create function pg_temp.disp(p_n int) returns text language sql as $$ select repeat(p_n::text, 64) $$;
grant execute on function pg_temp.disp(int) to authenticated, service_role, anon;

-- Sesión de un usuario. p_metodo: 'password' (con hace p_min minutos) u 'otp' (vino de un PIN).
create function pg_temp.como(p_n int, p_metodo text default 'password', p_min int default 1) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object(
    'sub', '00000000-0000-4000-a246-00000000000' || p_n, 'role', 'authenticated',
    'amr', jsonb_build_array(jsonb_build_object('method', p_metodo,
      'timestamp', extract(epoch from now() - make_interval(mins => p_min))::bigint)))::text, true) $$;
grant execute on function pg_temp.como(int, text, int) to authenticated;

-- ---------------------------------------------------------------------------
-- Privilegios
-- ---------------------------------------------------------------------------
select ok(not has_function_privilege('authenticated', 'public.verificar_pin_cambio(uuid, text, text)', 'execute')
      and not has_function_privilege('anon', 'public.verificar_pin_cambio(uuid, text, text)', 'execute')
      and has_function_privilege('service_role', 'public.verificar_pin_cambio(uuid, text, text)', 'execute'),
  'verificar_pin_cambio: solo service_role');
select ok(not has_function_privilege('authenticated', 'public.usuarios_cambio_rapido(text)', 'execute')
      and not has_function_privilege('anon', 'public.usuarios_cambio_rapido(text)', 'execute')
      and has_function_privilege('service_role', 'public.usuarios_cambio_rapido(text)', 'execute'),
  'usuarios_cambio_rapido: solo service_role');
select ok(not has_function_privilege('anon', 'public.definir_pin(text)', 'execute')
      and not has_function_privilege('anon', 'public.registrar_dispositivo(text)', 'execute'),
  'anon no define PIN ni registra navegadores');
select ok(not has_table_privilege('authenticated', 'app.pin_usuario', 'select')
      and not has_table_privilege('anon', 'app.pin_usuario', 'select')
      and not has_table_privilege('service_role', 'app.pin_usuario', 'select')
      and not has_table_privilege('authenticated', 'app.dispositivo_usuario', 'select')
      and not has_table_privilege('authenticated', 'app.evento_cambio_usuario', 'select'),
  'nadie lee directamente las tablas del PIN');

-- ---------------------------------------------------------------------------
-- Definir PIN
-- ---------------------------------------------------------------------------
set local role authenticated;

select pg_temp.como(2, 'otp');
select throws_ok($$ select public.definir_pin('4826') $$, '42501',
  'Para esto debe iniciar sesión con su correo y contraseña.',
  'una sesión que vino de un PIN no puede definir el PIN');
select throws_ok($$ select public.registrar_dispositivo(pg_temp.disp(1)) $$, '42501',
  'Para esto debe iniciar sesión con su correo y contraseña.',
  'una sesión que vino de un PIN no registra el navegador (no alarga las 12 h)');

select pg_temp.como(2, 'password', 13 * 60);
select throws_ok($$ select public.definir_pin('4826') $$, '42501',
  'Para esto debe iniciar sesión con su correo y contraseña.',
  'un inicio con contraseña de hace más de 12 h no sirve');

select pg_temp.como(2);
select is(public.estado_pin() ->> 'pin_definido', 'false', 'al principio no hay PIN');
select is(public.estado_pin() ->> 'sesion_con_contrasena', 'true', 'estado_pin informa la sesión con contraseña');
select throws_ok($$ select public.definir_pin('12a4') $$, '22023', 'El PIN debe tener de 4 a 6 dígitos.', 'PIN con letras');
select throws_ok($$ select public.definir_pin('123') $$, '22023', 'El PIN debe tener de 4 a 6 dígitos.', 'PIN de 3 dígitos');
select throws_ok($$ select public.definir_pin('1234567') $$, '22023', 'El PIN debe tener de 4 a 6 dígitos.', 'PIN de 7 dígitos');
select throws_ok($$ select public.definir_pin('0000') $$, '22023', null, 'PIN con dígitos repetidos');
select throws_ok($$ select public.definir_pin('3456') $$, '22023', null, 'PIN con dígitos seguidos');
select throws_ok($$ select public.definir_pin('654321') $$, '22023', null, 'PIN con dígitos seguidos al revés');
select lives_ok($$ select public.definir_pin('4826') $$, 'Ana define su PIN');
select is(public.estado_pin() ->> 'pin_definido', 'true', 'estado_pin: PIN definido');
select lives_ok($$ select public.registrar_dispositivo(pg_temp.disp(1)) $$, 'Ana registra el navegador 1');
select throws_ok($$ select public.registrar_dispositivo('XYZ') $$, '22023', null, 'secreto de navegador inválido');

select pg_temp.como(3);
select lives_ok($$ select public.definir_pin('91735') $$, 'Beto define su PIN');
select lives_ok($$ select public.registrar_dispositivo(pg_temp.disp(1)) $$, 'Beto registra el navegador 1');

select pg_temp.como(4);
select lives_ok($$ select public.definir_pin('2580') $$, 'el futuro inactivo define su PIN');
select lives_ok($$ select public.registrar_dispositivo(pg_temp.disp(1)) $$, 'y registra el navegador 1');

select pg_temp.como(2);
select throws_ok($$ select * from public.eventos_cambio_usuario() $$, '42501', null, 'recepción no lee el registro');
reset role;
select set_config('request.jwt.claims', '', true);

update public.perfil_usuario set activo = false where id = '00000000-0000-4000-a246-000000000004';

select ok((select pin_hash like '$2a$10$%' and pin_hash <> '4826' and pin_hash !~ '4826'
           from app.pin_usuario where usuario_id = '00000000-0000-4000-a246-000000000002'),
  'se guarda solo el hash bcrypt, nunca el PIN');
select is((select count(*)::int from public.audit_log where tabla like 'app.%pin%' or despues::text like '%$2a$%'), 0,
  'el hash no se copia a audit_log');
select ok((select expira_at between now() + interval '12 hours' - interval '2 minutes' and now() + interval '12 hours'
           from app.dispositivo_usuario where usuario_id = '00000000-0000-4000-a246-000000000002'),
  'el navegador vale 12 h desde el inicio con contraseña');

-- ---------------------------------------------------------------------------
-- Pantalla de bloqueo y verificación (service_role)
-- ---------------------------------------------------------------------------
set local role service_role;

select is((select array_agg(x ->> 'nombre' order by x ->> 'nombre')
           from jsonb_array_elements(public.usuarios_cambio_rapido(pg_temp.disp(1))) x),
  array['Ana PIN Prueba', 'Beto PIN Prueba'], 'la pantalla de bloqueo lista a Ana y Beto (no al inactivo)');
select is(public.usuarios_cambio_rapido(pg_temp.disp(2)), '[]'::jsonb, 'otro navegador no ve a nadie');

select is(public.verificar_pin_cambio('00000000-0000-4000-a246-000000000002', pg_temp.disp(1), '4826'),
  jsonb_build_object('estado', 'OK', 'correo', 'recepcion.pin@ejemplo.test'), 'PIN correcto: OK con el correo');
select is(public.verificar_pin_cambio('00000000-0000-4000-a246-000000000002', pg_temp.disp(2), '4826') ->> 'estado',
  'NO_DISPONIBLE', 'en un navegador donde no inició sesión con contraseña: NO_DISPONIBLE');
select is(public.verificar_pin_cambio('00000000-0000-4000-a246-000000000004', pg_temp.disp(1), '2580') ->> 'estado',
  'NO_DISPONIBLE', 'un usuario inactivo no entra con PIN');
select is(public.verificar_pin_cambio('00000000-0000-4000-a246-000000000001', pg_temp.disp(1), '4826') ->> 'estado',
  'NO_DISPONIBLE', 'un usuario que no inició sesión en el navegador: NO_DISPONIBLE');

-- Un navegador ajeno no gasta intentos.
select public.verificar_pin_cambio('00000000-0000-4000-a246-000000000003', pg_temp.disp(2), '1111')
from generate_series(1, 6);
select is(public.verificar_pin_cambio('00000000-0000-4000-a246-000000000003', pg_temp.disp(1), '91735') ->> 'estado',
  'OK', 'los intentos desde un navegador no registrado no bloquean a Beto');

-- 5 fallos seguidos bloquean.
select is(public.verificar_pin_cambio('00000000-0000-4000-a246-000000000003', pg_temp.disp(1), '1111'),
  jsonb_build_object('estado', 'PIN_INCORRECTO', 'intentos_restantes', 4), 'fallo 1: quedan 4');
select public.verificar_pin_cambio('00000000-0000-4000-a246-000000000003', pg_temp.disp(1), '1111')
from generate_series(2, 4);
select is(public.verificar_pin_cambio('00000000-0000-4000-a246-000000000003', pg_temp.disp(1), '1111') ->> 'estado',
  'BLOQUEADO', 'fallo 5: PIN bloqueado');
select is(public.verificar_pin_cambio('00000000-0000-4000-a246-000000000003', pg_temp.disp(1), '91735') ->> 'estado',
  'BLOQUEADO', 'bloqueado: ni el PIN correcto entra');
select is((public.usuarios_cambio_rapido(pg_temp.disp(1)) -> 1 ->> 'bloqueado'), 'true',
  'la pantalla de bloqueo muestra a Beto bloqueado');

-- Un acierto reinicia la cuenta de fallos.
select public.verificar_pin_cambio('00000000-0000-4000-a246-000000000002', pg_temp.disp(1), '1111')
from generate_series(1, 4);
select is(public.verificar_pin_cambio('00000000-0000-4000-a246-000000000002', pg_temp.disp(1), '4826') ->> 'estado',
  'OK', '4 fallos y luego el PIN correcto: entra');
select is(public.verificar_pin_cambio('00000000-0000-4000-a246-000000000002', pg_temp.disp(1), '1111') ->> 'intentos_restantes',
  '4', 'tras un acierto la cuenta vuelve a empezar');
reset role;

-- ---------------------------------------------------------------------------
-- Desbloqueo con contraseña
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.como(3, 'otp');
select throws_ok($$ select public.registrar_dispositivo(pg_temp.disp(1)) $$, '42501', null,
  'una sesión por PIN no desbloquea');
select pg_temp.como(3);
select is(public.estado_pin() ->> 'bloqueado', 'true', 'estado_pin: bloqueado');
select lives_ok($$ select public.registrar_dispositivo(pg_temp.disp(1)) $$, 'Beto inicia sesión con contraseña');
select is(public.estado_pin() ->> 'bloqueado', 'false', 'el inicio con contraseña desbloquea el PIN');
reset role;

set local role service_role;
select is(public.verificar_pin_cambio('00000000-0000-4000-a246-000000000003', pg_temp.disp(1), '91735') ->> 'estado',
  'OK', 'desbloqueado, Beto entra con su PIN');
reset role;

-- Cerrar sesión: el usuario deja de salir en ese navegador.
set local role authenticated;
select pg_temp.como(3, 'otp');
select lives_ok($$ select public.olvidar_dispositivo(pg_temp.disp(1)) $$, 'Beto cierra sesión del todo');
select pg_temp.como(2);
select lives_ok($$ select public.quitar_pin() $$, 'Ana quita su PIN');
reset role;

set local role service_role;
select is((select array_agg(x ->> 'nombre') from jsonb_array_elements(public.usuarios_cambio_rapido(pg_temp.disp(1))) x),
  array['Ana PIN Prueba'], 'tras cerrar sesión, Beto ya no aparece');
select is(public.verificar_pin_cambio('00000000-0000-4000-a246-000000000002', pg_temp.disp(1), '4826') ->> 'estado',
  'SIN_PIN', 'sin PIN no se entra');
reset role;

-- ---------------------------------------------------------------------------
-- Auditoría
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.como(1);
select ok((select count(*) from public.eventos_cambio_usuario() where evento = 'CAMBIO_PIN') >= 4
      and (select count(*) from public.eventos_cambio_usuario() where evento = 'PIN_BLOQUEADO') = 1
      and (select count(*) from public.eventos_cambio_usuario() where evento = 'PIN_DESBLOQUEADO') = 1
      and (select count(*) from public.eventos_cambio_usuario() where evento = 'PIN_QUITADO') = 1,
  'el admin ve cambios, bloqueo, desbloqueo y PIN quitado');
reset role;
select throws_ok($$ update app.evento_cambio_usuario set evento = 'CAMBIO_PIN' $$, '42501', null,
  'el registro no se modifica');

select * from finish();
rollback;
