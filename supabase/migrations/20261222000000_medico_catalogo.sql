-- =============================================================================
-- TITA-242 — Médicos solicitantes como catálogo + reporte por médico.
--   * public.medico: nombres, especialidad, teléfono, institución, activo.
--     `clave` (generada) normaliza el nombre: minúsculas, sin tildes, sin
--     puntuación y sin el título «Dr./Dra./Doctor(a)». «Dr. Pérez» y
--     «Dr Perez» tienen la misma clave y no pueden coexistir vigentes.
--   * Fusión: el médico duplicado queda inactivo con fusionado_en_id → destino;
--     sus órdenes pasan al destino. Todo queda en audit_log (triggers).
--   * orden.medico_id (opcional, P-08). orden.medico_solicitante se CONSERVA:
--     es el texto original (o el nombre del médico al crear la orden).
--   * Migración de datos: un médico por cada clave distinta de los textos
--     existentes (se elige la grafía más usada) y se vinculan las órdenes.
--   * RPC: crear_medico (admin, dueño, recepción), actualizar_medico y
--     fusionar_medicos (admin, dueño), buscar_medicos (invoker, RLS) y
--     reporte_medicos (admin, dueño; ingresos con la regla de reparto del
--     Panel: app.panel_movimientos, sin anulados).
--   * crear_orden acepta p_medico_id. Con texto libre y sin id, enlaza el
--     médico de la misma clave o lo crea (así toda orden nueva con médico
--     queda vinculada).
-- Reversión: supabase/rollbacks/20261222000000_medico_catalogo.down.sql
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Normalización del nombre.
-- -----------------------------------------------------------------------------
create function app.clave_medico(p_nombre text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select nullif(btrim(regexp_replace(
           btrim(regexp_replace(
             translate(lower(p_nombre), 'áéíóúàèìòùäëïöüâêîôûñç', 'aeiouaeiouaeiouaeiounc'),
             '[^a-z0-9]+', ' ', 'g')),
           '^((dra|dr|dres|doctora|doctor)( |$))+', '')), '')
$$;
comment on function app.clave_medico(text) is 'Clave de comparación del nombre de un médico: minúsculas, sin tildes ni puntuación y sin el título (Dr., Dra., Doctor, Doctora). «Dr. Pérez» = «Dr Perez» = «perez». NULL si no queda nada.';
revoke execute on function app.clave_medico(text) from public, anon;
grant execute on function app.clave_medico(text) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. Tabla medico.
-- -----------------------------------------------------------------------------
create table public.medico (
  id              bigint generated always as identity primary key,
  nombres         text not null
                  constraint medico_nombres_valido
                  check (nombres = btrim(nombres) and nombres <> '' and length(nombres) <= 150),
  clave           text generated always as (app.clave_medico(nombres)) stored
                  constraint medico_clave_valida check (clave is not null),
  especialidad    text
                  constraint medico_especialidad_valida
                  check (btrim(especialidad) <> '' and length(especialidad) <= 100),
  telefono        text
                  constraint medico_telefono_valido
                  check (btrim(telefono) <> '' and length(telefono) <= 30),
  institucion     text
                  constraint medico_institucion_valida
                  check (btrim(institucion) <> '' and length(institucion) <= 150),
  activo          boolean not null default true,
  fusionado_en_id bigint
                  references public.medico (id) on delete restrict,
  fusionado_at    timestamptz,
  fusionado_por   uuid
                  references auth.users (id) on delete restrict,
  motivo_fusion   text
                  constraint medico_motivo_fusion_valido
                  check (btrim(motivo_fusion) <> '' and length(motivo_fusion) <= 300),
  created_at      timestamptz not null default now(),
  created_by      uuid
                  references auth.users (id) on delete restrict,
  updated_at      timestamptz not null default now(),
  constraint medico_fusion_completa check (
    (fusionado_en_id is null) = (fusionado_at is null)
    and (fusionado_at is null) = (motivo_fusion is null)
  ),
  constraint medico_fusion_inactivo check (fusionado_en_id is null or not activo),
  constraint medico_fusion_distinto check (fusionado_en_id <> id)
);
comment on table public.medico is 'Catálogo de médicos solicitantes (TITA-242). Se escribe solo con RPC (crear_medico, actualizar_medico, fusionar_medicos). No se borra: se desactiva o se fusiona.';
comment on column public.medico.clave is 'app.clave_medico(nombres): única entre los médicos no fusionados.';
comment on column public.medico.fusionado_en_id is 'Si no es NULL, el médico era un duplicado y se fusionó en este otro (siempre uno vigente: la fusión aplana las cadenas).';

create unique index medico_clave_unico on public.medico (clave) where fusionado_en_id is null;
create index medico_fusionado_en_id_idx on public.medico (fusionado_en_id) where fusionado_en_id is not null;
create index medico_fusionado_por_idx on public.medico (fusionado_por) where fusionado_por is not null;
create index medico_created_by_idx on public.medico (created_by) where created_by is not null;

create trigger medico_set_updated_at
  before update on public.medico
  for each row execute function app.tg_set_updated_at();

select app.habilitar_auditoria('public.medico');

revoke all on public.medico from anon, authenticated;
grant select on public.medico to authenticated;
-- Secuencia de identidad: solo usage (sin setval), como en 20261219060000.
revoke all on sequence public.medico_id_seq from anon, authenticated;
grant usage on sequence public.medico_id_seq to authenticated;
alter table public.medico enable row level security;

-- Admin, dueño (cumple 'admin') y recepción. El técnico no lo necesita: la
-- orden guarda el nombre en medico_solicitante.
create policy medico_select on public.medico
  for select to authenticated
  using ((select app.tiene_rol('admin', 'recepcion')));

-- -----------------------------------------------------------------------------
-- 3. orden.medico_id + migración de los textos existentes.
-- -----------------------------------------------------------------------------
alter table public.orden
  add column medico_id bigint references public.medico (id) on delete restrict,
  add constraint orden_medico_con_texto check (medico_id is null or medico_solicitante is not null);
comment on column public.orden.medico_id is 'Médico solicitante del catálogo (opcional, P-08). medico_solicitante conserva el texto original.';
comment on column public.orden.medico_solicitante is 'Texto del médico solicitante tal como se registró (opcional, P-08). Se conserva aunque se vincule o fusione el médico.';
create index orden_medico_id_idx on public.orden (medico_id, fecha) where medico_id is not null;

with textos as (
  select app.clave_medico(o.medico_solicitante) as clave,
         btrim(regexp_replace(o.medico_solicitante, '\s+', ' ', 'g')) as texto,
         count(*) as veces,
         min(o.created_at) as primero
  from public.orden o
  where o.medico_solicitante is not null
  group by 1, 2
), elegido as (
  select distinct on (t.clave) t.clave, t.texto, t.primero
  from textos t
  where t.clave is not null
  order by t.clave, t.veces desc, t.primero, t.texto
)
insert into public.medico (nombres, created_at)
select left(e.texto, 150), e.primero
from elegido e
order by e.primero, e.clave;

update public.orden o
   set medico_id = m.id
  from public.medico m
 where m.clave = app.clave_medico(o.medico_solicitante)
   and m.fusionado_en_id is null
   and o.medico_id is null;

-- -----------------------------------------------------------------------------
-- 4. RPC de gestión.
-- -----------------------------------------------------------------------------
create function app.texto_opcional(p_texto text, p_max int, p_campo text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := nullif(btrim(regexp_replace(p_texto, '\s+', ' ', 'g')), '');
begin
  if length(v) > p_max then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = format('%s puede tener hasta %s caracteres.', p_campo, p_max);
  end if;
  return v;
end;
$$;
comment on function app.texto_opcional(text, int, text) is 'Quita espacios sobrantes (NULL si queda vacío) y lanza DATO_INVALIDO si supera p_max caracteres. p_campo es el nombre del dato para el mensaje.';
revoke execute on function app.texto_opcional(text, int, text) from public, anon, authenticated;

create function public.crear_medico(
  p_nombres      text,
  p_especialidad text default null,
  p_telefono     text default null,
  p_institucion  text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_nombres text;
  v_medico  public.medico%rowtype;
  v_creado  boolean := false;
begin
  perform app.exigir_rol('admin', 'recepcion');

  v_nombres := app.texto_opcional(p_nombres, 150, 'El nombre del médico');
  if app.clave_medico(v_nombres) is null then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Escriba el nombre del médico.';
  end if;

  insert into public.medico (nombres, especialidad, telefono, institucion, created_by)
  values (v_nombres,
          app.texto_opcional(p_especialidad, 100, 'La especialidad'),
          app.texto_opcional(p_telefono, 30, 'El teléfono'),
          app.texto_opcional(p_institucion, 150, 'La institución'),
          app.actor_actual())
  on conflict (clave) where fusionado_en_id is null do nothing
  returning * into v_medico;
  v_creado := found;

  if not v_creado then
    select m.* into v_medico from public.medico m
    where m.clave = app.clave_medico(v_nombres) and m.fusionado_en_id is null;
    if not v_medico.activo then
      raise exception using errcode = 'P0001', hint = 'ESTADO_INVALIDO',
        message = format('El médico «%s» ya existe pero está desactivado. Pida al administrador que lo active.', v_medico.nombres);
    end if;
  end if;

  return jsonb_build_object(
    'id', v_medico.id, 'nombres', v_medico.nombres, 'especialidad', v_medico.especialidad,
    'telefono', v_medico.telefono, 'institucion', v_medico.institucion,
    'activo', v_medico.activo, 'creado', v_creado);
end;
$$;
comment on function public.crear_medico(text, text, text, text) is 'Crea un médico del catálogo (admin, dueño, recepción). Si ya existe uno vigente con la misma clave (p. ej. «Dr Perez» ya está como «Dr. Pérez») lo devuelve sin duplicar. Devuelve {id, nombres, especialidad, telefono, institucion, activo, creado}. ESTADO_INVALIDO si el existente está desactivado.';

create function public.actualizar_medico(
  p_id           bigint,
  p_nombres      text,
  p_especialidad text default null,
  p_telefono     text default null,
  p_institucion  text default null,
  p_activo       boolean default true
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_nombres text;
  v_medico  public.medico%rowtype;
begin
  perform app.exigir_rol('admin', 'dueno');

  select m.* into v_medico from public.medico m where m.id = p_id for update;
  if not found then
    raise exception using errcode = 'P0002', hint = 'NO_ENCONTRADO',
      message = 'No se encontró el médico.';
  end if;
  if v_medico.fusionado_en_id is not null then
    raise exception using errcode = 'P0001', hint = 'ESTADO_INVALIDO',
      message = 'Este médico se fusionó con otro y ya no se puede editar.';
  end if;

  v_nombres := app.texto_opcional(p_nombres, 150, 'El nombre del médico');
  if app.clave_medico(v_nombres) is null then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Escriba el nombre del médico.';
  end if;
  if exists (select 1 from public.medico m
             where m.clave = app.clave_medico(v_nombres) and m.fusionado_en_id is null and m.id <> p_id) then
    raise exception using errcode = '23505', hint = 'DUPLICADO',
      message = 'Ya existe otro médico con ese nombre. Si es la misma persona, fusiónelos.';
  end if;

  update public.medico
     set nombres = v_nombres,
         especialidad = app.texto_opcional(p_especialidad, 100, 'La especialidad'),
         telefono = app.texto_opcional(p_telefono, 30, 'El teléfono'),
         institucion = app.texto_opcional(p_institucion, 150, 'La institución'),
         activo = coalesce(p_activo, true)
   where id = p_id
  returning * into v_medico;

  return jsonb_build_object(
    'id', v_medico.id, 'nombres', v_medico.nombres, 'especialidad', v_medico.especialidad,
    'telefono', v_medico.telefono, 'institucion', v_medico.institucion, 'activo', v_medico.activo);
end;
$$;
comment on function public.actualizar_medico(bigint, text, text, text, text, boolean) is 'Edita o activa/desactiva un médico (admin, dueño). Las órdenes conservan su texto original. DUPLICADO si el nombre choca con otro médico vigente (fusiónelos); ESTADO_INVALIDO si el médico ya fue fusionado.';

create function public.fusionar_medicos(p_origen_id bigint, p_destino_id bigint, p_motivo text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_motivo text;
  v_n      int;
  v_origen public.medico%rowtype;
  v_destino public.medico%rowtype;
begin
  perform app.exigir_rol('admin', 'dueno');

  v_motivo := app.texto_opcional(p_motivo, 300, 'El motivo');
  if v_motivo is null then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Indique el motivo de la fusión.';
  end if;
  if p_origen_id is null or p_destino_id is null or p_origen_id = p_destino_id then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Elija dos médicos distintos: el duplicado y el que se conserva.';
  end if;

  -- Bloqueo en orden de id para que dos fusiones cruzadas no se bloqueen.
  perform 1 from public.medico m where m.id in (p_origen_id, p_destino_id) order by m.id for update;
  select m.* into v_origen from public.medico m where m.id = p_origen_id;
  select m.* into v_destino from public.medico m where m.id = p_destino_id;
  if v_origen.id is null or v_destino.id is null then
    raise exception using errcode = 'P0002', hint = 'NO_ENCONTRADO',
      message = 'No se encontró uno de los médicos.';
  end if;
  if v_origen.fusionado_en_id is not null or v_destino.fusionado_en_id is not null then
    raise exception using errcode = 'P0001', hint = 'ESTADO_INVALIDO',
      message = 'Uno de los médicos ya fue fusionado. Actualice la lista e intente de nuevo.';
  end if;

  update public.orden set medico_id = p_destino_id where medico_id = p_origen_id;
  get diagnostics v_n = row_count;

  -- Aplanar: los que ya apuntaban al duplicado pasan al destino.
  update public.medico set fusionado_en_id = p_destino_id where fusionado_en_id = p_origen_id;

  update public.medico
     set fusionado_en_id = p_destino_id,
         fusionado_at = now(),
         fusionado_por = app.actor_actual(),
         motivo_fusion = v_motivo,
         activo = false
   where id = p_origen_id;

  return jsonb_build_object('origen_id', p_origen_id, 'destino_id', p_destino_id, 'ordenes_reasignadas', v_n);
end;
$$;
comment on function public.fusionar_medicos(bigint, bigint, text) is 'Fusiona un médico duplicado (p_origen_id) en otro (p_destino_id): reasigna sus órdenes, lo desactiva y registra quién, cuándo y por qué (audit_log). Admin y dueño. Devuelve {origen_id, destino_id, ordenes_reasignadas}.';

-- Búsqueda para el autocompletar (SECURITY INVOKER: la RLS decide qué se ve).
create function public.buscar_medicos(p_texto text default null, p_limite int default 10, p_incluir_inactivos boolean default false)
returns table (id bigint, nombres text, especialidad text, telefono text, institucion text, activo boolean, ordenes bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select m.id, m.nombres, m.especialidad, m.telefono, m.institucion, m.activo,
         (select count(*) from public.orden o where o.medico_id = m.id) as ordenes
  from public.medico m
  where m.fusionado_en_id is null
    and (m.activo or coalesce(p_incluir_inactivos, false))
    and (app.clave_medico(p_texto) is null
         or m.clave like '%' || app.clave_medico(p_texto) || '%')
  order by (m.clave like app.clave_medico(p_texto) || '%') desc nulls last, m.nombres, m.id
  limit least(greatest(coalesce(p_limite, 10), 1), 500)
$$;
comment on function public.buscar_medicos(text, int, boolean) is 'Médicos vigentes (no fusionados) cuyo nombre contiene p_texto, sin distinguir tildes, mayúsculas ni el título Dr./Dra. Primero los que empiezan así. ordenes = órdenes vinculadas. Visible para admin, dueño y recepción (RLS).';

-- -----------------------------------------------------------------------------
-- 5. Reporte por médico (Gestión).
-- -----------------------------------------------------------------------------
create function public.reporte_medicos(p_desde date, p_hasta date)
returns table (
  medico_id     bigint,
  nombres       text,
  especialidad  text,
  institucion   text,
  ordenes       integer,
  estudios      integer,
  estudios_lab  integer,
  estudios_eco  integer,
  estudios_rx   integer,
  estudios_den  integer,
  ingresos      numeric(14,2),
  ingresos_lab  numeric(14,2),
  ingresos_eco  numeric(14,2),
  ingresos_rx   numeric(14,2),
  ingresos_den  numeric(14,2)
)
language plpgsql
volatile -- valida y lanza (convenciones §5); no escribe
security definer
set search_path = ''
as $$
begin
  perform app.exigir_rol('admin', 'dueno');
  perform app.exigir_rango_fechas(p_desde, p_hasta);
  if p_hasta - p_desde > 731 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El periodo puede abarcar hasta dos años.';
  end if;

  return query
  with ord as (
    select o.id, o.medico_id
    from public.orden o
    where o.fecha between p_desde and p_hasta and o.estado_pago <> 'ANULADO'
  ), est as (
    select o.medico_id,
           count(distinct o.id)::integer as ordenes,
           count(e.id)::integer as estudios,
           count(e.id) filter (where e.area = 'LAB')::integer as lab,
           count(e.id) filter (where e.area = 'ECO')::integer as eco,
           count(e.id) filter (where e.area = 'RX')::integer as rx,
           count(e.id) filter (where e.area = 'DEN')::integer as den
    from ord o
    left join public.estudio e on e.orden_id = o.id and e.estado <> 'ANULADO'
    group by o.medico_id
  ), mov as (
    -- Misma regla que el Panel: pagos y devoluciones del periodo (base caja)
    -- repartidos por área entre los estudios vigentes de la orden.
    select coalesce(p.orden_id, d.orden_id) as orden_id, m.area, m.monto
    from app.panel_movimientos(p_desde, p_hasta) m
    left join public.pago p on m.clave like 'P%' and p.id = substr(m.clave, 2)::bigint
    left join public.devolucion d on m.clave like 'D%' and d.id = substr(m.clave, 2)::bigint
    where m.clave like 'P%' or m.clave like 'D%'
  ), ing as (
    select o.medico_id,
           sum(mv.monto) as total,
           sum(mv.monto) filter (where mv.area = 'LAB') as lab,
           sum(mv.monto) filter (where mv.area = 'ECO') as eco,
           sum(mv.monto) filter (where mv.area = 'RX') as rx,
           sum(mv.monto) filter (where mv.area = 'DEN') as den
    from mov mv
    join public.orden o on o.id = mv.orden_id
    group by o.medico_id
  ), filas as (
    select nullif(k.mid, 0) as mid, e.ordenes, e.estudios, e.lab, e.eco, e.rx, e.den,
           i.total, i.lab as ilab, i.eco as ieco, i.rx as irx, i.den as iden
    from (select coalesce(x.medico_id, 0) as mid from est x
          union select coalesce(y.medico_id, 0) from ing y) k
    left join est e on coalesce(e.medico_id, 0) = k.mid
    left join ing i on coalesce(i.medico_id, 0) = k.mid
  )
  select f.mid, coalesce(m.nombres, 'Sin médico'), m.especialidad, m.institucion,
         coalesce(f.ordenes, 0), coalesce(f.estudios, 0),
         coalesce(f.lab, 0), coalesce(f.eco, 0), coalesce(f.rx, 0), coalesce(f.den, 0),
         coalesce(f.total, 0)::numeric(14,2), coalesce(f.ilab, 0)::numeric(14,2),
         coalesce(f.ieco, 0)::numeric(14,2), coalesce(f.irx, 0)::numeric(14,2),
         coalesce(f.iden, 0)::numeric(14,2)
  from filas f
  left join public.medico m on m.id = f.mid
  order by coalesce(f.total, 0) desc, coalesce(f.ordenes, 0) desc, (f.mid is null), m.nombres;
end;
$$;
comment on function public.reporte_medicos(date, date) is 'Reporte por médico solicitante de [p_desde, p_hasta] (admin y dueño). ordenes/estudios: órdenes con fecha en el periodo, sin anuladas ni estudios ANULADO, por área. ingresos: cobrado en el periodo (pagos menos devoluciones, base caja) con el reparto por área del Panel (app.panel_movimientos). medico_id NULL = «Sin médico». La suma de ingresos de todas las filas = ingresos por área del Panel (sin OTROS).';

-- -----------------------------------------------------------------------------
-- 6. crear_orden con p_medico_id (se reemplaza la firma de 6 parámetros).
-- -----------------------------------------------------------------------------
drop function public.crear_orden(bigint, bigint[], text, text, text, uuid);

create function public.crear_orden(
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
    insert into public.medico (nombres, created_by)
    values (v_medico, app.actor_actual())
    on conflict (clave) where fusionado_en_id is null do nothing
    returning id into v_medico_id;
    if v_medico_id is null then
      select m.id into v_medico_id from public.medico m
      where m.clave = app.clave_medico(v_medico) and m.fusionado_en_id is null;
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

-- -----------------------------------------------------------------------------
-- 7. Permisos de las RPC.
-- -----------------------------------------------------------------------------
revoke execute on function
  public.crear_medico(text, text, text, text),
  public.actualizar_medico(bigint, text, text, text, text, boolean),
  public.fusionar_medicos(bigint, bigint, text),
  public.buscar_medicos(text, int, boolean),
  public.reporte_medicos(date, date),
  public.crear_orden(bigint, bigint[], text, text, text, uuid, bigint)
from public, anon;
grant execute on function
  public.crear_medico(text, text, text, text),
  public.actualizar_medico(bigint, text, text, text, text, boolean),
  public.fusionar_medicos(bigint, bigint, text),
  public.buscar_medicos(text, int, boolean),
  public.reporte_medicos(date, date),
  public.crear_orden(bigint, bigint[], text, text, text, uuid, bigint)
to authenticated;
