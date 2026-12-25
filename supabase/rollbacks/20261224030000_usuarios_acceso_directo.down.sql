-- Reversión de 20261224030000_usuarios_acceso_directo.sql. Las filas ya
-- escritas en audit_log se conservan (es inmutable).
drop trigger ecoimagen_sin_cambio_directo_correo on auth.users;
drop trigger ecoimagen_sin_cambio_directo_clave on auth.users;
drop trigger ecoimagen_auditar_correo on auth.users;
drop trigger ecoimagen_auditar_clave on auth.users;
drop function app.tg_auth_sin_cambio_directo();
drop function app.tg_auth_auditar_acceso();
drop function public.anunciar_cambio_acceso(uuid, boolean, boolean);
drop table app.aviso_cambio_acceso;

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
