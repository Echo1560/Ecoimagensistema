#!/usr/bin/env bash
# Imprime el SQL que crea (o pone al día) en la nube las 7 cuentas demo
# @ejemplo.test, una por rol y un técnico por área, igual que supabase/seed.sql.
# Es idempotente: si la cuenta ya existe, le vuelve a poner la contraseña y
# completa su perfil sin duplicar nada.
#
# Entrada (variable de entorno): DEMO_USUARIOS_CLAVE, la contraseña de las 7
# cuentas en la nube. NO es la contraseña pública de la demo local (Demo2026!).
# OJO: la salida contiene la contraseña. Pásela directo a la base de datos; no
# la guarde en el repositorio ni la muestre en logs. Ver docs/guia-demo.md.
set -euo pipefail

clave="${DEMO_USUARIOS_CLAVE:-}"

# Va dentro de un literal SQL: solo caracteres seguros. El mensaje de error
# nunca incluye el valor recibido.
if ! [[ "$clave" =~ ^[A-Za-z0-9_-]{16,72}$ ]]; then
  echo 'DEMO_USUARIOS_CLAVE falta o no es válida: entre 16 y 72 caracteres, solo letras, números, "-" y "_".' >&2
  exit 1
fi

cat <<SQL
do \$demo\$
declare
  r    record;
  v_id uuid;
begin
  for r in
    select * from (values
      ('admin@ejemplo.test',       'Andrea Demo Administradora',   'admin',     null,  null),
      ('dueno@ejemplo.test',       'Daniel Demo Dueño',            'dueno',     null,  'DEMO-DUE-0001'),
      ('recepcion@ejemplo.test',   'Rubén Demo Recepción',         'recepcion', null,  null),
      ('laboratorio@ejemplo.test', 'Lucía Demo Laboratorista',     'tecnico',   'LAB', 'DEMO-LAB-0001'),
      ('ecografia@ejemplo.test',   'Esteban Demo Ecografista',     'tecnico',   'ECO', 'DEMO-ECO-0001'),
      ('rx@ejemplo.test',          'Ramiro Demo Radiólogo',        'tecnico',   'RX',  'DEMO-RX-0001'),
      ('dental@ejemplo.test',      'Diana Demo Radiología Dental', 'tecnico',   'DEN', 'DEMO-DEN-0001')
    ) as t (email, nombre, rol, area, registro_profesional)
  loop
    select u.id into v_id from auth.users u where lower(u.email) = r.email;

    if v_id is null then
      v_id := gen_random_uuid();
      -- Supabase Auth exige las columnas de token como '' (no NULL) y una
      -- identidad 'email' por usuario (igual que seed.sql).
      insert into auth.users (
        instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
        raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
        confirmation_token, recovery_token, email_change_token_new, email_change,
        email_change_token_current, phone_change, phone_change_token, reauthentication_token
      ) values (
        '00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', r.email,
        extensions.crypt('$clave', extensions.gen_salt('bf')), now(),
        '{"provider":"email","providers":["email"]}'::jsonb,
        jsonb_build_object('nombre', r.nombre),
        now(), now(),
        '', '', '', '', '', '', '', ''
      );
      insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
      values (
        v_id, v_id, v_id::text, 'email',
        jsonb_build_object('sub', v_id::text, 'email', r.email, 'email_verified', true),
        now(), now(), now()
      );
    else
      update auth.users
         set encrypted_password = extensions.crypt('$clave', extensions.gen_salt('bf')),
             email_confirmed_at = coalesce(email_confirmed_at, now()),
             banned_until = null,
             updated_at = now()
       where id = v_id;
    end if;

    insert into public.perfil_usuario (id, nombre, rol, area, registro_profesional, activo)
    values (v_id, r.nombre, r.rol, r.area, r.registro_profesional, true)
    on conflict (id) do update
      set nombre = excluded.nombre,
          rol = excluded.rol,
          area = excluded.area,
          registro_profesional = excluded.registro_profesional,
          activo = true;
  end loop;
end
\$demo\$;
SQL
