-- =============================================================================
-- M3-02 — Almacenamiento privado de archivos de estudios (RF-12, RNF-08,
-- RNF-09, RNF-18). Informes PDF e imágenes de Ecografía, Rayos X y Dental (y
-- PDF de equipos de Laboratorio).
--
--   * Bucket `estudios` PRIVADO: solo PDF, JPG y PNG, máximo 20 MB (lo aplica
--     Storage). Ruta generada por el sistema: `<estudio_id>/<uuid>.<ext>`.
--   * Subir: admin, o el técnico del área del estudio (estudio no ANULADO ni
--     ENTREGADO), por la API de Storage con la política INSERT. Después se
--     registra con public.registrar_archivo_estudio (tabla archivo_estudio).
--   * Leer: NO hay política SELECT para el bucket. Nadie puede firmar ni
--     descargar directamente. La única vía es la Edge Function
--     `url-archivo-estudio`, que llama a public.acceder_archivo_estudio con el
--     JWT del usuario (valida rol y área y deja la fila en acceso_expediente) y
--     solo entonces firma una URL de 60 segundos con la service role.
--   * Sin UPDATE ni DELETE: un archivo registrado no se reemplaza ni se borra.
--   * Seguimiento de la revisión de M0-05 (PR #7): la service role ya no puede
--     escribir directamente en audit_log ni en acceso_expediente.
--
-- Reversión: supabase/rollbacks/20261205120000_archivo_estudio.down.sql
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Bucket
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'estudios', 'estudios', false, 20971520,
  array['application/pdf', 'image/jpeg', 'image/png']
)
on conflict (id) do update
  set public = false,
      file_size_limit = 20971520,
      allowed_mime_types = array['application/pdf', 'image/jpeg', 'image/png'];

-- -----------------------------------------------------------------------------
-- Helpers
-- -----------------------------------------------------------------------------
-- Formato de ruta: <id del estudio>/<uuid>.<pdf|jpg|jpeg|png>
create function app.archivo_estudio_ruta_valida(p_ruta text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    p_ruta ~ '^[1-9][0-9]{0,17}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|jpeg|png)$',
    false
  );
$$;
comment on function app.archivo_estudio_ruta_valida(text) is 'true si la ruta tiene el formato <estudio_id>/<uuid>.<pdf|jpg|jpeg|png>.';

-- Id del estudio de una ruta válida; NULL si la ruta no es válida.
create function app.archivo_estudio_id_de_ruta(p_ruta text)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select case when app.archivo_estudio_ruta_valida(p_ruta)
              then split_part(p_ruta, '/', 1)::bigint end;
$$;
comment on function app.archivo_estudio_id_de_ruta(text) is 'Id del estudio (primera carpeta) de una ruta válida del bucket estudios; NULL si no es válida.';

-- La extensión debe corresponder al tipo MIME (sin WEBP en este bucket).
create function app.archivo_estudio_mime_coincide(p_ruta text, p_mimetype text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    case lower(substring(p_ruta from '\.([A-Za-z0-9]+)$'))
      when 'pdf'  then p_mimetype = 'application/pdf'
      when 'jpg'  then p_mimetype = 'image/jpeg'
      when 'jpeg' then p_mimetype = 'image/jpeg'
      when 'png'  then p_mimetype = 'image/png'
      else false
    end,
    false
  );
$$;
comment on function app.archivo_estudio_mime_coincide(text, text) is 'true si la extensión corresponde al tipo MIME (pdf→application/pdf, jpg/jpeg→image/jpeg, png→image/png).';

-- ¿Puede el usuario actual subir archivos a este estudio? Admin siempre; el
-- técnico solo en estudios de su área. Nadie en estudios ANULADO o ENTREGADO.
create function app.puede_subir_archivo_estudio(p_estudio_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select e.estado not in ('ANULADO', 'ENTREGADO')
           and (app.es_admin()
                or (app.rol_actual() = 'tecnico' and e.area = app.area_actual()))
    from public.estudio e
    where e.id = p_estudio_id
  ), false);
$$;
comment on function app.puede_subir_archivo_estudio(bigint) is 'true si el usuario actual puede subir archivos al estudio: admin, o técnico de su área; nunca si el estudio está ANULADO o ENTREGADO.';

