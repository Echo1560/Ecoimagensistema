-- =============================================================================
-- TITA-241 — Datos del centro y membrete (recomendación #4 de TITA-233).
--
--   * public.datos_centro: UNA sola fila (id = 1) con nombre comercial, razón
--     social, RUC, dirección, teléfonos, correo y las rutas del logo. Arranca
--     con lo que se imprime hoy («Ecoimagen Rocafuerte», el resto vacío), así
--     que ningún impreso cambia hasta que alguien edite los datos.
--   * Leer: todo usuario activo (los cuatro roles) por RLS, y también la RPC
--     public.datos_centro(), que además ejecuta `anon`: el membrete es
--     información pública (va impresa en cada recibo) y la necesitan el
--     inicio de sesión y la página pública del enlace de resultados.
--   * Editar: SOLO admin y dueño, y solo con public.actualizar_datos_centro.
--     authenticated no tiene UPDATE sobre la tabla; nadie la borra.
--   * Logo: bucket PÚBLICO `centro` que solo acepta PNG de hasta 512 KB. El
--     navegador convierte el PNG/JPG/SVG elegido a dos PNG (a color para A4 y
--     en blanco y negro para el papel térmico de 80 mm), así un SVG nunca se
--     guarda ni se sirve tal cual (scripts dentro del SVG). En la instalación
--     local Storage está en el mismo origen que la app: por eso el SVG no
--     entra al bucket. Subir: admin y dueño; sin UPDATE ni DELETE (cada logo
--     nuevo usa otra ruta y la fila apunta al vigente).
-- Reversión: supabase/rollbacks/20261220140000_datos_centro.down.sql
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Bucket del logo
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('centro', 'centro', true, 524288, array['image/png'])
on conflict (id) do update
  set public = true,
      file_size_limit = 524288,
      allowed_mime_types = array['image/png'];

-- Rutas del logo: logo/<uuid>.png (a color) y logo/<uuid>-mono.png (80 mm).
create function app.datos_centro_logo_ruta_valida(p_ruta text, p_mono boolean)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    p_ruta ~ ('^logo/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
              || case when p_mono then '-mono' else '' end || '\.png$'),
    false
  );
$$;
comment on function app.datos_centro_logo_ruta_valida(text, boolean) is 'true si la ruta es logo/<uuid>.png (p_mono = false) o logo/<uuid>-mono.png (p_mono = true) del bucket centro.';
revoke execute on function app.datos_centro_logo_ruta_valida(text, boolean) from public, anon;
grant execute on function app.datos_centro_logo_ruta_valida(text, boolean) to authenticated, service_role;

-- La API de Storage comprueba la RLS sin metadatos y luego escribe la fila final
-- como service_role: la ruta y el tipo se validan también en un trigger.
create function app.tg_centro_validar_objeto()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (app.datos_centro_logo_ruta_valida(new.name, false)
          or app.datos_centro_logo_ruta_valida(new.name, true)) then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'La ruta del logo no es válida. Súbalo desde Datos del centro.';
  end if;
  if new.metadata ->> 'mimetype' is not null and new.metadata ->> 'mimetype' <> 'image/png' then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El logo debe guardarse como imagen PNG.';
  end if;
  return new;
end;
$$;
revoke execute on function app.tg_centro_validar_objeto() from public, anon, authenticated;

create trigger centro_validar_objeto
  before insert or update of name, metadata on storage.objects
  for each row
  when (new.bucket_id = 'centro')
  execute function app.tg_centro_validar_objeto();

create policy centro_insert_admin on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'centro'
    and (select app.es_admin())
    and (app.datos_centro_logo_ruta_valida(name, false) or app.datos_centro_logo_ruta_valida(name, true))
    and (metadata ->> 'mimetype' is null or metadata ->> 'mimetype' = 'image/png')
  );

