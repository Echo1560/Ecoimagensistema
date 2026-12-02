-- =============================================================================
-- M1-03 — Órdenes, estudios, turnos y contadores (RF-06, RF-07, RF-08, RNF-04).
--   * app.contador + app.siguiente_contador(clave): contadores sin huecos ni
--     duplicados. La fila se bloquea (INSERT ... ON CONFLICT DO UPDATE toma el
--     mismo bloqueo que SELECT ... FOR UPDATE y además crea la clave del día
--     sin carrera) hasta el fin de la transacción: si la orden falla, el
--     número no se consume.
--   * public.orden: código ORD-000001, paciente, origen (VENTANILLA | EXTERNA),
--     médico solicitante y adjunto opcionales (P-08), subtotal, descuento,
--     total y estado_pago (nace PENDIENTE, P-10).
--   * public.estudio: un servicio de la orden con el precio CONGELADO, estado,
--     tiempo de entrega y fecha compromiso.
--   * public.turno: un turno por área y orden (LAB-001), que se reinicia cada
--     jornada (app.hoy(), Ecuador) y por área (P-07).
--   * RPC public.crear_orden(...): todo en una transacción.
--   * Los prefijos de turno pasan a ser el código del área (LAB, ECO, RX, DEN).
--   * RLS: admin y recepción ven todo; un técnico solo lo de su área. Nadie
--     escribe directo: solo por RPC. Auditoría y sin DELETE.
-- Ver docs/convenciones-bd.md §11 y docs/contratos.md §6.
-- Reversión: supabase/rollbacks/20261129030000_ordenes_turnos.down.sql
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Prefijo de turno = código del área (los criterios de aceptación piden
-- LAB-001 / ECO-001). area_prefijo_turno_formato admite 1–3 letras.
-- -----------------------------------------------------------------------------
update public.area set prefijo_turno = codigo where prefijo_turno <> codigo;
comment on column public.area.prefijo_turno is 'Texto que antecede al número de turno del área (p. ej. LAB-001).';

-- -----------------------------------------------------------------------------
-- Contadores (esquema app: no se exponen en la API; solo los usan las RPC).
-- Claves: 'orden', 'turno:<AREA>:<AAAA-MM-DD>' y, en M1-04, 'recibo'.
-- -----------------------------------------------------------------------------
create table app.contador (
  clave      text primary key
             constraint contador_clave_formato check (clave ~ '^[a-z_]+(:[A-Za-z0-9_-]+)*$' and length(clave) <= 60),
  ultimo     bigint not null
             constraint contador_ultimo_positivo check (ultimo >= 1),
  updated_at timestamptz not null default now()
);
comment on table app.contador is 'Último número entregado por clave (orden, turno:<AREA>:<fecha>, recibo). Solo se usa con app.siguiente_contador().';

select app.bloquear_borrado('app.contador');

create function app.siguiente_contador(p_clave text)
returns bigint
language sql
volatile
set search_path = ''
as $$
  insert into app.contador as c (clave, ultimo)
  values (p_clave, 1)
  on conflict (clave) do update
    set ultimo = c.ultimo + 1, updated_at = now()
  returning c.ultimo
$$;
comment on function app.siguiente_contador(text) is 'Devuelve el siguiente número de la clave (1 si es nueva). Bloquea la fila hasta el fin de la transacción: sin huecos ni duplicados con llamadas concurrentes, y si la transacción se revierte el número no se consume.';

-- Formato de un número con ceros a la izquierda; no recorta si pasa del ancho.
create function app.con_ceros(p_numero bigint, p_ancho int)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$ select lpad(p_numero::text, greatest(p_ancho, length(p_numero::text)), '0') $$;
comment on function app.con_ceros(bigint, int) is 'Número con ceros a la izquierda hasta p_ancho; si tiene más dígitos no se recorta (1000 → "1000").';

