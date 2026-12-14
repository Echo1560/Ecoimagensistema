-- =============================================================================
-- M5-02 — Estado de resultados en base a caja y reporte de costo de consumo
-- (RF-25; P-26, P-27).
--   * public.estado_resultados(desde, hasta): ingresos (cobros − devoluciones
--     + ingresos extraordinarios) − egresos por categoría = utilidad neta.
--     Base caja: cuenta el dinero cuando entra o sale, no cuando se factura.
--   * public.costo_consumo(desde, hasta): reporte INFORMATIVO del costo de los
--     insumos consumidos (consumo neto, mermas y salidas manuales). No entra
--     al P&G: la factura del proveedor (egreso INSUMOS_REACTIVOS) ya es el
--     gasto (P-27); sumar el consumo sería contarlo dos veces.
--   * public.costo_insumo: historial de costos unitarios con fecha de vigencia.
--     Solo-agregar: un costo nunca se sobrescribe; uno nuevo (o una
--     corrección) es otra fila. public.registrar_costo_insumo() lo escribe.
--   * Solo admin.
-- Fuera de alcance: UI (M5-04) y la suite obligatoria del P&G (M5-05).
-- Ver docs/convenciones-bd.md §22 y docs/contratos.md §6.
-- Reversión: supabase/rollbacks/20261213090000_estado_resultados.down.sql
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Costo unitario de insumos (historial con vigencia, solo-agregar)
-- -----------------------------------------------------------------------------
create table public.costo_insumo (
  id             bigint generated always as identity primary key,
  insumo_id      bigint not null
                 references public.insumo (id) on delete restrict,
  costo_unitario numeric(12,4) not null
                 constraint costo_insumo_costo_positivo check (costo_unitario > 0),
  vigente_desde  date not null,
  nota           text
                 constraint costo_insumo_nota_valida check (btrim(nota) <> '' and length(nota) <= 200),
  created_at     timestamptz not null default now(),
  created_by     uuid
                 references auth.users (id) on delete restrict
);
comment on table public.costo_insumo is 'Costo unitario de un insumo (USD por unidad del insumo) desde una fecha (M5-02). Solo-agregar: un cambio o una corrección es una fila nueva; el vigente en una fecha es el de mayor vigente_desde <= fecha (y, a igual fecha, el de mayor id). Solo lo usa el reporte de costo de consumo; no entra al P&G (P-27).';
comment on column public.costo_insumo.costo_unitario is 'USD por unidad del insumo (insumo.unidad), hasta 4 decimales (p. ej. costo por prueba o por mL).';
comment on column public.costo_insumo.vigente_desde is 'Jornada (Ecuador) desde la que rige este costo.';
comment on column public.costo_insumo.nota is 'Origen del costo (p. ej. número de factura del proveedor). Opcional.';

create index costo_insumo_vigencia_idx on public.costo_insumo (insumo_id, vigente_desde desc, id desc);
create index costo_insumo_created_by_idx on public.costo_insumo (created_by) where created_by is not null;

create trigger costo_insumo_sin_update
  before update on public.costo_insumo
  for each statement execute function app.tg_bloquear_modificacion();

-- -----------------------------------------------------------------------------
-- 2. Índices para filtrar los movimientos por instante (rango en hora Ecuador)
-- -----------------------------------------------------------------------------
create index pago_created_at_idx on public.pago (created_at) where anulado_at is null;
create index devolucion_created_at_idx on public.devolucion (created_at);
create index movimiento_inventario_consumo_created_at_idx on public.movimiento_inventario (created_at)
  where tipo in ('CONSUMO', 'REVERSION', 'MERMA', 'SALIDA_MANUAL');

-- -----------------------------------------------------------------------------
-- 3. Helpers internos
-- -----------------------------------------------------------------------------
-- Valida el rango de fechas de un reporte.
create function app.exigir_rango_fechas(p_desde date, p_hasta date)
returns void
language plpgsql
volatile -- lanza excepciones (convenciones §5)
set search_path = ''
as $$
begin
  if p_desde is null or p_hasta is null then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Indique las fechas desde y hasta.';
  end if;
  if p_desde > p_hasta then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'La fecha desde no puede ser posterior a la fecha hasta.';
  end if;
end;
$$;
comment on function app.exigir_rango_fechas(date, date) is 'Lanza 22023 DATO_INVALIDO si falta una fecha o desde > hasta.';

