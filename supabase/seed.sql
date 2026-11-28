-- =============================================================================
-- M0-08 — Datos de demostración (SOLO desarrollo local y CI).
--
-- `supabase db reset` carga este archivo después de las migraciones
-- (config.toml → [db.seed]). `supabase db push` NO lo aplica: en la nube no
-- existen estos usuarios.
--
-- TODO es ficticio: nombres inventados, correos @ejemplo.test (dominio
-- reservado, RFC 2606) y cédulas inventadas con dígito verificador válido.
-- La contraseña es pública y solo sirve para la demo local (ver README).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Usuarios demo: uno por rol (y un técnico por área).
-- Contraseña de todos: Demo2026!
-- -----------------------------------------------------------------------------
create temporary table seed_usuario (
  id     uuid primary key,
  email  text not null unique,
  nombre text not null,
  rol    text not null,
  area   text,
  registro_profesional text
);

insert into seed_usuario (id, email, nombre, rol, area, registro_profesional) values
  ('00000000-0000-4000-8000-000000000001', 'admin@ejemplo.test',       'Andrea Demo Administradora', 'admin',     null,  null),
  ('00000000-0000-4000-8000-000000000002', 'recepcion@ejemplo.test',   'Rubén Demo Recepción',       'recepcion', null,  null),
  ('00000000-0000-4000-8000-000000000003', 'laboratorio@ejemplo.test', 'Lucía Demo Laboratorista',   'tecnico',   'LAB', 'DEMO-LAB-0001'),
  ('00000000-0000-4000-8000-000000000004', 'ecografia@ejemplo.test',   'Esteban Demo Ecografista',   'tecnico',   'ECO', 'DEMO-ECO-0001'),
  ('00000000-0000-4000-8000-000000000005', 'rx@ejemplo.test',          'Ramiro Demo Radiólogo',      'tecnico',   'RX',  'DEMO-RX-0001'),
  ('00000000-0000-4000-8000-000000000006', 'dental@ejemplo.test',      'Diana Demo Radiología Dental','tecnico',  'DEN', 'DEMO-DEN-0001');

-- Supabase Auth exige las columnas de token como '' (no NULL) para poder
-- iniciar sesión, y una identidad 'email' por usuario.
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change,
  email_change_token_current, phone_change, phone_change_token, reauthentication_token
)
select
  '00000000-0000-0000-0000-000000000000', s.id, 'authenticated', 'authenticated', s.email,
  extensions.crypt('Demo2026!', extensions.gen_salt('bf')), now(),
  '{"provider":"email","providers":["email"]}'::jsonb,
  jsonb_build_object('nombre', s.nombre),
  now(), now(),
  '', '', '', '', '', '', '', ''
from seed_usuario s;

insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
select
  s.id, s.id, s.id::text, 'email',
  jsonb_build_object('sub', s.id::text, 'email', s.email, 'email_verified', true),
  now(), now(), now()
from seed_usuario s;

insert into public.perfil_usuario (id, nombre, rol, area, registro_profesional)
select s.id, s.nombre, s.rol, s.area, s.registro_profesional
from seed_usuario s;

-- -----------------------------------------------------------------------------
-- Pacientes ficticios (10). La tabla `paciente` se crea en M1-01; mientras no
-- exista este bloque no hace nada. Columnas según el ER de docs/PLAN.md §2.
-- Cédulas inventadas con dígito verificador módulo 10 válido.
-- -----------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.paciente') is null then
    raise notice 'seed: public.paciente aún no existe (M1-01); se omiten los pacientes demo.';
    return;
  end if;

  execute $sql$
    insert into public.paciente
      (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono, correo, direccion, representante)
    values
      ('CEDULA', '1331106656', 'María Fernanda', 'Zambrano Ficticio', 'F', date '1988-03-14', '0990000001', 'maria.zambrano@ejemplo.test', 'Calle Pichincha y Sucre, Rocafuerte', null),
      ('CEDULA', '1340351731', 'José Luis',      'Mendoza Inventado', 'M', date '1975-11-02', '0990000002', null,                           'Barrio San Pedro, Rocafuerte',         null),
      ('CEDULA', '1334590815', 'Carmen Rosa',    'Vera Demo',         'F', date '1960-07-21', '0990000003', 'carmen.vera@ejemplo.test',     'Av. Eloy Alfaro, Rocafuerte',          null),
      ('CEDULA', '1316669520', 'Luis Alberto',   'Cedeño Prueba',     'M', date '1992-01-30', '0990000004', null,                           'Sitio Resbalón, Rocafuerte',           null),
      ('CEDULA', '1305933606', 'Ana Gabriela',   'Loor Ficticia',     'F', date '2001-09-09', '0990000005', 'ana.loor@ejemplo.test',        'Calle Bolívar, Rocafuerte',            null),
      ('CEDULA', '1312664434', 'Mateo',          'Intriago Demo',     'M', date '2018-05-17', '0990000006', null,                           'Calle Olmedo, Rocafuerte',             'Patricia Intriago Demo (madre)'),
      ('CEDULA', '0953884756', 'Pedro Antonio',  'Alcívar Inventado', 'M', date '1983-12-05', '0990000007', null,                           'Portoviejo',                           null),
      ('CEDULA', '1710331115', 'Sofía',          'Moreira Prueba',    'F', date '1995-04-25', '0990000008', 'sofia.moreira@ejemplo.test',   'Charapotó',                            null),
      ('CEDULA', '1309510608', 'Rosa Elena',     'Pico Ficticia',     'F', date '1949-08-12', '0990000009', null,                           'Sitio El Ceibal, Rocafuerte',          null),
      ('PASAPORTE', 'DEMO12345', 'John',         'Example Demo',      'M', date '1980-02-29', '0990000010', 'john.example@ejemplo.test',    'Crucita',                              null)
  $sql$;
end;
$$;

drop table seed_usuario;
