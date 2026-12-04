-- =============================================================================
-- M1-07 — Adjunto de la orden médica externa (RF-08, P-08). Requisito de
-- seguridad de la revisión de M1-03 (PR #25):
--   * Bucket `adjuntos-orden` PRIVADO; el acceso es solo por URL firmada.
--   * Solo PDF o imagen (JPG, PNG, WEBP), máximo 5 MB (lo aplica Storage).
--   * La ruta no la elige el cliente a su antojo: debe ser `<uid>/<uuid>.<ext>`
--     (carpeta = usuario que sube, nombre = UUID); cualquier otra se rechaza
--     al subir y al crear la orden.
--   * public.orden.adjunto_orden solo acepta rutas con ese formato que existan
--     en el bucket.
--   * Sin UPDATE ni DELETE: un adjunto subido no se reemplaza ni se borra.
-- Reversión: supabase/rollbacks/20261202220000_adjunto_orden.down.sql
-- =============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'adjuntos-orden', 'adjuntos-orden', false, 5242880,
  array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public = false,
      file_size_limit = 5242880,
      allowed_mime_types = array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];

-- Formato de ruta permitido: <uuid del usuario>/<uuid>.<pdf|jpg|jpeg|png|webp>
create function app.adjunto_orden_ruta_valida(p_ruta text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    p_ruta ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|jpeg|png|webp)$',
    false
  );
$$;
comment on function app.adjunto_orden_ruta_valida(text) is 'true si la ruta del adjunto tiene el formato <uid>/<uuid>.<pdf|jpg|jpeg|png|webp>.';

-- Subir y leer (para URL firmada): solo admin y recepción, en su propia carpeta
-- al subir. Sin políticas de UPDATE/DELETE.
create policy adjuntos_orden_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'adjuntos-orden'
    and app.tiene_rol('admin', 'recepcion')
    and app.adjunto_orden_ruta_valida(name)
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy adjuntos_orden_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'adjuntos-orden'
    and app.tiene_rol('admin', 'recepcion')
  );

-- La orden solo referencia adjuntos con ruta válida que existen en el bucket.
create function app.tg_orden_validar_adjunto()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.adjunto_orden is null then
    return new;
  end if;
  if not app.adjunto_orden_ruta_valida(new.adjunto_orden) then
    raise exception using errcode = '22023',
      message = 'El adjunto de la orden no es válido. Solo se admite un PDF o una imagen subida por el sistema.',
      hint = 'DATO_INVALIDO';
  end if;
  if not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'adjuntos-orden' and o.name = new.adjunto_orden
  ) then
    raise exception using errcode = '22023',
      message = 'El adjunto de la orden no existe. Vuelva a subir el archivo.',
      hint = 'DATO_INVALIDO';
  end if;
  return new;
end;
$$;
revoke execute on function app.tg_orden_validar_adjunto() from public, anon, authenticated;

create trigger orden_validar_adjunto
  before insert or update of adjunto_orden on public.orden
  for each row execute function app.tg_orden_validar_adjunto();
