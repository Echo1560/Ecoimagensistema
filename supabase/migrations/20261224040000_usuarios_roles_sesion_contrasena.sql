-- =============================================================================
-- TITA-289 — Una sesión de PIN no cambia roles ni activa cuentas.
--
--   * Con JWT de usuario (PATCH/POST directo a perfil_usuario), cambiar `rol` o
--     `activo` y dar de alta un perfil exige sesión con contraseña (claim amr).
--     La service role (Edge Function `admin-usuarios`) no tiene `auth.uid()`:
--     la función exige lo mismo sobre el token del llamante. SQL directo, igual
--     que antes.
--   * Si el cambio de correo o contraseña falla, `admin-usuarios` retira su
--     aviso para que no quede vivo durante 1 minuto.
-- Reversión: supabase/rollbacks/20261224040000_usuarios_roles_sesion_contrasena.down.sql
-- =============================================================================
create function app.tg_perfil_usuario_exigir_contrasena()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or app.inicio_con_contrasena() is not null then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if new.rol is not distinct from old.rol and new.activo is not distinct from old.activo then
      return new;
    end if;
  end if;
  raise exception using
    errcode = '42501',
    message = 'Para cambiar roles, activar o crear cuentas debe iniciar sesión con su correo y contraseña.',
    hint = 'REQUIERE_CONTRASENA';
end;
$$;
revoke all on function app.tg_perfil_usuario_exigir_contrasena() from public;

create trigger perfil_usuario_exigir_contrasena
  before insert or update on public.perfil_usuario
  for each row execute function app.tg_perfil_usuario_exigir_contrasena();

create function public.retirar_anuncio_cambio_acceso(p_id uuid)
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
  delete from app.aviso_cambio_acceso a
  where a.usuario_id = p_id::text and a.actor_id = v_actor::text;
end;
$$;
comment on function public.retirar_anuncio_cambio_acceso(uuid) is 'Solo service role (Edge Function admin-usuarios). Borra el aviso propio cuando el cambio de correo o contraseña no llegó a hacerse.';
revoke all on function public.retirar_anuncio_cambio_acceso(uuid) from public, anon, authenticated;
grant execute on function public.retirar_anuncio_cambio_acceso(uuid) to service_role;
