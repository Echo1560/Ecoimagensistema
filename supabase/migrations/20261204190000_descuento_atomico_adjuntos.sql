-- =============================================================================
-- TITA-194 — Seguimiento de la revisión de M1-07 (PR #30).
--
-- 1. Descuento autorizado ANTES de crear la orden y en la misma transacción.
--    Antes: Recepción creaba la orden (consumía el número de orden y los turnos)
--    y luego el Admin aplicaba el descuento; con una clave incorrecta quedaba una
--    orden impaga con turnos gastados. Ahora:
--      a) El Admin (sesión aparte, con su usuario y clave) llama a
--         autorizar_descuento(monto, motivo, para_usuario) y recibe un token de
--         un solo uso, válido 10 minutos, emitido para ese cajero.
--      b) Recepción llama a crear_orden(..., p_autorizacion_descuento => token).
--         crear_orden valida y consume el token ANTES de tocar los contadores y
--         crea la orden con el descuento ya aplicado, todo en una transacción.
--    Si la clave del Admin es incorrecta no hay token y no se crea nada; si el
--    token no sirve, crear_orden falla antes de avanzar ningún contador.
--    Solo se guarda el SHA-256 del token, nunca el token.
-- 2. El adjunto de la orden debe estar en la carpeta del usuario que crea la
--    orden (primera carpeta = auth.uid()).
-- 3. La extensión del adjunto debe coincidir con su tipo MIME. La API de Storage
--    comprueba la RLS sin metadatos y luego inserta la fila como service_role
--    con metadata.mimetype, así que la regla vive en un trigger de
--    storage.objects (aplica a todos los roles) y, además, en la política INSERT.
-- 4. Limpieza de adjuntos huérfanos (subidos, pero ninguna orden los usa):
--    adjuntos_orden_huerfanos() los lista para la Edge Function
--    `limpiar-adjuntos`, que los borra con la API de Storage (fila y archivo);
--    pg_cron + pg_net la invocan cada hora. Un trigger impide borrar un adjunto
--    que una orden referencia. Ver docs/adjuntos-huerfanos.md.
--
-- Reversión: supabase/rollbacks/20261204190000_descuento_atomico_adjuntos.down.sql
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Autorización de descuento (token de un solo uso)
-- -----------------------------------------------------------------------------
create table app.autorizacion_descuento (
  id             bigint generated always as identity primary key,
  token_hash     bytea not null
                 constraint autorizacion_descuento_token_hash_unico unique
                 constraint autorizacion_descuento_token_hash_sha256 check (length(token_hash) = 32),
  descuento      numeric(12,2) not null
                 constraint autorizacion_descuento_monto_positivo check (descuento > 0),
  motivo         text not null
                 constraint autorizacion_descuento_motivo_valido check (btrim(motivo) <> '' and length(motivo) <= 300),
  autorizado_por uuid not null references auth.users (id) on delete restrict,
  para_usuario   uuid not null references auth.users (id) on delete restrict,
  created_at     timestamptz not null default now(),
  expira_at      timestamptz not null,
  usada_at       timestamptz,
  orden_id       bigint references public.orden (id) on delete restrict,
  constraint autorizacion_descuento_expira_despues check (expira_at > created_at),
  constraint autorizacion_descuento_uso_completo check ((usada_at is null) = (orden_id is null))
);
comment on table app.autorizacion_descuento is 'Descuentos autorizados por un Admin para que un cajero los aplique al crear UNA orden (TITA-194). Token de un solo uso, válido 10 minutos; solo se guarda su SHA-256. Se escribe solo con autorizar_descuento y crear_orden.';
comment on column app.autorizacion_descuento.para_usuario is 'Cajero (admin o recepción) que puede usar la autorización en crear_orden.';
comment on column app.autorizacion_descuento.orden_id is 'Orden en la que se usó; NULL mientras no se usa.';

create index autorizacion_descuento_autorizado_por_idx on app.autorizacion_descuento (autorizado_por);
create index autorizacion_descuento_para_usuario_idx on app.autorizacion_descuento (para_usuario);
create unique index autorizacion_descuento_orden_id_key on app.autorizacion_descuento (orden_id) where orden_id is not null;