-- -----------------------------------------------------------------------------
-- Orden
-- -----------------------------------------------------------------------------
create table public.orden (
  id                       bigint generated always as identity primary key,
  codigo                   text not null
                           constraint orden_codigo_formato check (codigo ~ '^ORD-[0-9]{6,}$'),
  paciente_id              bigint not null
                           references public.paciente (id) on delete restrict,
  fecha                    date not null,
  origen                   text not null
                           constraint orden_origen_valido check (origen in ('VENTANILLA', 'EXTERNA')),
  medico_solicitante       text
                           constraint orden_medico_solicitante_valido
                           check (btrim(medico_solicitante) <> '' and length(medico_solicitante) <= 150),
  adjunto_orden            text
                           constraint orden_adjunto_orden_valido
                           check (btrim(adjunto_orden) <> '' and length(adjunto_orden) <= 300),
  subtotal                 numeric(12,2) not null
                           constraint orden_subtotal_no_negativo check (subtotal >= 0),
  descuento                numeric(12,2) not null default 0,
  descuento_motivo         text
                           constraint orden_descuento_motivo_valido
                           check (btrim(descuento_motivo) <> '' and length(descuento_motivo) <= 300),
  descuento_autorizado_por uuid
                           references auth.users (id) on delete restrict,
  total                    numeric(12,2) generated always as (subtotal - descuento) stored,
  estado_pago              text not null default 'PENDIENTE'
                           constraint orden_estado_pago_valido check (estado_pago in ('PENDIENTE', 'PAGADO', 'ANULADO')),
  anulado_at               timestamptz,
  anulado_por              uuid
                           references auth.users (id) on delete restrict,
  motivo_anulacion         text
                           constraint orden_motivo_anulacion_valido
                           check (btrim(motivo_anulacion) <> '' and length(motivo_anulacion) <= 300),
  created_at               timestamptz not null default now(),
  created_by               uuid
                           references auth.users (id) on delete restrict,
  updated_at               timestamptz not null default now(),
  constraint orden_codigo_unico unique (codigo),
  constraint orden_descuento_rango check (descuento >= 0 and descuento <= subtotal),
  constraint orden_descuento_justificado check (
    descuento = 0 or (descuento_motivo is not null and descuento_autorizado_por is not null)
  ),
  constraint orden_anulacion_completa check (
    (estado_pago = 'ANULADO') = (anulado_at is not null)
    and (anulado_at is null) = (motivo_anulacion is null)
  )
);
comment on table public.orden is 'Orden de atención de un paciente (uno o más estudios). Se crea con public.crear_orden(). No se borra: se anula (M1-09).';
comment on column public.orden.codigo is 'Código correlativo ORD-000001 (app.contador clave ''orden'').';
comment on column public.orden.fecha is 'Jornada (Ecuador) en que se creó la orden: app.hoy(created_at).';
comment on column public.orden.origen is 'VENTANILLA (el paciente pide el estudio en el centro) | EXTERNA (trae una orden de un médico).';
comment on column public.orden.medico_solicitante is 'Médico que solicita los estudios (opcional, P-08).';
comment on column public.orden.adjunto_orden is 'Ruta en Storage de la foto/PDF de la orden médica externa (opcional, P-08).';
comment on column public.orden.subtotal is 'Suma de estudio.precio_unitario al crear la orden (USD).';
comment on column public.orden.descuento is 'Descuento autorizado por el admin (M1-04/M1-07). 0 por defecto; si es mayor que 0 exige motivo y autorizador.';
comment on column public.orden.total is 'subtotal - descuento (columna generada).';
comment on column public.orden.estado_pago is 'PENDIENTE (nace así, P-10) | PAGADO | ANULADO. No se atiende sin el pago completo.';
comment on column public.orden.created_by is 'Usuario que creó la orden (app.actor_actual()); NULL si lo hizo el sistema.';

create index orden_paciente_id_idx on public.orden (paciente_id, created_at desc);
create index orden_fecha_idx on public.orden (fecha, estado_pago);
create index orden_created_by_idx on public.orden (created_by) where created_by is not null;
create index orden_descuento_autorizado_por_idx on public.orden (descuento_autorizado_por) where descuento_autorizado_por is not null;
create index orden_anulado_por_idx on public.orden (anulado_por) where anulado_por is not null;

create trigger orden_set_updated_at
  before update on public.orden
  for each row execute function app.tg_set_updated_at();

-- -----------------------------------------------------------------------------
-- Estudio (un servicio de la orden)
-- -----------------------------------------------------------------------------
create table public.estudio (
  id               bigint generated always as identity primary key,
  orden_id         bigint not null
                   references public.orden (id) on delete restrict,
  servicio_id      bigint not null
                   references public.servicio (id) on delete restrict,
  area             text not null
                   references public.area (codigo) on update cascade on delete restrict,
  precio_unitario  numeric(12,2) not null
                   constraint estudio_precio_unitario_no_negativo check (precio_unitario >= 0),
  estado           text not null default 'PENDIENTE'
                   constraint estudio_estado_valido
                   check (estado in ('PENDIENTE', 'EN_PROCESO', 'POR_VALIDAR', 'COMPLETADO', 'ENTREGADO', 'ANULADO')),
  tiempo_entrega   text not null
                   constraint estudio_tiempo_entrega_valido check (tiempo_entrega in ('RUTINA', 'ESPECIAL')),
  fecha_compromiso timestamptz not null,
  observaciones    text
                   constraint estudio_observaciones_validas
                   check (btrim(observaciones) <> '' and length(observaciones) <= 1000),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint estudio_orden_servicio_unico unique (orden_id, servicio_id),
  constraint estudio_fecha_compromiso_posterior check (fecha_compromiso >= created_at)
);
comment on table public.estudio is 'Servicio de una orden. El precio se congela al crear la orden: un cambio en el catálogo no altera órdenes antiguas.';
comment on column public.estudio.area is 'Área del servicio al crear la orden (copia de servicio.area): filtra las listas de trabajo y la RLS de técnicos.';
comment on column public.estudio.precio_unitario is 'Precio del servicio en el momento de crear la orden (USD). No cambia si cambia el catálogo.';
comment on column public.estudio.estado is 'PENDIENTE | EN_PROCESO | POR_VALIDAR | COMPLETADO | ENTREGADO | ANULADO. Las transiciones se implementan en M3-01.';
comment on column public.estudio.tiempo_entrega is 'RUTINA | ESPECIAL (copia de servicio.tiempo_entrega al crear la orden).';
comment on column public.estudio.fecha_compromiso is 'Fecha y hora prometida del resultado: creación + servicio.horas_estimadas.';

