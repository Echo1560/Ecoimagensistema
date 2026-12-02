-- pgTAP — TITA-191: trigger de rol único, tg_paciente_validar sin SECURITY
-- DEFINER y columnas de paciente visibles para técnicos.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(22);

-- ---------------------------------------------------------------------------
-- 1. Un solo trigger de rol
-- ---------------------------------------------------------------------------
select hasnt_function('app', 'tg_exigir_admin', 'ya no existe app.tg_exigir_admin()');
select is(
  (select t.tgfoid::regprocedure::text from pg_trigger t
   where t.tgrelid = 'public.servicio'::regclass and t.tgname = 'servicio_solo_admin'),
  'app.tg_exigir_rol()',
  'servicio_solo_admin usa app.tg_exigir_rol'
);
select is(
  (select t.tgnargs::int || ':' || encode(t.tgargs, 'escape') from pg_trigger t
   where t.tgrelid = 'public.servicio'::regclass and t.tgname = 'servicio_solo_admin'),
  '1:admin\000',
  'servicio_solo_admin exige solo el rol admin'
);

-- ---------------------------------------------------------------------------
-- 2. tg_paciente_validar sin SECURITY DEFINER
-- ---------------------------------------------------------------------------
select is(
  (select prosecdef from pg_proc where oid = 'app.tg_paciente_validar()'::regprocedure),
  false,
  'app.tg_paciente_validar no es SECURITY DEFINER'
);

-- ---------------------------------------------------------------------------
-- Usuarios de prueba (ficticios)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-b191-000000000001', 'admin.priv@ejemplo.test'),
  ('00000000-0000-4000-b191-000000000002', 'recepcion.priv@ejemplo.test'),
  ('00000000-0000-4000-b191-000000000003', 'lab.priv@ejemplo.test'),
  ('00000000-0000-4000-b191-000000000004', 'rx.priv@ejemplo.test'),
  ('00000000-0000-4000-b191-000000000005', 'inactivo.priv@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area, activo) values
  ('00000000-0000-4000-b191-000000000001', 'Admin Privilegio Prueba', 'admin', null, true),
  ('00000000-0000-4000-b191-000000000002', 'Recepción Privilegio Prueba', 'recepcion', null, true),
  ('00000000-0000-4000-b191-000000000003', 'Laboratorio Privilegio Prueba', 'tecnico', 'LAB', true),
  ('00000000-0000-4000-b191-000000000004', 'Rayos X Privilegio Prueba', 'tecnico', 'RX', true),
  ('00000000-0000-4000-b191-000000000005', 'Inactivo Privilegio Prueba', 'tecnico', 'ECO', false);

-- Recepción registra al paciente: la validación funciona sin privilegios
-- elevados (duplicados, created_by).
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-b191-000000000002","role":"authenticated"}';
select lives_ok(
  $$ insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento,
                                  telefono, correo, direccion, representante)
     values ('PASAPORTE', 'PRIV191A', 'Ana', 'Privilegio Ficticia', 'F', date '1992-04-10',
             '0991910191', 'ana.ficticia@ejemplo.test', 'Calle Falsa 191', 'Madre Ficticia') $$,
  'recepción registra un paciente con el trigger sin SECURITY DEFINER'
);
select is(
  (select created_by from public.paciente where identificacion = 'PRIV191A'),
  '00000000-0000-4000-b191-000000000002'::uuid,
  'created_by se fija con app.actor_actual() sin SECURITY DEFINER'
);
select throws_ok(
  $$ insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono)
     values ('PASAPORTE', 'priv191a', 'Otra', 'Persona Ficticia', 'M', date '1990-01-01', '0991910192') $$,
  'P0001', 'Ya existe un paciente registrado con esa identificación.',
  'el duplicado se detecta con los permisos de recepción'
);

-- ---------------------------------------------------------------------------
-- 3. Columnas visibles
-- ---------------------------------------------------------------------------
select is(
  array(select column_name::text from information_schema.columns
        where table_schema = 'public' and table_name = 'paciente_basico' order by ordinal_position),
  array['id', 'tipo_identificacion', 'identificacion', 'nombres', 'apellidos', 'sexo', 'fecha_nacimiento', 'edad'],
  'paciente_basico solo tiene datos de identificación y edad'
);

-- Recepción y admin ven la ficha completa.
select is(
  (select telefono || '|' || correo || '|' || direccion || '|' || representante
   from public.paciente where identificacion = 'PRIV191A'),
  '0991910191|ana.ficticia@ejemplo.test|Calle Falsa 191|Madre Ficticia',
  'recepción lee contacto, dirección y representante'
);
select ok(
  (select count(*) = 1 from public.paciente_basico where identificacion = 'PRIV191A'),
  'recepción también puede usar paciente_basico'
);

set local request.jwt.claims = '{"sub":"00000000-0000-4000-b191-000000000001","role":"authenticated"}';
select is(
  (select telefono || '|' || direccion from public.paciente where identificacion = 'PRIV191A'),
  '0991910191|Calle Falsa 191',
  'el admin lee contacto y dirección'
);

-- Técnico de Laboratorio
set local request.jwt.claims = '{"sub":"00000000-0000-4000-b191-000000000003","role":"authenticated"}';
select is_empty(
  $$ select telefono, correo, direccion, representante from public.paciente $$,
  'el técnico de laboratorio no lee contacto ni dirección de la tabla'
);
select is_empty(
  $$ select * from public.buscar_pacientes('PRIV191A') $$,
  'buscar_pacientes (tabla completa) no devuelve nada al técnico'
);
select is(
  (select nombres || ' ' || apellidos || '|' || sexo || '|' || fecha_nacimiento || '|' || (edad is not null)
   from public.paciente_basico where identificacion = 'PRIV191A'),
  'Ana Privilegio Ficticia|F|1992-04-10|true',
  'el técnico identifica al paciente con paciente_basico (nombre, sexo, nacimiento, edad)'
);
select throws_ok(
  $$ select telefono from public.paciente_basico $$,
  '42703', null,
  'paciente_basico no expone el teléfono'
);
select throws_ok(
  $$ select direccion from public.paciente_basico $$,
  '42703', null,
  'paciente_basico no expone la dirección'
);
select throws_ok(
  $$ update public.paciente_basico set nombres = 'Cambio' where identificacion = 'PRIV191A' $$,
  '42501', null,
  'paciente_basico no se puede escribir'
);

-- Técnico de Rayos X
set local request.jwt.claims = '{"sub":"00000000-0000-4000-b191-000000000004","role":"authenticated"}';
select is_empty(
  $$ select correo from public.paciente where identificacion = 'PRIV191A' $$,
  'el técnico de rayos X no lee el correo'
);
select ok(
  (select count(*) = 1 from public.paciente_basico where identificacion = 'PRIV191A'),
  'el técnico de rayos X ve al paciente en paciente_basico'
);

-- Usuario inactivo
set local request.jwt.claims = '{"sub":"00000000-0000-4000-b191-000000000005","role":"authenticated"}';
select is_empty($$ select * from public.paciente_basico $$, 'un usuario inactivo no ve paciente_basico');

-- anon
reset request.jwt.claims;
reset role;
set local role anon;
select throws_ok('select * from public.paciente_basico', '42501', null, 'anon no puede leer paciente_basico');
reset role;
select ok(
  (select security_barrier from pg_class c
     cross join lateral (select coalesce('security_barrier=true' = any (c.reloptions), false) as security_barrier) x
   where c.oid = 'public.paciente_basico'::regclass),
  'paciente_basico es security_barrier'
);

select * from finish();
rollback;