alter table app.autorizacion_descuento enable row level security;
revoke all on app.autorizacion_descuento from public, anon, authenticated;
select app.habilitar_auditoria('app.autorizacion_descuento');

create function public.autorizar_descuento(p_descuento numeric, p_motivo text, p_para_usuario uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_motivo text := nullif(btrim(regexp_replace(p_motivo, '\s+', ' ', 'g')), '');
  v_token  uuid := gen_random_uuid();
  v_expira timestamptz := now() + interval '10 minutes';
begin
  perform app.exigir_rol('admin');

  if not app.monto_valido(p_descuento) or p_descuento = 0 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El descuento debe ser un monto mayor que cero, con hasta 2 decimales.';
  end if;
  if v_motivo is null then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Indique el motivo del descuento.';
  end if;
  if length(v_motivo) > 300 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El motivo del descuento puede tener hasta 300 caracteres.';
  end if;
  if p_para_usuario is null or not exists (
    select 1 from public.perfil_usuario u
    where u.id = p_para_usuario and u.activo and u.rol in ('admin', 'recepcion')
  ) then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El usuario que cobra la orden no es válido.';
  end if;

  insert into app.autorizacion_descuento (token_hash, descuento, motivo, autorizado_por, para_usuario, expira_at)
  values (extensions.digest(v_token::text, 'sha256'), p_descuento, v_motivo, auth.uid(), p_para_usuario, v_expira);

  return jsonb_build_object('autorizacion', v_token, 'expira_at', v_expira);
end;
$$;
comment on function public.autorizar_descuento(numeric, text, uuid) is 'Solo admin (P-12). Autoriza un descuento para que p_para_usuario (admin o recepción activo) lo aplique en crear_orden. Devuelve {autorizacion: uuid, expira_at}: token de un solo uso, válido 10 minutos.';

revoke execute on function public.autorizar_descuento(numeric, text, uuid) from public, anon;
grant execute on function public.autorizar_descuento(numeric, text, uuid) to authenticated;

-- crear_orden con autorización de descuento opcional. Se reemplaza la firma de 5
-- parámetros por la de 6 (el nuevo es opcional: las llamadas existentes siguen
-- funcionando).
drop function public.crear_orden(bigint, bigint[], text, text, text);

create function public.crear_orden(
  p_paciente_id             bigint,
  p_servicios               bigint[],
  p_origen                  text default 'VENTANILLA',
  p_medico_solicitante      text default null,
  p_adjunto_orden           text default null,
  p_autorizacion_descuento  uuid default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_origen   text := upper(btrim(coalesce(p_origen, 'VENTANILLA')));
  v_medico   text := nullif(btrim(regexp_replace(p_medico_solicitante, '\s+', ' ', 'g')), '');
  v_adjunto  text := nullif(btrim(p_adjunto_orden), '');
  v_ahora    timestamptz := now();
  v_fecha    date := app.hoy();
  v_orden_id bigint;
  v_codigo   text;
  v_subtotal numeric(12,2);
  v_aut      app.autorizacion_descuento%rowtype;
  v_area     record;
  v_numero   bigint;
  v_turnos   jsonb := '[]'::jsonb;
begin
  perform app.exigir_rol('admin', 'recepcion');

  -- Datos de la orden
  if p_paciente_id is null or not exists (select 1 from public.paciente p where p.id = p_paciente_id) then
    raise exception using errcode = 'P0002', hint = 'NO_ENCONTRADO',
      message = 'No se encontró el paciente. Búsquelo o regístrelo antes de crear la orden.';
  end if;

  if p_servicios is null or cardinality(p_servicios) = 0 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Agregue al menos un servicio a la orden.';
  end if;
  if cardinality(p_servicios) > 50 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Una orden puede tener como máximo 50 servicios.';
  end if;
  if array_position(p_servicios, null) is not null then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'La lista de servicios no es válida.';
  end if;
  if (select count(distinct s) from unnest(p_servicios) s) <> cardinality(p_servicios) then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Hay servicios repetidos en la orden. Agregue cada servicio una sola vez.';
  end if;

  -- Bloqueo compartido: el admin no puede desactivar un servicio a mitad de la
  -- orden, y el precio leído es el que queda congelado.
  perform 1 from public.servicio s where s.id = any (p_servicios) order by s.id for share;
  if (select count(*) from public.servicio s
      where s.id = any (p_servicios) and s.activo) <> cardinality(p_servicios) then
    raise exception using errcode = 'P0001', hint = 'SERVICIO_NO_DISPONIBLE',
      message = 'Uno o más servicios ya no están disponibles. Actualice la lista de servicios e intente de nuevo.';
  end if;

  if v_origen not in ('VENTANILLA', 'EXTERNA') then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El origen de la orden debe ser ventanilla o externa.';
  end if;
  if length(v_medico) > 150 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El nombre del médico solicitante puede tener hasta 150 caracteres.';
  end if;
  if length(v_adjunto) > 300 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'La ruta del adjunto no es válida.';
  end if;

  select sum(s.precio) into v_subtotal from public.servicio s where s.id = any (p_servicios);

  -- Descuento: se valida y se reserva ANTES de los contadores, para que una
  -- autorización inválida no consuma número de orden ni turnos.
  if p_autorizacion_descuento is not null then
    select a.* into v_aut
    from app.autorizacion_descuento a
    where a.token_hash = extensions.digest(p_autorizacion_descuento::text, 'sha256')
    for update;

    if not found
       or v_aut.usada_at is not null
       or v_aut.expira_at <= clock_timestamp()
       or v_aut.para_usuario is distinct from auth.uid()
       or not exists (
         select 1 from public.perfil_usuario u
         where u.id = v_aut.autorizado_por and u.activo and u.rol = 'admin'
       ) then
      raise exception using errcode = 'P0001', hint = 'DESCUENTO_NO_AUTORIZADO',
        message = 'La autorización del descuento no es válida o ya venció. Pida al Administrador que la autorice de nuevo.';
    end if;
    if v_aut.descuento > v_subtotal then
      raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
        message = 'El descuento no puede ser mayor que el subtotal de la orden.';
    end if;
  end if;

  -- Contadores: siempre en el mismo orden (orden y luego áreas por código)
  -- para que dos órdenes concurrentes no se bloqueen mutuamente.
  v_codigo := 'ORD-' || app.con_ceros(app.siguiente_contador('orden'), 6);

  insert into public.orden (codigo, paciente_id, fecha, origen, medico_solicitante, adjunto_orden,
                            subtotal, descuento, descuento_motivo, descuento_autorizado_por,
                            created_at, created_by)
  values (v_codigo, p_paciente_id, v_fecha, v_origen, v_medico, v_adjunto,
          v_subtotal, coalesce(v_aut.descuento, 0), v_aut.motivo, v_aut.autorizado_por,
          v_ahora, app.actor_actual())
  returning id into v_orden_id;

  if v_aut.id is not null then
    update app.autorizacion_descuento
    set usada_at = clock_timestamp(), orden_id = v_orden_id
    where id = v_aut.id;
  end if;

  insert into public.estudio (orden_id, servicio_id, area, precio_unitario, tiempo_entrega,
                              fecha_compromiso, created_at)
  select v_orden_id, s.id, s.area, s.precio, s.tiempo_entrega,
         v_ahora + make_interval(hours => s.horas_estimadas), v_ahora
  from public.servicio s
  join unnest(p_servicios) with ordinality as u (id, pos) on u.id = s.id
  order by u.pos;

  for v_area in
    select a.codigo, a.prefijo_turno
    from public.area a
    where a.codigo in (select s.area from public.servicio s where s.id = any (p_servicios))
    order by a.codigo
  loop
    v_numero := app.siguiente_contador('turno:' || v_area.codigo || ':' || to_char(v_fecha, 'YYYY-MM-DD'));
    insert into public.turno (orden_id, area, fecha, numero, codigo, created_at)
    values (v_orden_id, v_area.codigo, v_fecha, v_numero,
            v_area.prefijo_turno || '-' || app.con_ceros(v_numero, 3), v_ahora);
    v_turnos := v_turnos || jsonb_build_object(
      'area', v_area.codigo,
      'numero', v_numero,
      'codigo', v_area.prefijo_turno || '-' || app.con_ceros(v_numero, 3)
    );
  end loop;

  return jsonb_build_object(
    'orden_id', v_orden_id,
    'codigo', v_codigo,
    'fecha', v_fecha,
    'subtotal', v_subtotal,
    'descuento', coalesce(v_aut.descuento, 0),
    'total', v_subtotal - coalesce(v_aut.descuento, 0),
    'estado_pago', 'PENDIENTE',
    'turnos', v_turnos
  );
end;
$$;
comment on function public.crear_orden(bigint, bigint[], text, text, text, uuid) is 'Crea en una transacción la orden (estado_pago PENDIENTE), sus estudios con el precio vigente congelado y un turno por área del día. Con p_autorizacion_descuento (token de autorizar_descuento) aplica el descuento en la misma transacción; si el token no sirve falla sin consumir contadores. Roles: admin, recepción. Devuelve {orden_id, codigo, fecha, subtotal, descuento, total, estado_pago, turnos: [{area, numero, codigo}]}.';

revoke execute on function public.crear_orden(bigint, bigint[], text, text, text, uuid) from public, anon;
grant execute on function public.crear_orden(bigint, bigint[], text, text, text, uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 2 y 3. Adjuntos: carpeta del usuario y extensión = tipo MIME
-- -----------------------------------------------------------------------------
create function app.adjunto_orden_mime_coincide(p_ruta text, p_mimetype text)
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
      when 'webp' then p_mimetype = 'image/webp'
      else false
    end,
    false
  );
$$;
comment on function app.adjunto_orden_mime_coincide(text, text) is 'true si la extensión de la ruta corresponde al tipo MIME (pdf→application/pdf, jpg/jpeg→image/jpeg, png→image/png, webp→image/webp).';
grant execute on function app.adjunto_orden_mime_coincide(text, text) to authenticated, service_role;

-- Política INSERT: además de rol, ruta y carpeta propia, si la fila ya trae el
-- tipo MIME debe coincidir con la extensión. (La API de Storage comprueba la RLS
-- antes de conocer el tipo; el trigger de abajo lo exige en la fila final.)
drop policy adjuntos_orden_insert on storage.objects;
create policy adjuntos_orden_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'adjuntos-orden'
    and app.tiene_rol('admin', 'recepcion')
    and app.adjunto_orden_ruta_valida(name)
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (metadata ->> 'mimetype' is null or app.adjunto_orden_mime_coincide(name, metadata ->> 'mimetype'))
  );

create function app.tg_adjunto_orden_validar_objeto()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.bucket_id = 'adjuntos-orden'
     and new.metadata ->> 'mimetype' is not null
     and not app.adjunto_orden_mime_coincide(new.name, new.metadata ->> 'mimetype') then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El tipo del archivo no coincide con su extensión. Suba un PDF o una imagen JPG, PNG o WEBP.';
  end if;
  return new;
end;
$$;
revoke execute on function app.tg_adjunto_orden_validar_objeto() from public, anon, authenticated;

create trigger adjunto_orden_validar_objeto
  before insert or update of name, metadata on storage.objects
  for each row
  when (new.bucket_id = 'adjuntos-orden')
  execute function app.tg_adjunto_orden_validar_objeto();

-- Un adjunto que usa una orden no se borra (ni por la API de Storage).
create function app.tg_adjunto_orden_proteger_borrado()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.orden o where o.adjunto_orden = old.name) then
    raise exception using errcode = 'P0001', hint = 'EN_USO',
      message = 'El adjunto pertenece a una orden y no se puede borrar.';
  end if;
  return old;
