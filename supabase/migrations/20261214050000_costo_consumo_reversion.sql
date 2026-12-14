-- =============================================================================
-- TITA-210 (seguimiento de M5-02) — costo_consumo: la REVERSION se valora al
-- costo del CONSUMO que revierte.
--   * Antes: cada movimiento se valoraba al costo vigente en su jornada. Si el
--     costo del insumo cambiaba entre el consumo y su reversión (anulación de
--     la orden), el consumo revertido no netaba 0.
--   * Ahora: una REVERSION se valora al costo de los CONSUMO previos del mismo
--     (estudio, insumo, lote) — los que app.revertir_consumo_orden devuelve —,
--     promedio ponderado por cantidad, cada uno a su costo vigente. Sin CONSUMO
--     enlazado (p. ej. sin estudio): costo de su propia jornada, como antes.
--   * Encabezado y comentario coherentes con el código: un movimiento sin costo
--     registrado se valora NULL, no suma a los totales (cuenta como 0) y la
--     línea sale con sin_costo = true.
-- Misma firma, permisos y forma del JSON: no cambia el contrato.
-- Reversión: supabase/rollbacks/20261214050000_costo_consumo_reversion.down.sql
-- =============================================================================

-- -----------------------------------------------------------------------------
-- RPC costo_consumo (solo admin; informativo, fuera del P&G)
-- -----------------------------------------------------------------------------
-- Por insumo, movimientos del kardex en el rango (instante en hora Ecuador):
--   * consumo neto = CONSUMO − REVERSION (los estudios anulados se compensan),
--   * merma (MERMA, incluida la de anulación con insumos usados),
--   * salida manual (SALIDA_MANUAL).
-- CONSUMO, MERMA y SALIDA_MANUAL se valoran al costo vigente en su jornada; la
-- REVERSION, al costo de los CONSUMO que revierte. AJUSTE y ENTRADA no son
-- consumo. Sin costo registrado → el movimiento vale NULL: no suma a los
-- totales (cuenta como 0) y la línea sale con sin_costo = true.
create or replace function public.costo_consumo(p_desde date, p_hasta date)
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
           case when m.tipo = 'REVERSION' and orig.n > 0
                then orig.costo -- al costo del CONSUMO que revierte
                else app.costo_insumo_vigente(m.insumo_id, app.hoy(m.created_at))
           end as costo
    from public.movimiento_inventario m
    -- CONSUMO previos del mismo estudio, insumo y lote: costo promedio
    -- ponderado (cada uno a su costo vigente); NULL si alguno no tenía costo.
    left join lateral (
      select count(*) as n,
             case when bool_and(c.costo is not null) then sum(c.cant * c.costo) / sum(c.cant) end as costo
      from (
        select -o.cantidad as cant,
               app.costo_insumo_vigente(o.insumo_id, app.hoy(o.created_at)) as costo
        from public.movimiento_inventario o
        where m.tipo = 'REVERSION'
          and o.estudio_id = m.estudio_id
          and o.insumo_id = m.insumo_id
          and o.lote_id = m.lote_id
          and o.tipo = 'CONSUMO'
          and o.id < m.id
      ) c
    ) orig on true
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
comment on function public.costo_consumo(date, date) is 'Reporte informativo del costo de los insumos usados en las jornadas de Ecuador [p_desde, p_hasta] (M5-02, TITA-210): por insumo, consumo neto (CONSUMO − REVERSION), mermas y salidas manuales. CONSUMO, MERMA y SALIDA_MANUAL se valoran al costo vigente (costo_insumo) en su jornada; una REVERSION, al costo de los CONSUMO que revierte (mismo estudio, insumo y lote; promedio ponderado), así un consumo revertido neta 0 aunque el costo haya cambiado. Una REVERSION sin CONSUMO previo enlazado usa el costo de su propia jornada. NO entra al estado de resultados (P-27). Movimiento sin costo registrado: se valora NULL, no suma a los totales (cuenta como 0) y su línea sale con sin_costo = true. Solo admin. Errores: PERMISO_DENEGADO, DATO_INVALIDO.';
