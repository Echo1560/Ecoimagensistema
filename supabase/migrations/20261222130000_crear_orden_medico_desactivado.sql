-- TITA-258: crear_orden rechaza al médico desactivado cuando la orden trae solo
-- el nombre (p_medico_id null). Mismo ESTADO_INVALIDO que con p_medico_id y
-- crear_medico; ocurre antes de reservar descuento y contadores. Misma firma.
create or replace function public.crear_orden(
  p_paciente_id             bigint,
  p_servicios               bigint[],
  p_origen                  text default 'VENTANILLA',
  p_medico_solicitante      text default null,
  p_adjunto_orden           text default null,
  p_autorizacion_descuento  uuid default null,
  p_medico_id               bigint default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_origen    text := upper(btrim(coalesce(p_origen, 'VENTANILLA')));
  v_medico    text := nullif(btrim(regexp_replace(p_medico_solicitante, '\s+', ' ', 'g')), '');
  v_medico_id bigint;
  v_med       public.medico%rowtype;
  v_adjunto   text := nullif(btrim(p_adjunto_orden), '');
  v_ahora     timestamptz := now();
  v_fecha     date := app.hoy();
  v_orden_id  bigint;
  v_codigo    text;
  v_subtotal  numeric(12,2);
  v_aut       app.autorizacion_descuento%rowtype;
  v_area      record;
  v_numero    bigint;
  v_turnos    jsonb := '[]'::jsonb;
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

  -- Médico solicitante (TITA-242). Con id: del catálogo (si se fusionó, el
  -- vigente). Con solo texto: el de la misma clave, o se crea.
  if p_medico_id is not null then
    select m.* into v_med from public.medico m where m.id = p_medico_id for share;
    if found and v_med.fusionado_en_id is not null then
      select m.* into v_med from public.medico m where m.id = v_med.fusionado_en_id for share;
    end if;
    if v_med.id is null then
      raise exception using errcode = 'P0002', hint = 'NO_ENCONTRADO',
        message = 'No se encontró el médico solicitante. Búsquelo de nuevo.';
    end if;
    if not v_med.activo then
      raise exception using errcode = 'P0001', hint = 'ESTADO_INVALIDO',
        message = 'El médico solicitante está desactivado. Elija otro o pida al administrador que lo active.';
    end if;
    v_medico_id := v_med.id;
    v_medico := v_med.nombres;
  elsif app.clave_medico(v_medico) is not null then
    -- Si ya existe uno vigente con la misma clave y está desactivado, se rechaza
    -- aquí (antes de descuento y contadores), igual que con p_medico_id.
    select m.* into v_med from public.medico m
    where m.clave = app.clave_medico(v_medico) and m.fusionado_en_id is null
    for share;
    if found then
      if not v_med.activo then
        raise exception using errcode = 'P0001', hint = 'ESTADO_INVALIDO',
          message = format('El médico «%s» ya existe pero está desactivado. Elija otro o pida al administrador que lo active.', v_med.nombres);
      end if;
      v_medico_id := v_med.id;
    else
      insert into public.medico (nombres, created_by)
      values (v_medico, app.actor_actual())
      on conflict (clave) where fusionado_en_id is null do nothing
      returning id into v_medico_id;
      if v_medico_id is null then
        select m.id into v_medico_id from public.medico m
        where m.clave = app.clave_medico(v_medico) and m.fusionado_en_id is null;
      end if;
    end if;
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

  insert into public.orden (codigo, paciente_id, fecha, origen, medico_solicitante, medico_id, adjunto_orden,
                            subtotal, descuento, descuento_motivo, descuento_autorizado_por,
                            created_at, created_by)
  values (v_codigo, p_paciente_id, v_fecha, v_origen, v_medico, v_medico_id, v_adjunto,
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
    'medico_id', v_medico_id,
    'turnos', v_turnos
  );
end;
$$;
comment on function public.crear_orden(bigint, bigint[], text, text, text, uuid, bigint) is 'Crea en una transacción la orden (estado_pago PENDIENTE), sus estudios con el precio vigente congelado y un turno por área del día. Con p_autorizacion_descuento (token de autorizar_descuento) aplica el descuento en la misma transacción; si el token no sirve falla sin consumir contadores. Médico: p_medico_id (catálogo; si se fusionó, se usa el vigente) o, sin id, p_medico_solicitante en texto, que se enlaza al médico de la misma clave o lo crea. Roles: admin, dueño, recepción. Devuelve {orden_id, codigo, fecha, subtotal, descuento, total, estado_pago, medico_id, turnos: [{area, numero, codigo}]}.';
