-- =============================================================================
-- TITA-288 — Una sesión de PIN no cambia credenciales ni elimina cuentas.
--
-- El correo y la contraseña solo cambian por la Edge Function `admin-usuarios`
-- (API de administración de Auth). `PUT /auth/v1/user` se rechaza en la base,
-- así vale igual en la nube y en la instalación local, sea cual sea la
-- configuración de GoTrue. Huellas que deja GoTrue (verificadas en v2.199):
--   * cambio de correo directo: escribe `email_change` (la API de administración
--     escribe solo `email`);
--   * cambio de contraseña: escribe `reauthentication_token` junto con
--     `encrypted_password` (el re-cifrado al iniciar sesión, no).
-- La auditoría del cambio pasa a un trigger en auth.users: la Edge Function
-- anuncia el actor antes de cambiar (public.anunciar_cambio_acceso). Una
-- contraseña nueva escrita por Auth sin anuncio se rechaza: mirar solo las
-- sesiones no basta, porque GoTrue valida la sesión antes de abrir la
-- transacción y un cierre de sesión en paralelo deja la cuenta sin ninguna.
-- Además, la cuenta no debe conservar sesiones (la API de administración las
-- cierra todas), por si queda un anuncio sin usar. Por eso el panel de Supabase
-- y la API de administración sin anuncio no cambian contraseñas; el SQL directo
-- (crear-admin.sh, usuarios demo) sí.
-- Reversión: supabase/rollbacks/20261224030000_usuarios_acceso_directo.down.sql
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Bloqueo del cambio directo.
-- -----------------------------------------------------------------------------
create function app.tg_auth_sin_cambio_directo()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_argv[0] = 'clave'
     and not exists (select 1 from auth.sessions s where s.user_id = new.id) then
    return null;
  end if;
  raise exception using
    errcode = '42501',
    message = 'El correo y la contraseña se cambian desde la pantalla de Usuarios.',
    hint = 'PERMISO_DENEGADO';
end;
$$;
revoke all on function app.tg_auth_sin_cambio_directo() from public;

create trigger ecoimagen_sin_cambio_directo_correo
  before update of email_change on auth.users
  for each row
  when (coalesce(new.email_change, '') <> '' and new.email_change is distinct from old.email_change)
  execute function app.tg_auth_sin_cambio_directo('correo');

-- Diferido: se evalúa al confirmar, cuando Auth ya cerró las sesiones.
create constraint trigger ecoimagen_sin_cambio_directo_clave
  after update of reauthentication_token on auth.users
  deferrable initially deferred
  for each row
  when (new.encrypted_password is distinct from old.encrypted_password)
  execute function app.tg_auth_sin_cambio_directo('clave');

-- -----------------------------------------------------------------------------
-- 2. Auditoría en auth.users, venga de donde venga (sin valores).
-- -----------------------------------------------------------------------------
-- Ids como texto a propósito: app.historial_de_usuario cuenta toda columna uuid
-- y un aviso pendiente no es historial de la cuenta.
create table app.aviso_cambio_acceso (
  usuario_id text not null,
  campo      text not null constraint aviso_cambio_acceso_campo_valido check (campo in ('correo', 'clave')),
  actor_id   text not null,
  vence      timestamptz not null,
  primary key (usuario_id, campo)
);
comment on table app.aviso_cambio_acceso is 'Quién está por cambiar el correo o la contraseña de una cuenta (TITA-288). Lo consume el trigger de auditoría de auth.users; dura 1 minuto.';
alter table app.aviso_cambio_acceso enable row level security;
revoke all on app.aviso_cambio_acceso from public, anon, authenticated, service_role;

create function app.tg_auth_auditar_acceso()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campo text := tg_argv[0];
  v_actor text;
begin
  delete from app.aviso_cambio_acceso a
  where a.usuario_id = new.id::text and a.campo = v_campo and a.vence > now()
  returning a.actor_id into v_actor;

  if v_actor is null and v_campo = 'clave' then
    raise exception using errcode = '42501', hint = 'PERMISO_DENEGADO',
      message = 'El correo y la contraseña se cambian desde la pantalla de Usuarios.';
  end if;

  insert into public.audit_log (tabla, registro_id, accion, antes, despues, usuario_id)
  values (
    'public.perfil_usuario', new.id::text, 'UPDATE',
    jsonb_build_object('id', new.id),
    jsonb_build_object(
      'id', new.id,
      case v_campo when 'correo' then 'correo_cambiado' else 'contrasena_cambiada' end, true
    ),
    v_actor::uuid
  );
  return null;
end;
$$;
revoke all on function app.tg_auth_auditar_acceso() from public;

