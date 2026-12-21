-- =============================================================================
-- TITA-234 — Rol `dueno` («Dueño»): trabajo clínico en todas las áreas y todo el
-- negocio, sin la administración técnica.
--
-- Diseño: en lugar de reescribir las ~60 RPC y políticas que ya piden `admin`,
-- se amplían los helpers centrales:
--   * app.tiene_rol / app.exigir_rol / app.tg_exigir_rol: el dueño cumple
--     cualquier lista que incluya 'admin' o 'tecnico' (en cualquier área, porque
--     las reglas de área solo restringen a rol_actual() = 'tecnico').
--   * app.es_admin(): pasa a significar «gestiona el negocio» = admin o dueño.
--   * app.es_admin_sistema() (nuevo): SOLO admin. Lo usan Usuarios
--     (perfil_usuario insert/update), Auditoría (audit_log, acceso_expediente, descarga_resultado) y
--     el catálogo de áreas. La Edge Function admin-usuarios ya exige rol = 'admin'.
--   * Comparaciones sueltas de rol que no pasan por los helpers se corrigen aquí
--     (archivos de estudio, autorización de descuentos).
-- El dueño SÍ lee perfil_usuario (nombres de cajeros y firmantes en Caja), pero
-- no lo modifica. Nadie cambia su propio rol (trigger perfil_usuario_proteger).
-- Reversión: supabase/rollbacks/20261220030000_rol_dueno.down.sql
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Rol válido. Al dueño no se le exige área (la restricción
--    perfil_usuario_tecnico_con_area solo aplica a 'tecnico').
-- -----------------------------------------------------------------------------
alter table public.perfil_usuario drop constraint perfil_usuario_rol_valido;
alter table public.perfil_usuario add constraint perfil_usuario_rol_valido
  check (rol in ('admin', 'dueno', 'recepcion', 'tecnico'));
comment on column public.perfil_usuario.rol is 'admin | dueno | recepcion | tecnico';

-- -----------------------------------------------------------------------------
-- 2. Helpers de rol.
-- -----------------------------------------------------------------------------
create function app.es_admin_sistema()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select coalesce(app.rol_actual() = 'admin', false) $$;
comment on function app.es_admin_sistema() is 'true SOLO si el usuario autenticado es admin activo. Para la administración técnica: usuarios, auditoría y áreas. El dueño no la tiene.';
revoke execute on function app.es_admin_sistema() from public, anon;
grant execute on function app.es_admin_sistema() to authenticated, service_role;

create or replace function app.es_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select coalesce(app.rol_actual() in ('admin', 'dueno'), false) $$;
comment on function app.es_admin() is 'true si el usuario autenticado y activo gestiona el negocio: admin o dueño. Para usuarios y auditoría use app.es_admin_sistema().';

create or replace function app.tiene_rol(variadic p_roles text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    app.rol_actual() = any (p_roles)
    or (app.rol_actual() = 'dueno' and p_roles && array['admin', 'tecnico']),
    false)
$$;
comment on function app.tiene_rol(text[]) is 'true si el rol del usuario autenticado está en la lista. El dueño cumple toda lista que incluya admin o tecnico. Ej.: app.tiene_rol(''admin'', ''recepcion'').';

-- -----------------------------------------------------------------------------
-- 3. Administración técnica: solo admin.
-- -----------------------------------------------------------------------------
alter policy area_insert_admin on public.area
  with check ((select app.es_admin_sistema()));
alter policy area_update_admin on public.area
  using ((select app.es_admin_sistema()))
  with check ((select app.es_admin_sistema()));

-- perfil_usuario: el dueño lee (vía es_admin), solo el admin crea y edita.
alter policy perfil_usuario_insert_admin on public.perfil_usuario
  with check ((select app.es_admin_sistema()));
alter policy perfil_usuario_update_admin on public.perfil_usuario
  using ((select app.es_admin_sistema()))
  with check ((select app.es_admin_sistema()));

alter policy audit_log_select_admin on public.audit_log
  using ((select app.es_admin_sistema()));
alter policy acceso_expediente_select_admin on public.acceso_expediente
  using ((select app.es_admin_sistema()));
-- Bitácora de descargas por enlace (incluye IP y user-agent): es auditoría.
alter policy descarga_resultado_select_admin on public.descarga_resultado
  using ((select app.es_admin_sistema()));

-- -----------------------------------------------------------------------------
-- 4. Archivos de estudio: el dueño ve los de todas las áreas.
--    (puede_subir_archivo_estudio ya usa app.es_admin().)
-- -----------------------------------------------------------------------------
create or replace function app.puede_ver_archivo_estudio(p_estudio_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case app.rol_actual()
             when 'admin'     then true
             when 'dueno'     then true
             when 'tecnico'   then e.area = app.area_actual()
             when 'recepcion' then e.estado in ('COMPLETADO', 'ENTREGADO')
             else false
           end
    from public.estudio e
    where e.id = p_estudio_id
  ), false);
$$;
comment on function app.puede_ver_archivo_estudio(bigint) is 'true si el usuario actual puede ver los archivos del estudio: admin y dueño; técnico de su área; recepción si el estudio está COMPLETADO o ENTREGADO.';

-- -----------------------------------------------------------------------------
-- 5. Descuentos: el dueño autoriza (exigir_rol('admin') ya lo acepta), puede ser
--    quien cobra, y crear_orden acepta su autorización.
-- -----------------------------------------------------------------------------
create or replace function public.autorizar_descuento(p_descuento numeric, p_motivo text, p_para_usuario uuid)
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
    where u.id = p_para_usuario and u.activo and u.rol in ('admin', 'dueno', 'recepcion')
  ) then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El usuario que cobra la orden no es válido.';
  end if;

  insert into app.autorizacion_descuento (token_hash, descuento, motivo, autorizado_por, para_usuario, expira_at)
  values (extensions.digest(v_token::text, 'sha256'), p_descuento, v_motivo, auth.uid(), p_para_usuario, v_expira);

  return jsonb_build_object('autorizacion', v_token, 'expira_at', v_expira);
end;
$$;
comment on function public.autorizar_descuento(numeric, text, uuid) is 'Solo admin o dueño (P-12). Autoriza un descuento para que p_para_usuario (admin, dueño o recepción activo) lo aplique en crear_orden. Devuelve {autorizacion: uuid, expira_at}: token de un solo uso, válido 10 minutos.';

create or replace function public.crear_orden(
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
         where u.id = v_aut.autorizado_por and u.activo and u.rol in ('admin', 'dueno')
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
comment on function public.crear_orden(bigint, bigint[], text, text, text, uuid) is 'Crea en una transacción la orden (estado_pago PENDIENTE), sus estudios con el precio vigente congelado y un turno por área del día. Con p_autorizacion_descuento (token de autorizar_descuento) aplica el descuento en la misma transacción; si el token no sirve falla sin consumir contadores. Roles: admin, dueño, recepción. Devuelve {orden_id, codigo, fecha, subtotal, descuento, total, estado_pago, turnos: [{area, numero, codigo}]}.';