-- ¿Puede el usuario actual ver los archivos de este estudio? Admin siempre;
-- técnico, los de su área; Recepción, solo estudios COMPLETADO o ENTREGADO (para
-- reimprimir, M3-07).
create function app.puede_ver_archivo_estudio(p_estudio_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case app.rol_actual()
             when 'admin'     then true
             when 'tecnico'   then e.area = app.area_actual()
             when 'recepcion' then e.estado in ('COMPLETADO', 'ENTREGADO')
             else false
           end
    from public.estudio e
    where e.id = p_estudio_id
  ), false);
$$;
comment on function app.puede_ver_archivo_estudio(bigint) is 'true si el usuario actual puede ver los archivos del estudio: admin; técnico de su área; recepción si el estudio está COMPLETADO o ENTREGADO.';

revoke execute on function
  app.archivo_estudio_ruta_valida(text),
  app.archivo_estudio_id_de_ruta(text),
  app.archivo_estudio_mime_coincide(text, text),
  app.puede_subir_archivo_estudio(bigint),
  app.puede_ver_archivo_estudio(bigint)
from public, anon;
grant execute on function
  app.archivo_estudio_ruta_valida(text),
  app.archivo_estudio_id_de_ruta(text),
  app.archivo_estudio_mime_coincide(text, text),
  app.puede_subir_archivo_estudio(bigint),
  app.puede_ver_archivo_estudio(bigint)
to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Políticas de Storage: solo INSERT. Sin SELECT (la lectura pasa por la Edge
-- Function), sin UPDATE ni DELETE.
-- -----------------------------------------------------------------------------
create policy estudios_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'estudios'
    and app.archivo_estudio_ruta_valida(name)
    and app.puede_subir_archivo_estudio(app.archivo_estudio_id_de_ruta(name))
    and (metadata ->> 'mimetype' is null or app.archivo_estudio_mime_coincide(name, metadata ->> 'mimetype'))
  );

-- La API de Storage comprueba la RLS sin metadatos y luego escribe la fila final
-- con metadata.mimetype como service_role: la regla de extensión = tipo vive
-- también en un trigger (aplica a todos los roles).
create function app.tg_estudios_validar_objeto()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not app.archivo_estudio_ruta_valida(new.name) then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'La ruta del archivo no es válida. Súbalo desde el sistema.';
  end if;
  if new.metadata ->> 'mimetype' is not null
     and not app.archivo_estudio_mime_coincide(new.name, new.metadata ->> 'mimetype') then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El tipo del archivo no coincide con su extensión. Suba un PDF o una imagen JPG o PNG.';
  end if;
  return new;
end;
$$;
revoke execute on function app.tg_estudios_validar_objeto() from public, anon, authenticated;

create trigger estudios_validar_objeto
  before insert or update of name, metadata on storage.objects
  for each row
  when (new.bucket_id = 'estudios')
  execute function app.tg_estudios_validar_objeto();

-- -----------------------------------------------------------------------------
-- Tabla archivo_estudio
-- -----------------------------------------------------------------------------
create table public.archivo_estudio (
  id              bigint generated always as identity primary key,
  estudio_id      bigint not null
                  references public.estudio (id) on delete restrict,
  ruta            text not null
                  constraint archivo_estudio_ruta_unica unique
                  constraint archivo_estudio_ruta_valida check (app.archivo_estudio_ruta_valida(ruta)),
  nombre_original text not null
                  constraint archivo_estudio_nombre_original_valido
                  check (btrim(nombre_original) <> '' and length(nombre_original) <= 255),
  tipo_mime       text not null
                  constraint archivo_estudio_tipo_mime_valido
                  check (tipo_mime in ('application/pdf', 'image/jpeg', 'image/png')),
  tamano_bytes    bigint not null
                  constraint archivo_estudio_tamano_valido check (tamano_bytes > 0 and tamano_bytes <= 20971520),
  created_at      timestamptz not null default now(),
  created_by      uuid not null references auth.users (id) on delete restrict,
  constraint archivo_estudio_ruta_del_estudio check (app.archivo_estudio_id_de_ruta(ruta) = estudio_id),
  constraint archivo_estudio_mime_coincide check (app.archivo_estudio_mime_coincide(ruta, tipo_mime))
);
comment on table public.archivo_estudio is 'Archivos (PDF, JPG, PNG) de un estudio guardados en el bucket privado estudios. Se escribe solo con registrar_archivo_estudio; la URL se pide a la Edge Function url-archivo-estudio, que registra el acceso.';
comment on column public.archivo_estudio.ruta is 'Ruta en el bucket estudios: <estudio_id>/<uuid>.<ext>.';
comment on column public.archivo_estudio.nombre_original is 'Nombre del archivo en el equipo de quien lo subió (solo para mostrar y descargar).';
comment on column public.archivo_estudio.tamano_bytes is 'Tamaño según Storage (metadata.size).';