-- Inicio de una jornada de Ecuador como instante (00:00 en America/Guayaquil).
create function app.inicio_jornada(p_fecha date)
returns timestamptz
language sql
stable
parallel safe
set search_path = ''
as $$ select (p_fecha::timestamp) at time zone app.zona_horaria() $$;
comment on function app.inicio_jornada(date) is 'Instante en que empieza la jornada p_fecha en Ecuador. El rango [desde, hasta] de un reporte es [inicio_jornada(desde), inicio_jornada(hasta + 1)).';

-- Costo unitario vigente de un insumo en una fecha (NULL si no hay).
create function app.costo_insumo_vigente(p_insumo_id bigint, p_fecha date)
returns numeric
language sql
stable
set search_path = ''
as $$
  select c.costo_unitario
  from public.costo_insumo c
  where c.insumo_id = p_insumo_id and c.vigente_desde <= p_fecha
  order by c.vigente_desde desc, c.id desc
  limit 1
$$;
comment on function app.costo_insumo_vigente(bigint, date) is 'Costo unitario vigente del insumo en la fecha (mayor vigente_desde <= fecha; a igual fecha, el último registrado). NULL si no tiene costo.';

-- -----------------------------------------------------------------------------
-- 4. RPC registrar_costo_insumo (solo admin)
-- -----------------------------------------------------------------------------
create function public.registrar_costo_insumo(
  p_insumo_id      bigint,
  p_costo_unitario numeric,
  p_vigente_desde  date default null,
  p_nota           text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_fecha date := coalesce(p_vigente_desde, app.hoy());
  v_nota  text := app.texto_normalizado(p_nota);
  v_costo public.costo_insumo;
begin
  perform app.exigir_rol('admin');

  if not exists (select 1 from public.insumo i where i.id = p_insumo_id) then
    raise exception using errcode = 'P0002', hint = 'NO_ENCONTRADO',
      message = 'El insumo no existe.';
  end if;
  if p_costo_unitario is null or p_costo_unitario <= 0
     or p_costo_unitario <> round(p_costo_unitario, 4)
     or p_costo_unitario >= 100000000 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El costo unitario debe ser mayor que 0 y tener hasta 4 decimales.';
  end if;
  if v_fecha > app.hoy() then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'La fecha de vigencia no puede ser futura.';
  end if;
  if length(v_nota) > 200 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'La nota puede tener hasta 200 caracteres.';
  end if;

  insert into public.costo_insumo (insumo_id, costo_unitario, vigente_desde, nota, created_by)
  values (p_insumo_id, p_costo_unitario, v_fecha, v_nota, app.actor_actual())
  returning * into v_costo;

  return jsonb_build_object(
    'id', v_costo.id,
    'insumo_id', v_costo.insumo_id,
    'costo_unitario', v_costo.costo_unitario,
    'vigente_desde', v_costo.vigente_desde,
    'nota', v_costo.nota,
    'created_at', v_costo.created_at
  );
end;
$$;
comment on function public.registrar_costo_insumo(bigint, numeric, date, text) is 'Registra el costo unitario de un insumo desde una fecha (solo admin; no futura; por defecto hoy). No sobrescribe: una corrección es otra fila (a igual fecha gana la última). Errores: PERMISO_DENEGADO, NO_ENCONTRADO, DATO_INVALIDO.';

-- -----------------------------------------------------------------------------
-- 5. RPC estado_resultados (solo admin)
-- -----------------------------------------------------------------------------
-- Base caja (P-26), por jornada de Ecuador:
--   * cobros: pagos sin anular (un pago anulado es una corrección de registro,
--     no dinero recibido), por el instante en que se registraron.
--   * devoluciones: por el instante de la devolución (puede caer en otro
--     período que el cobro: base caja).
--   * extraordinarios: ingreso_extraordinario.fecha, sin anular.
--   * egresos: egreso.fecha_pago, sin anular, por categoría (incluye la caja
--     chica). El inventario consumido NO entra (P-27).
create function public.estado_resultados(p_desde date, p_hasta date)
returns jsonb
language plpgsql
volatile -- valida y lanza (convenciones §5)
security definer
set search_path = ''
as $$
declare
  v_ini            timestamptz;
  v_fin            timestamptz;
  v_cobros         numeric(14,2);
  v_n_cobros       integer;
  v_devoluciones   numeric(14,2);
  v_n_devoluciones integer;
  v_extra          numeric(14,2);
  v_n_extra        integer;
  v_egresos        jsonb;
  v_total_egresos  numeric(14,2);
  v_total_ingresos numeric(14,2);
begin
  perform app.exigir_rol('admin');
  perform app.exigir_rango_fechas(p_desde, p_hasta);

  v_ini := app.inicio_jornada(p_desde);
  v_fin := app.inicio_jornada(p_hasta + 1);

  select coalesce(sum(p.monto), 0), count(*)
    into v_cobros, v_n_cobros
  from public.pago p
  where p.anulado_at is null and p.created_at >= v_ini and p.created_at < v_fin;

  select coalesce(sum(d.monto), 0), count(*)
    into v_devoluciones, v_n_devoluciones
  from public.devolucion d
  where d.created_at >= v_ini and d.created_at < v_fin;

  select coalesce(sum(i.monto), 0), count(*)
    into v_extra, v_n_extra
  from public.ingreso_extraordinario i
  where i.anulado_at is null and i.fecha between p_desde and p_hasta;

  -- Las cuatro categorías siempre presentes (en 0 si no hubo egresos).
  select jsonb_object_agg(c.categoria, coalesce(e.total, 0)::numeric(14,2) order by c.orden),
         coalesce(sum(e.total), 0)
    into v_egresos, v_total_egresos
  from (values (1, 'GASTOS_FIJOS'), (2, 'INSUMOS_REACTIVOS'), (3, 'MANTENIMIENTO'), (4, 'CAJA_CHICA'))
         as c (orden, categoria)
  left join (
    select e.categoria, sum(e.monto) as total
    from public.egreso e
    where e.anulado_at is null and e.fecha_pago between p_desde and p_hasta
    group by e.categoria
  ) e on e.categoria = c.categoria;

  v_total_ingresos := v_cobros - v_devoluciones + v_extra;

  return jsonb_build_object(
    'desde', p_desde,
    'hasta', p_hasta,
    'ingresos', jsonb_build_object(
      'cobros', v_cobros,
      'devoluciones', v_devoluciones,
      'extraordinarios', v_extra,
      'total', v_total_ingresos
    ),
    'egresos', v_egresos || jsonb_build_object('total', v_total_egresos),
    'utilidad_neta', (v_total_ingresos - v_total_egresos)::numeric(14,2),
    'cantidad_cobros', v_n_cobros,
    'cantidad_devoluciones', v_n_devoluciones,
    'cantidad_extraordinarios', v_n_extra
  );
end;
$$;
comment on function public.estado_resultados(date, date) is 'Estado de resultados en base a caja (RF-25, P-26) para las jornadas de Ecuador [p_desde, p_hasta]. ingresos = cobros (pagos sin anular) − devoluciones + extraordinarios (sin anular); egresos por categoría (sin anular, por fecha_pago); utilidad_neta = ingresos − egresos. El consumo de inventario no entra (P-27; ver costo_consumo). Solo admin. Errores: PERMISO_DENEGADO, DATO_INVALIDO.';

-- -----------------------------------------------------------------------------
-- 6. RPC costo_consumo (solo admin; informativo, fuera del P&G)
-- -----------------------------------------------------------------------------
-- Por insumo, movimientos del kardex en el rango (instante en hora Ecuador):
--   * consumo neto = CONSUMO − REVERSION (los estudios anulados se compensan),
--   * merma (MERMA, incluida la de anulación con insumos usados),
--   * salida manual (SALIDA_MANUAL).
-- Cada movimiento se valora al costo vigente en su jornada. AJUSTE y ENTRADA
-- no son consumo. Sin costo registrado → costo NULL y sin_costo = true.
create function public.costo_consumo(p_desde date, p_hasta date)
returns jsonb
language plpgsql
volatile -- valida y lanza (convenciones §5)
security definer
set search_path = ''
as $$
declare
  v_ini    timestamptz;
  v_fin    timestamptz;
  v_lineas jsonb;
  v_total  numeric(14,2);
  v_sin    integer;
begin
  perform app.exigir_rol('admin');
  perform app.exigir_rango_fechas(p_desde, p_hasta);

  v_ini := app.inicio_jornada(p_desde);
  v_fin := app.inicio_jornada(p_hasta + 1);

  with mov as (
    select m.insumo_id, m.tipo,
           -m.cantidad as salida, -- CONSUMO/MERMA/SALIDA_MANUAL > 0; REVERSION < 0
           app.costo_insumo_vigente(m.insumo_id, app.hoy(m.created_at)) as costo
    from public.movimiento_inventario m
    where m.tipo in ('CONSUMO', 'REVERSION', 'MERMA', 'SALIDA_MANUAL')
      and m.created_at >= v_ini and m.created_at < v_fin
  ), por_insumo as (
    select mov.insumo_id,
           coalesce(sum(mov.salida) filter (where mov.tipo in ('CONSUMO', 'REVERSION')), 0)::numeric(12,3) as cantidad_consumo,
           coalesce(sum(mov.salida) filter (where mov.tipo = 'MERMA'), 0)::numeric(12,3) as cantidad_merma,
           coalesce(sum(mov.salida) filter (where mov.tipo = 'SALIDA_MANUAL'), 0)::numeric(12,3) as cantidad_salida_manual,
           round(coalesce(sum(mov.salida * mov.costo) filter (where mov.tipo in ('CONSUMO', 'REVERSION')), 0), 2) as costo_consumo,
           round(coalesce(sum(mov.salida * mov.costo) filter (where mov.tipo = 'MERMA'), 0), 2) as costo_merma,
           round(coalesce(sum(mov.salida * mov.costo) filter (where mov.tipo = 'SALIDA_MANUAL'), 0), 2) as costo_salida_manual,
           bool_or(mov.costo is null) as sin_costo
    from mov
    group by mov.insumo_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'insumo_id', i.id,
           'codigo', i.codigo,
           'nombre', i.nombre,
           'unidad', i.unidad,
           'categoria', i.categoria,
           'cantidad_consumo', p.cantidad_consumo,
           'cantidad_merma', p.cantidad_merma,
           'cantidad_salida_manual', p.cantidad_salida_manual,
           'costo_consumo', p.costo_consumo::numeric(14,2),
           'costo_merma', p.costo_merma::numeric(14,2),
           'costo_salida_manual', p.costo_salida_manual::numeric(14,2),
           'costo_total', (p.costo_consumo + p.costo_merma + p.costo_salida_manual)::numeric(14,2),
           'sin_costo', p.sin_costo
         ) order by i.codigo), '[]'::jsonb),
         coalesce(sum(p.costo_consumo + p.costo_merma + p.costo_salida_manual), 0),
         count(*) filter (where p.sin_costo)
    into v_lineas, v_total, v_sin
  from por_insumo p
  join public.insumo i on i.id = p.insumo_id;

  return jsonb_build_object(
    'desde', p_desde,
    'hasta', p_hasta,
    'costo_total', v_total,
    'insumos_sin_costo', v_sin,
    'lineas', v_lineas
  );