end;
$$;
revoke execute on function app.tg_adjunto_orden_proteger_borrado() from public, anon, authenticated;

create trigger adjunto_orden_proteger_borrado
  before delete on storage.objects
  for each row
  when (old.bucket_id = 'adjuntos-orden')
  execute function app.tg_adjunto_orden_proteger_borrado();

create index orden_adjunto_orden_idx on public.orden (adjunto_orden) where adjunto_orden is not null;

-- Trigger de public.orden: ruta válida, carpeta = usuario que crea la orden, y
-- el objeto existe (bloqueado FOR SHARE: la limpieza no lo borra a mitad).
create or replace function app.tg_orden_validar_adjunto()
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
  if auth.uid() is null or split_part(new.adjunto_orden, '/', 1) <> auth.uid()::text then
    raise exception using errcode = '22023',
      message = 'El adjunto de la orden no es válido. Debe subirlo el mismo usuario que crea la orden.',
      hint = 'DATO_INVALIDO';
  end if;
  perform 1 from storage.objects o
  where o.bucket_id = 'adjuntos-orden' and o.name = new.adjunto_orden
  for share;
  if not found then
    raise exception using errcode = '22023',
      message = 'El adjunto de la orden no existe. Vuelva a subir el archivo.',
      hint = 'DATO_INVALIDO';
  end if;
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Adjuntos huérfanos
-- -----------------------------------------------------------------------------
create function public.adjuntos_orden_huerfanos(p_umbral interval default interval '24 hours', p_limite int default 500)
returns setof text
language sql
stable
security definer
set search_path = ''
as $$
  select o.name
  from storage.objects o
  where o.bucket_id = 'adjuntos-orden'
    and o.created_at < now() - greatest(coalesce(p_umbral, interval '24 hours'), interval '1 hour')
    and not exists (select 1 from public.orden r where r.adjunto_orden = o.name)
  order by o.created_at, o.name
  limit least(greatest(coalesce(p_limite, 500), 1), 1000);
