#!/bin/sh
# Crea el primer usuario Admin. Corre dentro de la red de Compose (imagen de Postgres).
# Entrada: ADMIN_EMAIL, ADMIN_NOMBRE, ADMIN_CLAVE (por variable de entorno, nunca por argumento).
set -eu
export PGHOST=db PGDATABASE=postgres PGUSER=postgres
[ -n "${ADMIN_EMAIL:-}" ] && [ -n "${ADMIN_CLAVE:-}" ] && [ -n "${ADMIN_NOMBRE:-}" ] || { echo "Faltan ADMIN_EMAIL, ADMIN_NOMBRE o ADMIN_CLAVE" >&2; exit 1; }
if [ "$(psql -X -At -c 'select count(*) from public.perfil_usuario')" != "0" ]; then
  echo "Ya existen usuarios: use la pantalla de Usuarios del sistema." >&2; exit 1
fi
# La clave se pasa a psql como variable (:'clave'), sin armar SQL con texto del usuario.
psql -X -q -v ON_ERROR_STOP=1 -v email="$ADMIN_EMAIL" -v nombre="$ADMIN_NOMBRE" -v clave="$ADMIN_CLAVE" <<'SQL'
begin;
with u as (
  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change,
    email_change_token_current, phone_change, phone_change_token, reauthentication_token)
  values ('00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated',
    lower(:'email'), extensions.crypt(:'clave', extensions.gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}'::jsonb, jsonb_build_object('nombre', :'nombre'),
    now(), now(), '', '', '', '', '', '', '', '')
  returning id, email),
i as (
  insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
  select id, id, id::text, 'email', jsonb_build_object('sub', id::text, 'email', email, 'email_verified', true), now(), now(), now()
  from u returning user_id)
insert into public.perfil_usuario (id, nombre, rol) select user_id, :'nombre', 'admin' from i;
commit;
SQL
echo "Admin creado. Cambie la clave en el primer ingreso."