create index archivo_estudio_estudio_id_idx on public.archivo_estudio (estudio_id, created_at);
create index archivo_estudio_created_by_idx on public.archivo_estudio (created_by);

revoke all on public.archivo_estudio from anon, authenticated;
grant select on public.archivo_estudio to authenticated;
alter table public.archivo_estudio enable row level security;

create policy archivo_estudio_select on public.archivo_estudio
  for select to authenticated
  using (app.puede_ver_archivo_estudio(estudio_id));

select app.habilitar_auditoria('public.archivo_estudio');
create trigger archivo_estudio_sin_update
  before update on public.archivo_estudio
  for each statement execute function app.tg_bloquear_modificacion();

-- Un archivo registrado no se borra (ni por la API de Storage).
create function app.tg_estudios_proteger_borrado()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.archivo_estudio a where a.ruta = old.name) then
    raise exception using errcode = 'P0001', hint = 'EN_USO',
      message = 'El archivo pertenece a un estudio y no se puede borrar.';
  end if;
  return old;
end;
$$;
revoke execute on function app.tg_estudios_proteger_borrado() from public, anon, authenticated;

create trigger estudios_proteger_borrado
  before delete on storage.objects
  for each row
  when (old.bucket_id = 'estudios')
  execute function app.tg_estudios_proteger_borrado();

-- Ni se reemplaza: un upsert con la service role actualiza version y metadata de
-- la misma fila. last_accessed_at y demás columnas sí pueden cambiar.
create function app.tg_estudios_proteger_reemplazo()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.archivo_estudio a where a.ruta = old.name) then
    raise exception using errcode = 'P0001', hint = 'EN_USO',
      message = 'El archivo pertenece a un estudio y no se puede reemplazar.';
  end if;
  return new;
end;
$$;
revoke execute on function app.tg_estudios_proteger_reemplazo() from public, anon, authenticated;

create trigger estudios_proteger_reemplazo
  before update on storage.objects
  for each row
  when (
    old.bucket_id = 'estudios'
    and (old.bucket_id, old.name, old.version, old.metadata)
        is distinct from (new.bucket_id, new.name, new.version, new.metadata)
  )
  execute function app.tg_estudios_proteger_reemplazo();

