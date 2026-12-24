-- Reversión de 20261224010000_usuarios_dueno_eliminar.sql
-- El grant a service_role sobre perfil_usuario se conserva: sin él
-- `admin-usuarios` responde «No tiene permisos».
drop function public.revocar_sesiones_usuario(uuid);
drop function public.correos_usuarios();
drop function public.correo_en_uso(text, uuid);
drop function public.eliminar_usuario(uuid, boolean);
drop function app.historial_de_usuario(uuid);

drop trigger perfil_usuario_sin_delete on public.perfil_usuario;
create trigger perfil_usuario_sin_delete
  before delete on public.perfil_usuario
  for each statement execute function app.tg_bloquear_borrado();
drop function app.tg_perfil_usuario_sin_delete();

drop trigger perfil_usuario_proteger_alta on public.perfil_usuario;
create or replace function app.tg_perfil_usuario_proteger()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.id is distinct from old.id then
    raise exception using
      errcode = '22023',
      message = 'No se puede cambiar el identificador de un usuario.';
  end if;

  if old.id = auth.uid() and (new.rol is distinct from old.rol or new.activo is distinct from old.activo) then
    raise exception using
      errcode = '42501',
      message = 'No puede cambiar su propio rol ni desactivar su propia cuenta.',
      hint = 'PERMISO_DENEGADO';
  end if;

  return new;
end;
$$;