end;
$$;
comment on function public.costo_consumo(date, date) is 'Reporte informativo del costo de los insumos usados en las jornadas de Ecuador [p_desde, p_hasta] (M5-02): por insumo, consumo neto (CONSUMO − REVERSION), mermas y salidas manuales, valorados al costo vigente (costo_insumo) en la jornada de cada movimiento. NO entra al estado de resultados (P-27). Movimientos sin costo registrado: costo 0 en los totales y sin_costo = true. Solo admin. Errores: PERMISO_DENEGADO, DATO_INVALIDO.';

-- -----------------------------------------------------------------------------
-- 7. Permisos y RLS
-- -----------------------------------------------------------------------------
revoke execute on function
  app.exigir_rango_fechas(date, date),
  app.inicio_jornada(date),
  app.costo_insumo_vigente(bigint, date)
from public, anon, authenticated;

revoke execute on function
  public.registrar_costo_insumo(bigint, numeric, date, text),
  public.estado_resultados(date, date),
  public.costo_consumo(date, date)
from public, anon;
grant execute on function
  public.registrar_costo_insumo(bigint, numeric, date, text),
  public.estado_resultados(date, date),
  public.costo_consumo(date, date)
to authenticated;

revoke all on public.costo_insumo from anon, authenticated;
grant select on public.costo_insumo to authenticated;

alter table public.costo_insumo enable row level security;

-- Solo el admin ve costos (dato financiero).
create policy costo_insumo_select_admin on public.costo_insumo
  for select to authenticated
  using ((select app.es_admin()));

select app.habilitar_auditoria('public.costo_insumo');
