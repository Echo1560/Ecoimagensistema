-- =============================================================================
-- TITA-287 — Auditar el cambio de correo y contraseña de una cuenta.
--
-- Esos cambios ocurren en Auth (auth.users), que no tiene trigger de auditoría.
-- La Edge Function `admin-usuarios` los anota con esta RPC: actor (x-actor-id),
-- cuenta afectada y qué se cambió. Nunca recibe el correo ni la contraseña.
-- Reversión: supabase/rollbacks/20261224020000_usuarios_auditar_acceso.down.sql
-- =============================================================================
create function public.registrar_cambio_acceso(p_id uuid, p_correo boolean, p_clave boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor uuid := app.actor_actual();
begin
  if not (coalesce(p_correo, false) or coalesce(p_clave, false)) then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'No se indicó qué se cambió.';
  end if;
  if not exists (select 1 from public.perfil_usuario p where p.id = p_id) then
    raise exception using errcode = 'P0002', hint = 'NO_ENCONTRADO',
      message = 'No se encontró el usuario.';
  end if;

  insert into public.audit_log (tabla, registro_id, accion, antes, despues, usuario_id)
  values (
    'public.perfil_usuario', p_id::text, 'UPDATE',
    jsonb_build_object('id', p_id),
    jsonb_strip_nulls(jsonb_build_object(
      'id', p_id,
      'correo_cambiado', case when p_correo then true end,
      'contrasena_cambiada', case when p_clave then true end
    )),
    v_actor
  );
end;
$$;
comment on function public.registrar_cambio_acceso(uuid, boolean, boolean) is 'Solo service role (Edge Function admin-usuarios). Anota en audit_log que se cambió el correo y/o la contraseña de una cuenta, sin guardar sus valores.';
revoke all on function public.registrar_cambio_acceso(uuid, boolean, boolean) from public, anon, authenticated;
grant execute on function public.registrar_cambio_acceso(uuid, boolean, boolean) to service_role;
