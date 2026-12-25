-- pgTAP — M0-04: perfiles, roles, helpers RLS y zona horaria.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(35);

-- ---------------------------------------------------------------------------
-- Estructura
-- ---------------------------------------------------------------------------
select has_table('public', 'perfil_usuario', 'existe perfil_usuario');
select has_table('public', 'area', 'existe area');
select col_is_pk('public', 'perfil_usuario', 'id', 'perfil_usuario.id es PK');
select fk_ok('public', 'perfil_usuario', 'id', 'auth', 'users', 'id', 'perfil_usuario.id referencia auth.users');
select fk_ok('public', 'perfil_usuario', 'area', 'public', 'area', 'codigo', 'perfil_usuario.area referencia area');
select results_eq(
  'select codigo from public.area order by codigo',
  array['DEN', 'ECO', 'LAB', 'RX'],
  'el catálogo de áreas trae las 4 áreas del centro'
);

-- Red de seguridad para todas las migraciones futuras: ninguna tabla de
-- public puede quedar sin RLS.
select is_empty(
  $$ select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity $$,
  'todas las tablas de public tienen RLS activado'
);

-- exigir_rol tiene efectos (lanza 42501): debe ser VOLATILE para que el
-- planificador no la omita dentro de un WHERE o un CASE (TITA-183).
select is(
  (select p.provolatile::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app' and p.proname = 'exigir_rol'),
  'v',
  'app.exigir_rol es VOLATILE'
);

-- ---------------------------------------------------------------------------
-- Zona horaria
-- ---------------------------------------------------------------------------
set local timezone = 'UTC';
select is(
  app.hoy('2026-11-28 23:30:00-05'::timestamptz),
  '2026-11-28'::date,
  'app.hoy() a las 23:30 hora Ecuador devuelve la fecha local (no la de UTC)'
);
select isnt(
  app.hoy('2026-11-28 23:30:00-05'::timestamptz),
  ('2026-11-28 23:30:00-05'::timestamptz at time zone 'UTC')::date,
  'app.hoy() difiere de la fecha UTC (29/11) en ese instante'
);
select is(
  app.hoy('2026-11-29 00:30:00-05'::timestamptz),
  '2026-11-29'::date,
  'pasada la medianoche local, app.hoy() avanza al día siguiente'
);
select is(
  app.ahora_local('2026-11-29 04:30:00+00'::timestamptz),
  '2026-11-28 23:30:00'::timestamp,
  'app.ahora_local() convierte a la hora de Ecuador'
);
select is(app.hoy(), (now() at time zone 'America/Guayaquil')::date, 'app.hoy() sin argumento usa el instante actual');
reset timezone;

-- ---------------------------------------------------------------------------
-- Datos de prueba (ficticios)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-000000000001', 'admin.prueba@ejemplo.test'),
  ('00000000-0000-4000-a000-000000000002', 'recepcion.prueba@ejemplo.test'),
  ('00000000-0000-4000-a000-000000000003', 'tecnico.prueba@ejemplo.test'),
  ('00000000-0000-4000-a000-000000000004', 'inactivo.prueba@ejemplo.test'),
  ('00000000-0000-4000-a000-000000000005', 'sinperfil.prueba@ejemplo.test');

insert into public.perfil_usuario (id, nombre, rol, area, activo) values
  ('00000000-0000-4000-a000-000000000001', 'Ana Admin Prueba', 'admin', null, true),
  ('00000000-0000-4000-a000-000000000002', 'Rita Recepción Prueba', 'recepcion', null, true),
  ('00000000-0000-4000-a000-000000000003', 'Tomás Técnico Prueba', 'tecnico', 'LAB', true),
  ('00000000-0000-4000-a000-000000000004', 'Iván Inactivo Prueba', 'admin', null, false);

-- Restricciones
select throws_ok(
  $$ insert into public.perfil_usuario (id, nombre, rol) values ('00000000-0000-4000-a000-000000000005', 'X', 'jefe') $$,
  '23514', null, 'rechaza un rol inválido'
);
select throws_ok(
  $$ insert into public.perfil_usuario (id, nombre, rol) values ('00000000-0000-4000-a000-000000000005', 'X', 'tecnico') $$,
  '23514', null, 'un técnico sin área es rechazado'
);
select throws_ok(
  $$ insert into public.perfil_usuario (id, nombre, rol) values ('00000000-0000-4000-a000-000000000005', '   ', 'recepcion') $$,
  '23514', null, 'rechaza un nombre vacío'
);
select throws_ok(
  $$ insert into public.perfil_usuario (id, nombre, rol, area) values ('00000000-0000-4000-a000-000000000005', 'X', 'tecnico', 'XYZ') $$,
  '23503', null, 'rechaza un área inexistente'
);

-- ---------------------------------------------------------------------------
-- Como recepción
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-a000-000000000002","role":"authenticated"}';

select is(app.rol_actual(), 'recepcion', 'rol_actual() de recepción');
select is(app.es_admin(), false, 'recepción no es admin');
select is(app.area_actual(), null, 'recepción no tiene área');
select results_eq(
  'select id from public.perfil_usuario',
  $$ values ('00000000-0000-4000-a000-000000000002'::uuid) $$,
  'recepción solo ve su propio perfil'
);
select is_empty(
  $$ update public.perfil_usuario set rol = 'admin'
     where id = '00000000-0000-4000-a000-000000000002' returning id $$,
  'RLS rechaza que recepción cambie su propio rol vía API'
);
select throws_ok(
  $$ insert into public.perfil_usuario (id, nombre, rol) values ('00000000-0000-4000-a000-000000000005', 'Nuevo', 'admin') $$,
  '42501', null, 'recepción no puede crear perfiles'
);
select throws_ok(
  $$ delete from public.perfil_usuario where id = '00000000-0000-4000-a000-000000000002' $$,
  '42501', null, 'DELETE en perfil_usuario está revocado'
);
select throws_ok(
  $$ select app.exigir_rol('admin') $$,
  '42501', 'No tiene permisos para realizar esta operación.', 'exigir_rol(admin) rechaza a recepción'
);

-- ---------------------------------------------------------------------------
-- Como técnico
-- ---------------------------------------------------------------------------
set local request.jwt.claims = '{"sub":"00000000-0000-4000-a000-000000000003","role":"authenticated"}';
select is(app.area_actual(), 'LAB', 'area_actual() del técnico de laboratorio');
select is(app.tiene_rol('admin', 'tecnico'), true, 'tiene_rol() acepta varios roles');

-- ---------------------------------------------------------------------------
-- Usuario inactivo y usuario sin perfil: sin permisos
-- ---------------------------------------------------------------------------
set local request.jwt.claims = '{"sub":"00000000-0000-4000-a000-000000000004","role":"authenticated"}';
select is(app.es_admin(), false, 'un admin inactivo pierde los permisos');

set local request.jwt.claims = '{"sub":"00000000-0000-4000-a000-000000000005","role":"authenticated"}';
select is(app.rol_actual(), null, 'un usuario sin perfil no tiene rol');

-- ---------------------------------------------------------------------------
-- Como admin
-- ---------------------------------------------------------------------------
set local request.jwt.claims = '{"sub":"00000000-0000-4000-a000-000000000001","role":"authenticated","amr":[{"method":"password","timestamp":1}]}';
select is((select count(*)::int from public.perfil_usuario where id::text like '00000000-0000-4000-a000-%'), 4, 'admin ve todos los perfiles');
select lives_ok(
  $$ select app.exigir_rol('admin') $$,
  'exigir_rol(admin) deja pasar al admin'
);
select results_eq(
  $$ update public.perfil_usuario set rol = 'tecnico', area = 'ECO'
     where id = '00000000-0000-4000-a000-000000000002' returning rol $$,
  array['tecnico'],
  'admin puede cambiar el rol de otro usuario'
);
select throws_ok(
  $$ update public.perfil_usuario set rol = 'recepcion' where id = '00000000-0000-4000-a000-000000000001' $$,
  '42501', 'No puede cambiar su propio rol ni desactivar su propia cuenta.', 'admin no puede quitarse su propio rol'
);
select throws_ok(
  $$ update public.perfil_usuario set activo = false where id = '00000000-0000-4000-a000-000000000001' $$,
  '42501', 'No puede cambiar su propio rol ni desactivar su propia cuenta.', 'admin no puede desactivarse a sí mismo'
);

-- ---------------------------------------------------------------------------
-- Anónimo
-- ---------------------------------------------------------------------------
reset request.jwt.claims;
reset role;
set local role anon;
select throws_ok(
  'select * from public.perfil_usuario',
  '42501', null, 'anon no puede leer perfil_usuario'
);

select * from finish();
rollback;