-- -----------------------------------------------------------------------------
-- 2. Tabla (una sola fila)
-- -----------------------------------------------------------------------------
create table public.datos_centro (
  id               smallint primary key default 1
                   constraint datos_centro_fila_unica check (id = 1),
  nombre_comercial text not null
                   constraint datos_centro_nombre_valido check (btrim(nombre_comercial) = nombre_comercial and nombre_comercial <> '' and length(nombre_comercial) <= 80),
  razon_social     text
                   constraint datos_centro_razon_social_valida check (btrim(razon_social) = razon_social and razon_social <> '' and length(razon_social) <= 120),
  ruc              text
                   constraint datos_centro_ruc_formato check (ruc ~ '^[0-9]{13}$'),
  direccion        text
                   constraint datos_centro_direccion_valida check (btrim(direccion) = direccion and direccion <> '' and length(direccion) <= 160),
  telefonos        text
                   constraint datos_centro_telefonos_validos check (btrim(telefonos) = telefonos and telefonos <> '' and length(telefonos) <= 60),
  correo           text
                   constraint datos_centro_correo_valido check (correo ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' and length(correo) <= 120),
  logo_ruta        text
                   constraint datos_centro_logo_ruta_valida check (logo_ruta is null or app.datos_centro_logo_ruta_valida(logo_ruta, false)),
  logo_mono_ruta   text
                   constraint datos_centro_logo_mono_ruta_valida check (logo_mono_ruta is null or app.datos_centro_logo_ruta_valida(logo_mono_ruta, true)),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  updated_by       uuid references auth.users (id) on delete restrict,
  -- Los dos PNG salen de la misma subida: logo/<uuid>.png y logo/<uuid>-mono.png.
  constraint datos_centro_logo_par check (
    (logo_ruta is null and logo_mono_ruta is null)
    or logo_mono_ruta = regexp_replace(logo_ruta, '\.png$', '-mono.png')
  )
);
comment on table public.datos_centro is 'Datos del centro para el membrete de los impresos (TITA-241). Una sola fila (id = 1). Se edita solo con public.actualizar_datos_centro (admin y dueño).';
comment on column public.datos_centro.nombre_comercial is 'Nombre que encabeza recibos, turnos e informes.';
comment on column public.datos_centro.ruc is 'RUC de 13 dígitos (opcional).';
comment on column public.datos_centro.telefonos is 'Uno o varios teléfonos en texto libre (p. ej. «05 263 0000 · 099 000 0000»).';
comment on column public.datos_centro.logo_ruta is 'Logo a color en el bucket público centro (logo/<uuid>.png), para impresos A4. NULL = sin logo.';
comment on column public.datos_centro.logo_mono_ruta is 'Mismo logo en blanco y negro (logo/<uuid>-mono.png), para el papel térmico de 80 mm.';
comment on column public.datos_centro.updated_by is 'Último usuario que editó los datos.';

insert into public.datos_centro (id, nombre_comercial) values (1, 'Ecoimagen Rocafuerte');

create trigger datos_centro_set_updated_at
  before update on public.datos_centro
  for each row execute function app.tg_set_updated_at();

select app.habilitar_auditoria('public.datos_centro');

alter table public.datos_centro enable row level security;
revoke all on public.datos_centro from anon, authenticated;
grant select on public.datos_centro to authenticated;

-- Todos los roles leen (usuario activo con perfil).
create policy datos_centro_select on public.datos_centro
  for select to authenticated
  using ((select app.rol_actual()) is not null);

-- -----------------------------------------------------------------------------
-- 3. Lectura pública del membrete
-- -----------------------------------------------------------------------------
create function public.datos_centro()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'nombre_comercial', d.nombre_comercial,
    'razon_social', d.razon_social,
    'ruc', d.ruc,
    'direccion', d.direccion,
    'telefonos', d.telefonos,
    'correo', d.correo,
    'logo_ruta', d.logo_ruta,
    'logo_mono_ruta', d.logo_mono_ruta,
    'updated_at', d.updated_at
  )
  from public.datos_centro d
  where d.id = 1;
$$;
comment on function public.datos_centro() is 'Membrete del centro (TITA-241): nombre, razón social, RUC, dirección, teléfonos, correo y rutas del logo en el bucket centro. Pública (también anon): es lo que va impreso en cada recibo.';
revoke execute on function public.datos_centro() from public;
grant execute on function public.datos_centro() to anon, authenticated;

-- -----------------------------------------------------------------------------
-- 4. Edición (admin y dueño)
-- -----------------------------------------------------------------------------
create function public.actualizar_datos_centro(
  p_nombre_comercial text,
  p_razon_social     text default null,
  p_ruc              text default null,
  p_direccion        text default null,
  p_telefonos        text default null,
  p_correo           text default null,
  p_logo_ruta        text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_nombre    text := nullif(btrim(p_nombre_comercial), '');
  v_razon     text := nullif(btrim(p_razon_social), '');
  v_ruc       text := nullif(btrim(p_ruc), '');
  v_direccion text := nullif(btrim(p_direccion), '');
  v_telefonos text := nullif(btrim(p_telefonos), '');
  v_correo    text := nullif(lower(btrim(p_correo)), '');
  v_logo      text := nullif(btrim(p_logo_ruta), '');
  v_mono      text;
begin
  perform app.exigir_rol('admin', 'dueno');

  if v_nombre is null or length(v_nombre) > 80 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El nombre comercial es obligatorio (máximo 80 caracteres).';
  end if;
  if length(v_razon) > 120 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'La razón social admite como máximo 120 caracteres.';
  end if;
  if v_ruc !~ '^[0-9]{13}$' then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El RUC debe tener 13 dígitos.';
  end if;
  if length(v_direccion) > 160 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'La dirección admite como máximo 160 caracteres.';
  end if;
  if length(v_telefonos) > 60 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Los teléfonos admiten como máximo 60 caracteres.';
  end if;
  if v_correo !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or length(v_correo) > 120 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El correo no es válido.';
  end if;

  if v_logo is not null then
    v_mono := regexp_replace(v_logo, '\.png$', '-mono.png');
    if not app.datos_centro_logo_ruta_valida(v_logo, false)
       or (select count(*) from storage.objects o
           where o.bucket_id = 'centro' and o.name in (v_logo, v_mono)) <> 2 then
      raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
        message = 'El logo no se subió completo. Vuelva a elegir la imagen.';
    end if;
  end if;

  update public.datos_centro
     set nombre_comercial = v_nombre,
         razon_social     = v_razon,
         ruc              = v_ruc,
         direccion        = v_direccion,
         telefonos        = v_telefonos,
         correo           = v_correo,
         logo_ruta        = v_logo,
         logo_mono_ruta   = v_mono,
         updated_by       = auth.uid()
   where id = 1;

  return public.datos_centro();
end;
$$;
comment on function public.actualizar_datos_centro(text, text, text, text, text, text, text) is 'Reemplaza los datos del centro (TITA-241). Solo admin y dueño. Los vacíos quedan sin dato. p_logo_ruta = logo/<uuid>.png ya subido junto con su -mono.png; NULL quita el logo. Devuelve lo mismo que datos_centro().';
revoke execute on function public.actualizar_datos_centro(text, text, text, text, text, text, text) from public, anon;
grant execute on function public.actualizar_datos_centro(text, text, text, text, text, text, text) to authenticated;
