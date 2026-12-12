-- Reversión manual de 20261207050000_nombre_archivo_estudio.sql.
-- Uso (solo desarrollo): psql "$DB_URL" -f supabase/rollbacks/20261207050000_nombre_archivo_estudio.down.sql
-- y luego borrar la fila de supabase_migrations.schema_migrations con version = '20261207050000'.
-- Restaura la versión de 20261205120000_archivo_estudio.sql (sin validar la extensión del nombre).
begin;

create or replace function public.registrar_archivo_estudio(p_estudio_id bigint, p_ruta text, p_nombre_original text)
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

commit;
