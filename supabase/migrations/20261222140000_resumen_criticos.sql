-- =============================================================================
-- TITA-259 — Resumen diario: valores críticos de laboratorio (seguimiento de TITA-250).
--   * app.criticos_dia(fecha): estudios (no anulados) cuya versión en curso tiene
--     valores críticos y se validó (o firmó la corrección) ese día en Ecuador, con
--     notificado = ya existe fila en notificacion_critico.
--   * app.resumen_diario_datos añade a «alertas»: criticos y criticos_sin_aviso.
--     Las alertas son foto fuera de la huella: no crean versión nueva por sí solas.
--     Los resúmenes ya guardados no traen estas claves: se leen como 0.
-- Reversión: supabase/rollbacks/20261222140000_resumen_criticos.down.sql
-- =============================================================================
create function app.criticos_dia(p_fecha date)
returns table (estudio_id bigint, notificado boolean)
language sql
stable
set search_path = ''
as $$
  select e.id,
         exists (select 1 from public.notificacion_critico n
                 where n.estudio_id = e.id and n.correccion_id is not distinct from v.correccion_id)
  from public.estudio e
  cross join lateral (select app.correccion_vigente(e.id) as correccion_id) v
  left join public.correccion_informe ci on ci.id = v.correccion_id
  where e.estado <> 'ANULADO'
    and exists (select 1 from public.resultado_lab r
                where r.estudio_id = e.id and r.critico is not null
                  and r.correccion_id is not distinct from v.correccion_id)
    and case when v.correccion_id is null then e.validado_at else ci.firmado_at end
        >= (p_fecha::timestamp at time zone app.zona_horaria())
    and case when v.correccion_id is null then e.validado_at else ci.firmado_at end
        < ((p_fecha + 1)::timestamp at time zone app.zona_horaria())
$$;
comment on function app.criticos_dia(date) is 'Estudios con valores críticos validados (o corregidos y firmados) el día p_fecha, con notificado = aviso registrado (TITA-259). Interna.';
revoke execute on function app.criticos_dia(date) from public, anon, authenticated;

create or replace function app.resumen_diario_datos(p_fecha date)
returns jsonb
language plpgsql
volatile -- llama a panel_cifras (volatile)
set search_path = ''
as $$
declare
  v_c      jsonb := app.panel_cifras(p_fecha, p_fecha);
  v_hoy    date := app.hoy();
  v_formas jsonb;
  v_areas  jsonb;
  v_otros  numeric(14,2);
  v_atr    jsonb;
  v_inv    jsonb;
  v_cajas  integer;
  v_crit   integer;
  v_crit_sa integer;
begin
  -- Ingresos netos por forma de pago (EFECTIVO y TRANSFERENCIA siempre).
  select jsonb_agg(jsonb_build_object(
           'metodo', x.metodo,
           'monto', coalesce((select sum(m.monto) from app.panel_movimientos(p_fecha, p_fecha) m
                              where m.metodo = x.metodo), 0)::numeric(14,2)
         ) order by x.orden, x.metodo)
    into v_formas
  from (
    select y.metodo, min(y.orden) as orden
    from (select 'EFECTIVO' as metodo, 1 as orden
          union all select 'TRANSFERENCIA', 2
          union all select m.metodo, 3 from app.panel_movimientos(p_fecha, p_fecha) m) y
    group by y.metodo
  ) x;

  -- Por área: ingresos (reparto del panel), órdenes y estudios atendidos.
  select jsonb_agg(jsonb_build_object(
           'area', a.codigo,
           'nombre', a.nombre,
           'ingresos', coalesce((select sum(m.monto) from app.panel_movimientos(p_fecha, p_fecha) m
                                 where m.area = a.codigo), 0)::numeric(14,2),
           'ordenes', coalesce(e.ordenes, 0),
           'estudios', coalesce(e.estudios, 0)
         ) order by case a.codigo when 'LAB' then 1 when 'ECO' then 2 when 'RX' then 3 when 'DEN' then 4 else 5 end, a.codigo)
    into v_areas
  from public.area a
  left join (
    select e.area, count(*) as estudios, count(distinct e.orden_id) as ordenes
    from public.estudio e
    join public.orden o on o.id = e.orden_id
    where o.estado_pago = 'PAGADO' and e.estado <> 'ANULADO' and o.fecha = p_fecha
    group by e.area
  ) e on e.area = a.codigo;

  select coalesce(sum(m.monto), 0)::numeric(14,2) into v_otros
  from app.panel_movimientos(p_fecha, p_fecha) m where m.area is null;

  -- Alertas (situación al generar).
  select jsonb_agg(jsonb_build_object('area', a.codigo, 'nombre', a.nombre, 'cantidad', coalesce(x.n, 0))
           order by case a.codigo when 'LAB' then 1 when 'ECO' then 2 when 'RX' then 3 when 'DEN' then 4 else 5 end, a.codigo)
    into v_atr
  from public.area a
  left join (
    select e.area, count(*) as n
    from public.estudio e
    where e.estado in ('PENDIENTE', 'EN_PROCESO', 'POR_VALIDAR') and e.fecha_compromiso < now()
    group by e.area
  ) x on x.area = a.codigo;

  select jsonb_build_object(
    'lotes_vencidos', (select count(*) from public.lote l
                       where not l.generico and l.cantidad_disponible > 0
                         and app.semaforo_lote(l.fecha_caducidad, v_hoy) = 'VENCIDO'),
    'lotes_por_vencer', (select count(*) from public.lote l
                         where not l.generico and l.cantidad_disponible > 0
                           and app.semaforo_lote(l.fecha_caducidad, v_hoy) in ('ROJO', 'AMARILLO')),
    'reposicion_pendiente', (select count(*) from public.lista_reposicion r where r.estado = 'PENDIENTE'),
    'bajo_minimo', (select count(*) from public.v_stock_insumo s where s.activo and s.bajo_minimo),
    'faltantes', (select count(*) from public.faltante_consumo f where not f.resuelto)
  ) into v_inv;

  select count(*), count(*) filter (where not c.notificado) into v_crit, v_crit_sa
  from app.criticos_dia(p_fecha) c;

  select count(*) into v_cajas from public.sesion_caja s where s.estado in ('ABIERTA', 'REABIERTA');

  return jsonb_build_object(
    'fecha', p_fecha,
    'ingresos', (v_c ->> 'ingresos')::numeric(14,2),
    'egresos', (v_c ->> 'egresos')::numeric(14,2),
    'utilidad', (v_c ->> 'utilidad')::numeric(14,2),
    'ordenes', (v_c ->> 'ordenes')::integer,
    'estudios', (v_c ->> 'estudios')::integer,
    'formas_pago', coalesce(v_formas, '[]'::jsonb),
    'areas', coalesce(v_areas, '[]'::jsonb),
    'otros_ingresos', v_otros,
    'alertas', jsonb_build_object(
      'atrasados', (select coalesce(sum((x ->> 'cantidad')::integer), 0) from jsonb_array_elements(v_atr) x),
      'atrasados_por_area', coalesce(v_atr, '[]'::jsonb),
      'inventario', v_inv,
      'criticos', v_crit,
      'criticos_sin_aviso', v_crit_sa,
      'cajas_abiertas', v_cajas
    )
  );
end;
$$;
comment on function app.resumen_diario_datos(date) is 'Datos del resumen diario de la jornada p_fecha (TITA-250/259): cifras con las mismas fuentes que public.panel_negocio y alertas al momento (atrasados, inventario, críticos, cajas abiertas). Interna: no valida rol.';