$$;
comment on function public.adjuntos_orden_huerfanos(interval, int) is 'Rutas del bucket adjuntos-orden que ninguna orden referencia y son más antiguas que p_umbral (mínimo 1 hora; 24 h por defecto). Solo service_role: la usa la Edge Function limpiar-adjuntos.';

revoke execute on function public.adjuntos_orden_huerfanos(interval, int) from public, anon, authenticated;
grant execute on function public.adjuntos_orden_huerfanos(interval, int) to service_role;

-- Programación: pg_cron llama cada hora a la Edge Function con pg_net. La URL y
-- el secreto compartido se leen de Vault (no viven en el repositorio); si no
-- están cargados, la tarea no hace nada. Ver docs/adjuntos-huerfanos.md.
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

create function app.solicitar_limpieza_adjuntos()
returns bigint
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_url     text;
  v_secreto text;
begin
  select s.decrypted_secret into v_url
  from vault.decrypted_secrets s where s.name = 'limpieza_adjuntos_url';
  select s.decrypted_secret into v_secreto
  from vault.decrypted_secrets s where s.name = 'limpieza_adjuntos_secreto';
  if v_url is null or v_secreto is null then
    raise notice 'Limpieza de adjuntos sin configurar (faltan los secretos de Vault).';
    return null;
  end if;
  return net.http_post(
    url := v_url,
    body := jsonb_build_object('umbral_horas', 24),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-limpieza-secreto', v_secreto),
    timeout_milliseconds := 30000
  );
end;
$$;
comment on function app.solicitar_limpieza_adjuntos() is 'La llama pg_cron cada hora: invoca la Edge Function limpiar-adjuntos con la URL y el secreto guardados en Vault (limpieza_adjuntos_url, limpieza_adjuntos_secreto). Devuelve el id de la petición de pg_net, o NULL si falta configuración.';
revoke execute on function app.solicitar_limpieza_adjuntos() from public, anon, authenticated;

select cron.schedule('limpiar-adjuntos-huerfanos', '17 * * * *', 'select app.solicitar_limpieza_adjuntos()');
