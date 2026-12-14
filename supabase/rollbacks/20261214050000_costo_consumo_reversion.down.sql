-- Reversión manual de 20261214050000_costo_consumo_reversion.sql (solo desarrollo).
-- Uso: psql "$DB_URL" -f supabase/rollbacks/20261214050000_costo_consumo_reversion.down.sql
-- y luego borrar la fila de supabase_migrations.schema_migrations con version = '20261214050000'.
-- Restaura costo_consumo tal como quedó en 20261213090000_estado_resultados.sql
-- (cada movimiento, REVERSION incluida, al costo vigente en su jornada).
-- Firma, permisos y grants no cambian.
begin;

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

commit;
