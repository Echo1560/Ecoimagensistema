-- =============================================================================
-- TITA-237 — Panel del negocio: los estudios ANULADO no se llevan parte del
-- reparto de ingresos por área.
--   * app.panel_movimientos reparte cada pago y devolución entre las áreas de
--     los estudios VIGENTES de la orden (estado <> 'ANULADO').
--   * Caso límite: si todos los estudios de la orden están anulados (orden
--     anulada con su pago y su devolución), se usan las áreas originales,
--     como antes: el monto no se pierde y la suma por área sigue igual a
--     estado_resultados.ingresos.total.
--   * Misma firma y mismo tipo de retorno: CREATE OR REPLACE conserva los
--     permisos (sin EXECUTE para public, anon ni authenticated); se repite el
--     REVOKE por si acaso. La función sigue siendo interna (SQL, STABLE,
--     search_path = ''); la única puerta es public.panel_negocio (SECURITY
--     DEFINER, app.exigir_rol('admin', 'dueno')), que no cambia.
-- Reversión: supabase/rollbacks/20261220050000_panel_reparto_sin_anulados.down.sql
-- =============================================================================

create or replace function app.panel_movimientos(p_desde date, p_hasta date)
returns table (clave text, dia date, area text, metodo text, monto numeric(14,2))
language sql
stable
set search_path = ''
as $$
  with mov as (
    select 'P' || p.id as clave, p.orden_id, app.hoy(p.created_at) as dia, p.metodo, p.monto
    from public.pago p
    where p.anulado_at is null
      and p.created_at >= app.inicio_jornada(p_desde) and p.created_at < app.inicio_jornada(p_hasta + 1)
    union all
    select 'D' || d.id, d.orden_id, app.hoy(d.created_at), d.metodo, -d.monto
    from public.devolucion d
    where d.created_at >= app.inicio_jornada(p_desde) and d.created_at < app.inicio_jornada(p_hasta + 1)
  ), area_orden as (
    -- Solo los estudios vigentes de la orden. Si TODOS están anulados (orden
    -- anulada: su pago y su devolución), se usan sus áreas originales para
    -- que el monto no se pierda y la suma por área siga cuadrando.
    select e.orden_id, e.area, sum(e.precio_unitario) as sub
    from public.estudio e
    where e.orden_id in (select mov.orden_id from mov)
      and (e.estado <> 'ANULADO'
           or not exists (select 1 from public.estudio v
                          where v.orden_id = e.orden_id and v.estado <> 'ANULADO'))
    group by e.orden_id, e.area
  ), tot as (
    select a.orden_id, sum(a.sub) as total, count(*) as n
    from area_orden a group by a.orden_id
  ), crudo as (
    select m.clave, m.dia, m.metodo, m.monto, a.area,
           case when t.total > 0 then abs(m.monto) * a.sub / t.total
                else abs(m.monto) / t.n end as exacto
    from mov m
    join area_orden a on a.orden_id = m.orden_id
    join tot t on t.orden_id = m.orden_id
  ), base as (
    select c.*, floor(c.exacto * 100) / 100 as piso,
           c.exacto * 100 - floor(c.exacto * 100) as resto
    from crudo c
  ), rk as (
    select b.*,
           row_number() over (partition by b.clave order by b.resto desc, b.area) as rn,
           round((abs(b.monto) - sum(b.piso) over (partition by b.clave)) * 100)::integer as faltan
    from base b
  )
  select rk.clave, rk.dia, rk.area, rk.metodo,
         (sign(rk.monto) * (rk.piso + case when rk.rn <= rk.faltan then 0.01 else 0 end))::numeric(14,2)
  from rk
  union all
  select 'X' || i.id, i.fecha, null, i.forma_pago, i.monto
  from public.ingreso_extraordinario i
  where i.anulado_at is null and i.fecha between p_desde and p_hasta
$$;
comment on function app.panel_movimientos(date, date) is 'Movimientos de ingreso de [p_desde, p_hasta] (base caja): pagos (P…) y devoluciones (D…, negativas) repartidos por área en proporción al precio de los estudios vigentes de la orden (sin los ANULADO, salvo que lo estén todos: entonces sus áreas originales; mayor resto para los centavos) y extraordinarios (X…, área NULL). Suma = estado_resultados.ingresos.total. Interna (TITA-235, TITA-237).';

revoke execute on function app.panel_movimientos(date, date) from public, anon, authenticated;