create index estudio_orden_id_idx on public.estudio (orden_id);
create index estudio_servicio_id_idx on public.estudio (servicio_id);
create index estudio_area_estado_idx on public.estudio (area, estado, fecha_compromiso);

create trigger estudio_set_updated_at
  before update on public.estudio
  for each row execute function app.tg_set_updated_at();

-- -----------------------------------------------------------------------------
-- Turno (uno por área y orden; se reinicia cada jornada y por área)
-- -----------------------------------------------------------------------------
create table public.turno (
  id         bigint generated always as identity primary key,
  orden_id   bigint not null
             references public.orden (id) on delete restrict,
  area       text not null
             references public.area (codigo) on update cascade on delete restrict,
  fecha      date not null,
  numero     integer not null
             constraint turno_numero_positivo check (numero >= 1),
  codigo     text not null
             constraint turno_codigo_formato check (codigo ~ '^[A-Z]{1,3}-[0-9]{3,}$'),
  created_at timestamptz not null default now(),
  constraint turno_area_fecha_numero_unico unique (area, fecha, numero),
  constraint turno_orden_area_unico unique (orden_id, area)
);
comment on table public.turno is 'Turno de atención por área: <prefijo>-<número de 3 dígitos> (LAB-012). Se reinicia cada jornada (Ecuador) y por área.';
comment on column public.turno.fecha is 'Jornada del turno (app.hoy()).';
comment on column public.turno.codigo is 'Texto impreso en el turno: area.prefijo_turno || ''-'' || número con 3 dígitos.';

create index turno_fecha_area_idx on public.turno (fecha, area);

-- -----------------------------------------------------------------------------
-- RPC crear_orden
-- -----------------------------------------------------------------------------
create function public.crear_orden(
  p_paciente_id        bigint,
  p_servicios          bigint[],
  p_origen             text default 'VENTANILLA',
  p_medico_solicitante text default null,
  p_adjunto_orden      text default null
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

  -- Contadores: siempre en el mismo orden (orden y luego áreas por código)
  -- para que dos órdenes concurrentes no se bloqueen mutuamente.
  v_codigo := 'ORD-' || app.con_ceros(app.siguiente_contador('orden'), 6);

  insert into public.orden (codigo, paciente_id, fecha, origen, medico_solicitante, adjunto_orden,
                            subtotal, created_at, created_by)
  values (v_codigo, p_paciente_id, v_fecha, v_origen, v_medico, v_adjunto,
          v_subtotal, v_ahora, app.actor_actual())
  returning id into v_orden_id;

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
    'total', v_subtotal,
    'estado_pago', 'PENDIENTE',
    'turnos', v_turnos
  );
end;
$$;
comment on function public.crear_orden(bigint, bigint[], text, text, text) is 'Crea en una transacción la orden (estado_pago PENDIENTE), sus estudios con el precio vigente congelado y un turno por área del día. Roles: admin, recepción. Devuelve {orden_id, codigo, fecha, subtotal, total, estado_pago, turnos: [{area, numero, codigo}]}.';

-- -----------------------------------------------------------------------------
-- Permisos y RLS. Nadie escribe directo: crear_orden (y las RPC de M1-04,
-- M1-09, M3-01) son la única vía.
-- -----------------------------------------------------------------------------
revoke all on app.contador from public, anon, authenticated;

revoke execute on function
  app.siguiente_contador(text),
  app.con_ceros(bigint, int),
  public.crear_orden(bigint, bigint[], text, text, text)
from public, anon;
revoke execute on function app.siguiente_contador(text), app.con_ceros(bigint, int) from authenticated;
grant execute on function public.crear_orden(bigint, bigint[], text, text, text) to authenticated;

revoke all on public.orden, public.estudio, public.turno from anon, authenticated;
grant select on public.orden, public.estudio, public.turno to authenticated;

alter table public.orden enable row level security;
alter table public.estudio enable row level security;
alter table public.turno enable row level security;

-- estudio: admin y recepción todo; el técnico, los de su área.
create policy estudio_select on public.estudio
  for select to authenticated
  using ((select app.tiene_rol('admin', 'recepcion')) or area = (select app.area_actual()));

-- orden: admin y recepción todas; el técnico, las que tienen un estudio de su área.
create policy orden_select on public.orden
  for select to authenticated
  using (
    (select app.tiene_rol('admin', 'recepcion'))
    or exists (select 1 from public.estudio e where e.orden_id = orden.id and e.area = (select app.area_actual()))
  );

-- turno: admin y recepción todos; el técnico, los de su área.
create policy turno_select on public.turno
  for select to authenticated
  using ((select app.tiene_rol('admin', 'recepcion')) or area = (select app.area_actual()));

select app.habilitar_auditoria('public.orden');
select app.habilitar_auditoria('public.estudio');
select app.habilitar_auditoria('public.turno');
