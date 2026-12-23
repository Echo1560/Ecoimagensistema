-- Reversión de supabase/migrations/20261222130000_resumen_criticos.sql (TITA-259). Solo desarrollo.
-- Repone resumen_diario_datos como estaba en 20261222010000 y borra app.criticos_dia.
begin;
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
      'cajas_abiertas', v_cajas
    )
  );
end;
$$;
drop function app.criticos_dia(date);
commit;