-- -----------------------------------------------------------------------------
-- RPC: registrar un archivo ya subido
-- -----------------------------------------------------------------------------
create function public.registrar_archivo_estudio(p_estudio_id bigint, p_ruta text, p_nombre_original text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_nombre text := nullif(btrim(regexp_replace(p_nombre_original, '[[:cntrl:]]+', ' ', 'g')), '');
  v_objeto record;
  v_fila   public.archivo_estudio%rowtype;
begin
  perform app.exigir_rol('admin', 'tecnico');

  if p_estudio_id is null or not app.puede_subir_archivo_estudio(p_estudio_id) then
    raise exception using errcode = 'P0002', hint = 'NO_ENCONTRADO',
      message = 'No se encontró el estudio o no puede agregarle archivos.';
  end if;
  if app.archivo_estudio_id_de_ruta(p_ruta) is distinct from p_estudio_id then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'La ruta del archivo no es válida. Súbalo desde el sistema.';
  end if;
  if v_nombre is null or length(v_nombre) > 255 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El nombre del archivo no es válido (hasta 255 caracteres).';
  end if;

  -- El objeto existe y lo subió este mismo usuario. FOR SHARE: no se borra a
  -- mitad del registro.
  select o.metadata ->> 'mimetype' as mimetype,
         (o.metadata ->> 'size')::bigint as tamano
  into v_objeto
  from storage.objects o
  where o.bucket_id = 'estudios'
    and o.name = p_ruta
    and o.owner_id = auth.uid()::text
  for share;
  if not found then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El archivo no existe. Vuelva a subirlo.';
  end if;
  if not app.archivo_estudio_mime_coincide(p_ruta, v_objeto.mimetype)
     or coalesce(v_objeto.tamano, 0) <= 0 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El archivo no es válido. Suba un PDF o una imagen JPG o PNG.';
  end if;
  if exists (select 1 from public.archivo_estudio a where a.ruta = p_ruta) then
    raise exception using errcode = '23505', hint = 'DUPLICADO',
      message = 'El archivo ya está registrado en el estudio.';
  end if;

  insert into public.archivo_estudio (estudio_id, ruta, nombre_original, tipo_mime, tamano_bytes, created_by)
  values (p_estudio_id, p_ruta, v_nombre, v_objeto.mimetype, v_objeto.tamano, auth.uid())
  returning * into v_fila;

  return jsonb_build_object(
    'id', v_fila.id,
    'estudio_id', v_fila.estudio_id,
    'ruta', v_fila.ruta,
    'nombre_original', v_fila.nombre_original,
    'tipo_mime', v_fila.tipo_mime,
    'tamano_bytes', v_fila.tamano_bytes,
    'created_at', v_fila.created_at,
    'created_by', v_fila.created_by
  );
end;
$$;
comment on function public.registrar_archivo_estudio(bigint, text, text) is 'Registra en archivo_estudio un archivo que el usuario ya subió al bucket estudios (<estudio_id>/<uuid>.<ext>). Roles: admin; técnico del área del estudio. Estudio no ANULADO ni ENTREGADO. Devuelve la fila como jsonb.';

revoke execute on function public.registrar_archivo_estudio(bigint, text, text) from public, anon;
grant execute on function public.registrar_archivo_estudio(bigint, text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- RPC: autorizar y registrar el acceso a un archivo (paso previo a firmar la URL)
-- -----------------------------------------------------------------------------
create function public.acceder_archivo_estudio(p_archivo_id bigint)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_archivo     public.archivo_estudio%rowtype;
  v_paciente_id bigint;
begin
  perform app.exigir_rol('admin', 'recepcion', 'tecnico');

  select a.* into v_archivo from public.archivo_estudio a where a.id = p_archivo_id;
  -- Mismo error si no existe o no lo puede ver: no se revela qué archivos hay.
  if not found or not app.puede_ver_archivo_estudio(v_archivo.estudio_id) then
    raise exception using errcode = 'P0002', hint = 'NO_ENCONTRADO',
      message = 'No se encontró el archivo.';
  end if;

  select o.paciente_id into v_paciente_id
  from public.estudio e
  join public.orden o on o.id = e.orden_id
  where e.id = v_archivo.estudio_id;

  perform app.registrar_acceso(v_paciente_id, 'archivo_estudio:' || v_archivo.id);

  return jsonb_build_object(
    'id', v_archivo.id,
    'ruta', v_archivo.ruta,
    'nombre_original', v_archivo.nombre_original,
    'tipo_mime', v_archivo.tipo_mime
  );
end;
$$;
comment on function public.acceder_archivo_estudio(bigint) is 'Comprueba que el usuario puede ver el archivo (admin; técnico del área; recepción si el estudio está COMPLETADO o ENTREGADO), registra el acceso en acceso_expediente (recurso archivo_estudio:<id>) y devuelve {id, ruta, nombre_original, tipo_mime}. La usa la Edge Function url-archivo-estudio con el JWT del usuario antes de firmar la URL.';

revoke execute on function public.acceder_archivo_estudio(bigint) from public, anon;
grant execute on function public.acceder_archivo_estudio(bigint) to authenticated;

-- -----------------------------------------------------------------------------
-- Seguimiento de M0-05 (PR #7): la service role no escribe en los registros.
-- Los triggers SECURITY DEFINER siguen escribiendo como dueño de la tabla.
-- -----------------------------------------------------------------------------
revoke insert, update, delete, truncate on public.audit_log, public.acceso_expediente from service_role;