create trigger ecoimagen_auditar_correo
  after update of email on auth.users
  for each row
  when (new.email is distinct from old.email)
  execute function app.tg_auth_auditar_acceso('correo');

create trigger ecoimagen_auditar_clave
  after update of reauthentication_token on auth.users
  for each row
  when (new.encrypted_password is distinct from old.encrypted_password)
  execute function app.tg_auth_auditar_acceso('clave');

drop function public.registrar_cambio_acceso(uuid, boolean, boolean);

create function public.anunciar_cambio_acceso(p_id uuid, p_correo boolean, p_clave boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor uuid := app.actor_actual();
begin
  if v_actor is null then
    raise exception using errcode = '42501', hint = 'ACTOR_REQUERIDO',
      message = 'No se pudo identificar quién hace el cambio.';
  end if;
  if not (coalesce(p_correo, false) or coalesce(p_clave, false)) then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'No se indicó qué se va a cambiar.';
  end if;
  if not exists (select 1 from public.perfil_usuario p where p.id = p_id) then
    raise exception using errcode = 'P0002', hint = 'NO_ENCONTRADO',
      message = 'No se encontró el usuario.';
  end if;

  insert into app.aviso_cambio_acceso (usuario_id, campo, actor_id, vence)
  select p_id::text, c.campo, v_actor::text, now() + interval '1 minute'
  from (values ('correo', p_correo), ('clave', p_clave)) as c (campo, cambia)
  where c.cambia
  on conflict (usuario_id, campo) do update
    set actor_id = excluded.actor_id, vence = excluded.vence;
end;
$$;
comment on function public.anunciar_cambio_acceso(uuid, boolean, boolean) is 'Solo service role (Edge Function admin-usuarios). Llamarla antes de cambiar correo y/o contraseña en Auth para que la auditoría registre al actor.';
revoke all on function public.anunciar_cambio_acceso(uuid, boolean, boolean) from public, anon, authenticated;
grant execute on function public.anunciar_cambio_acceso(uuid, boolean, boolean) to service_role;

-- -----------------------------------------------------------------------------
-- 3. Eliminar una cuenta exige sesión con contraseña.
-- -----------------------------------------------------------------------------
create or replace function public.eliminar_usuario(p_id uuid, p_solo_revisar boolean default false)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_yo        uuid := auth.uid();
  v_rol_yo    text;
  v_rol       text;
  v_historial text[];
begin
  -- Mismo candado que el trigger: el rol del llamante se lee ya serializado.
  perform pg_advisory_xact_lock(hashtext('perfil_usuario:admins'));

  v_rol_yo := app.rol_actual();
  if v_rol_yo is null or v_rol_yo not in ('admin', 'dueno') then
    raise exception using errcode = '42501', hint = 'PERMISO_DENEGADO',
      message = 'No tiene permisos para realizar esta operación.';
  end if;
  if p_id = v_yo then
    raise exception using errcode = '42501', hint = 'PERMISO_DENEGADO',
      message = 'No puede eliminar su propia cuenta.';
  end if;

  -- TITA-288: una sesión nacida de un PIN no elimina cuentas (revisar sí puede).
  if not p_solo_revisar and app.inicio_con_contrasena() is null then
    raise exception using errcode = '42501', hint = 'REQUIERE_CONTRASENA',
      message = 'Para eliminar una cuenta debe iniciar sesión con su correo y contraseña.';
  end if;

  -- El candado en auth.users frena altas concurrentes que referencien la cuenta.
  perform 1 from auth.users u where u.id = p_id for update;
  select p.rol into v_rol from public.perfil_usuario p where p.id = p_id for update;
  if not found then
    raise exception using errcode = 'P0002', hint = 'NO_ENCONTRADO',
      message = 'No se encontró el usuario.';
  end if;
  if v_rol = 'admin' and v_rol_yo <> 'admin' then
    raise exception using errcode = '42501', hint = 'PERMISO_DENEGADO',
      message = 'Solo un Administrador puede eliminar cuentas de Administrador.';
  end if;
  -- Quien elimina es un admin activo distinto, o la cuenta no es admin: siempre
  -- queda al menos un Administrador activo.

  v_historial := app.historial_de_usuario(p_id);
  if p_solo_revisar or cardinality(v_historial) > 0 then
    return jsonb_build_object('eliminado', false, 'historial', to_jsonb(v_historial));
  end if;

  perform set_config('app.eliminando_usuario', 'si', true);
  delete from public.perfil_usuario where id = p_id;
  perform set_config('app.eliminando_usuario', '', true);
  delete from auth.users where id = p_id;

  return jsonb_build_object('eliminado', true, 'historial', '[]'::jsonb);
end;
$$;
