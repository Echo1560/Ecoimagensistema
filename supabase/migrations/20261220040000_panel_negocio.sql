-- =============================================================================
-- TITA-235 — Panel del negocio: RPC de agregados de SOLO LECTURA para el dueño
-- y el admin.
--   * public.panel_negocio(p_desde, p_hasta) → jsonb con todas las secciones
--     del panel (cifras clave y su comparación con el periodo anterior,
--     ingresos por área, tendencia, top de servicios, formas de pago, egresos
--     por categoría, control de caja, pacientes y operación).
--   * Cuadre: ingresos, egresos y utilidad salen de public.estado_resultados()
--     (misma función, mismas fuentes: base caja, P-26). Ingresos por área,
--     formas de pago y la tendencia reparten ese mismo total; sus sumas
--     coinciden con ingresos.total al centavo.
--   * No escribe nada. SECURITY DEFINER con app.exigir_rol('admin', 'dueno').
-- Ver docs/contratos.md §6 (panel_negocio).
-- Reversión: supabase/rollbacks/20261220040000_panel_negocio.down.sql
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Periodo anterior equivalente
-- -----------------------------------------------------------------------------
-- Si el rango empieza el día 1 de un mes, se compara con los mismos días de
-- N meses antes (N = meses que abarca): mes → mes anterior, mes en curso →
-- mismos días del mes anterior, año → año anterior. Si no, con los mismos
-- días inmediatamente anteriores (hoy → ayer, semana → semana anterior).
create function app.periodo_anterior(p_desde date, p_hasta date, out desde date, out hasta date)
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_meses integer;
begin
  if extract(day from p_desde) = 1 then
    v_meses := (extract(year from p_hasta) - extract(year from p_desde)) * 12
             + extract(month from p_hasta) - extract(month from p_desde) + 1;
    desde := (p_desde::timestamp - make_interval(months => v_meses))::date;
    hasta := (p_hasta::timestamp - make_interval(months => v_meses))::date;
    -- Fin de mes a fin de mes (31 dic → 30 nov, 31 mar → 28/29 feb).
    if p_hasta = (date_trunc('month', p_hasta::timestamp) + interval '1 month - 1 day')::date then
      hasta := (date_trunc('month', hasta::timestamp) + interval '1 month - 1 day')::date;
    end if;
  else
    desde := p_desde - (p_hasta - p_desde + 1);
    hasta := p_desde - 1;
  end if;
end;
$$;
comment on function app.periodo_anterior(date, date) is 'Periodo anterior equivalente para comparar (TITA-235): si p_desde es día 1, los mismos días N meses antes (N = meses que abarca el rango; fin de mes → fin de mes); si no, los mismos días inmediatamente anteriores.';

-- -----------------------------------------------------------------------------
-- 2. Cifras clave de un rango (interno)
-- -----------------------------------------------------------------------------
-- ingresos/egresos/utilidad: public.estado_resultados (cuadre exacto).
-- estudios atendidos: estudios no anulados de órdenes PAGADAS cuya jornada
--   (orden.fecha) cae en el rango.
-- ticket promedio: total de esas órdenes (orden.total, ya con descuento) /
--   número de órdenes, redondeado a centavos en el servidor.
create function app.panel_cifras(p_desde date, p_hasta date)
returns jsonb
language plpgsql
volatile -- llama a estado_resultados (volatile)
set search_path = ''
as $$
declare
  v_er       jsonb := public.estado_resultados(p_desde, p_hasta);
  v_estudios integer;
  v_ordenes  integer;
  v_total    numeric(14,2);
begin
  select count(*) into v_estudios
  from public.estudio e
  join public.orden o on o.id = e.orden_id
  where o.estado_pago = 'PAGADO' and e.estado <> 'ANULADO'
    and o.fecha between p_desde and p_hasta;

  select count(*), coalesce(sum(o.total), 0) into v_ordenes, v_total
  from public.orden o
  where o.estado_pago = 'PAGADO' and o.fecha between p_desde and p_hasta;

  return jsonb_build_object(
    'ingresos', (v_er -> 'ingresos' ->> 'total')::numeric(14,2),
    'egresos', (v_er -> 'egresos' ->> 'total')::numeric(14,2),
    'utilidad', (v_er ->> 'utilidad_neta')::numeric(14,2),
    'estudios', v_estudios,
    'ordenes', v_ordenes,
    'ticket_promedio', (case when v_ordenes = 0 then 0 else round(v_total / v_ordenes, 2) end)::numeric(14,2),
    '_er', v_er
  );
end;
$$;
comment on function app.panel_cifras(date, date) is 'Cifras clave del panel del negocio para [p_desde, p_hasta] (TITA-235). Interna: la llama public.panel_negocio, que ya validó el rol.';

-- Variación actual vs. anterior: {actual, anterior, diferencia, porcentaje}.
-- porcentaje es NULL si el anterior es 0 (no hay base para comparar).
create function app.panel_variacion(p_actual numeric, p_anterior numeric)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'actual', p_actual,
    'anterior', p_anterior,
    'diferencia', p_actual - p_anterior,
    'porcentaje', case when p_anterior = 0 then null
                       else round((p_actual - p_anterior) * 100 / abs(p_anterior), 1) end
  )
$$;
comment on function app.panel_variacion(numeric, numeric) is 'Comparación de una cifra con el periodo anterior: diferencia y porcentaje (NULL si el anterior es 0).';

-- -----------------------------------------------------------------------------
-- 3. Movimientos de ingreso del periodo (interno)
-- -----------------------------------------------------------------------------
-- Misma base que estado_resultados: pagos sin anular (+), devoluciones (−) e
-- ingresos extraordinarios (+, sin área). Cada pago o devolución se reparte
-- entre las áreas de su orden en proporción al precio de sus estudios (el
-- descuento queda prorrateado); los centavos sobrantes van a las áreas con
-- mayor resto (método del mayor resto), así cada movimiento suma exactamente
-- su monto y el total cuadra al centavo con ingresos.total.
create function app.panel_movimientos(p_desde date, p_hasta date)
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
    select e.orden_id, e.area, sum(e.precio_unitario) as sub
    from public.estudio e
    where e.orden_id in (select mov.orden_id from mov)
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
comment on function app.panel_movimientos(date, date) is 'Movimientos de ingreso de [p_desde, p_hasta] (base caja): pagos (P…) y devoluciones (D…, negativas) repartidos por área en proporción al precio de los estudios de la orden (mayor resto para los centavos) y extraordinarios (X…, área NULL). Suma = estado_resultados.ingresos.total. Interna (TITA-235).';

-- -----------------------------------------------------------------------------
-- 4. RPC panel_negocio (admin y dueño; solo lectura)
-- -----------------------------------------------------------------------------
create function public.panel_negocio(p_desde date, p_hasta date)
returns jsonb
language plpgsql
volatile -- valida y lanza (convenciones §5); no escribe
security definer
set search_path = ''
as $$
declare
  v_ini        timestamptz;
  v_fin        timestamptz;
  v_hoy        date := app.hoy();
  v_ant_desde  date;
  v_ant_hasta  date;
  v_act        jsonb;
  v_ant        jsonb;
  v_er         jsonb;
  v_total_ing  numeric(14,2);
  v_total_egr  numeric(14,2);
  v_por_mes    boolean;
  v_areas      jsonb;
  v_tendencia  jsonb;
  v_top_monto  jsonb;
  v_top_cant   jsonb;
  v_formas     jsonb;
  v_egresos    jsonb;
  v_control    jsonb;
  v_pacientes  jsonb;
  v_operacion  jsonb;
  v_inventario jsonb;
begin
  perform app.exigir_rol('admin', 'dueno');
  perform app.exigir_rango_fechas(p_desde, p_hasta);
  if p_hasta - p_desde > 731 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El periodo puede abarcar hasta dos años.';
  end if;

  v_ini := app.inicio_jornada(p_desde);
  v_fin := app.inicio_jornada(p_hasta + 1);
  select a.desde, a.hasta into v_ant_desde, v_ant_hasta from app.periodo_anterior(p_desde, p_hasta) a;

  v_act := app.panel_cifras(p_desde, p_hasta);
  v_ant := app.panel_cifras(v_ant_desde, v_ant_hasta);
  v_er := v_act -> '_er';
  v_total_ing := (v_act ->> 'ingresos')::numeric;
  v_total_egr := (v_act ->> 'egresos')::numeric;

  -- Ingresos por área (las cuatro siempre, en orden; OTROS = extraordinarios).
  with m as (select * from app.panel_movimientos(p_desde, p_hasta))
  select jsonb_agg(jsonb_build_object(
           'area', x.codigo,
           'nombre', x.nombre,
           'monto', x.monto,
           'porcentaje', case when v_total_ing = 0 then 0
                              else round(x.monto * 100 / v_total_ing, 1) end
         ) order by x.orden, x.codigo)
    into v_areas
  from (
    select a.codigo, a.nombre,
           case a.codigo when 'LAB' then 1 when 'ECO' then 2 when 'RX' then 3 when 'DEN' then 4 else 5 end as orden,
           coalesce((select sum(m.monto) from m where m.area = a.codigo), 0)::numeric(14,2) as monto
    from public.area a
    union all
    select 'OTROS', 'Otros ingresos', 99,
           coalesce((select sum(m.monto) from m where m.area is null), 0)::numeric(14,2)
  ) x;

  -- Tendencia: por día hasta 92 días; por mes si el periodo es más largo.
  v_por_mes := p_hasta - p_desde + 1 > 92;
  with m as (select * from app.panel_movimientos(p_desde, p_hasta)),
  cubeta as (
    select greatest(g::date, p_desde) as ini,
           case when v_por_mes then least((g + interval '1 month - 1 day')::date, p_hasta) else g::date end as fin
    from generate_series(
           case when v_por_mes then date_trunc('month', p_desde::timestamp) else p_desde::timestamp end,
           p_hasta::timestamp,
           case when v_por_mes then interval '1 month' else interval '1 day' end) g
  )
  select jsonb_agg(jsonb_build_object(
           'fecha', c.ini,
           'hasta', c.fin,
           'ingresos', coalesce((select sum(m.monto) from m where m.dia between c.ini and c.fin), 0)::numeric(14,2),
           'estudios', (select count(*) from public.estudio e join public.orden o on o.id = e.orden_id
                        where o.estado_pago = 'PAGADO' and e.estado <> 'ANULADO'
                          and o.fecha between c.ini and c.fin)
         ) order by c.ini)
    into v_tendencia
  from cubeta c;

  -- Top 10 servicios (estudios atendidos del periodo, a precio de la orden,
  -- antes de descuento: los descuentos se muestran aparte en control).
  with s as (
    select e.servicio_id, sv.codigo, sv.nombre, e.area,
           count(*) as cantidad, sum(e.precio_unitario)::numeric(14,2) as monto
    from public.estudio e
    join public.orden o on o.id = e.orden_id
    join public.servicio sv on sv.id = e.servicio_id
    where o.estado_pago = 'PAGADO' and e.estado <> 'ANULADO'
      and o.fecha between p_desde and p_hasta
    group by e.servicio_id, sv.codigo, sv.nombre, e.area
  )
  select
    coalesce((select jsonb_agg(to_jsonb(t) order by t.monto desc, t.cantidad desc, t.codigo)
              from (select s.servicio_id, s.codigo, s.nombre, s.area, s.cantidad, s.monto
                    from s order by s.monto desc, s.cantidad desc, s.codigo limit 10) t), '[]'::jsonb),
    coalesce((select jsonb_agg(to_jsonb(t) order by t.cantidad desc, t.monto desc, t.codigo)
              from (select s.servicio_id, s.codigo, s.nombre, s.area, s.cantidad, s.monto
                    from s order by s.cantidad desc, s.monto desc, s.codigo limit 10) t), '[]'::jsonb)
    into v_top_monto, v_top_cant;

  -- Formas de pago: cobros, devoluciones y extraordinarios por método.
  -- La suma de los netos = ingresos.total.
  with m as (select * from app.panel_movimientos(p_desde, p_hasta)),
  metodos as (
    select y.metodo, min(y.orden) as orden
    from (select 'EFECTIVO' as metodo, 1 as orden
          union all select 'TRANSFERENCIA', 2
          union all select m.metodo, 3 from m) y
    group by y.metodo
  ), f as (
    select x.metodo, x.orden,
           coalesce(sum(m.monto) filter (where m.clave like 'P%'), 0)::numeric(14,2) as cobros,
           count(distinct m.clave) filter (where m.clave like 'P%') as n_cobros,
           coalesce(-sum(m.monto) filter (where m.clave like 'D%'), 0)::numeric(14,2) as devoluciones,
           coalesce(sum(m.monto) filter (where m.clave like 'X%'), 0)::numeric(14,2) as extra
    from metodos x
    left join m on m.metodo = x.metodo
    group by x.metodo, x.orden
  )
  select jsonb_agg(jsonb_build_object(
           'metodo', f.metodo,
           'cobros', f.cobros,
           'cantidad_cobros', f.n_cobros,
           'devoluciones', f.devoluciones,
           'extraordinarios', f.extra,
           'neto', (f.cobros - f.devoluciones + f.extra)::numeric(14,2),
           'porcentaje', case when v_total_ing = 0 then 0
                              else round((f.cobros - f.devoluciones + f.extra) * 100 / v_total_ing, 1) end
         ) order by f.orden, f.metodo)
    into v_formas
  from f;

  -- Egresos por categoría: montos de estado_resultados + cantidad.
  select jsonb_agg(jsonb_build_object(
           'categoria', c.categoria,
           'monto', (v_er -> 'egresos' ->> c.categoria)::numeric(14,2),
           'cantidad', (select count(*) from public.egreso e
                        where e.anulado_at is null and e.categoria = c.categoria
                          and e.fecha_pago between p_desde and p_hasta),
           'porcentaje', case when v_total_egr = 0 then 0
                              else round((v_er -> 'egresos' ->> c.categoria)::numeric * 100 / v_total_egr, 1) end
         ) order by c.orden)
    into v_egresos
  from (values (1, 'GASTOS_FIJOS'), (2, 'INSUMOS_REACTIVOS'), (3, 'MANTENIMIENTO'), (4, 'CAJA_CHICA'))
         as c (orden, categoria);

  -- Control: descuentos, anulaciones, devoluciones, arqueos y cajas abiertas.
  select jsonb_build_object(
    'descuentos', (
      select jsonb_build_object('monto', coalesce(sum(o.descuento), 0)::numeric(14,2), 'cantidad', count(*))
      from public.orden o
      where o.descuento > 0 and o.estado_pago <> 'ANULADO' and o.fecha between p_desde and p_hasta),
    'anulaciones', (
      select jsonb_build_object('monto', coalesce(sum(o.total), 0)::numeric(14,2), 'cantidad', count(*))
      from public.orden o
      where o.anulado_at >= v_ini and o.anulado_at < v_fin),
    'devoluciones', jsonb_build_object(
      'monto', (v_er -> 'ingresos' ->> 'devoluciones')::numeric(14,2),
      'cantidad', (v_er ->> 'cantidad_devoluciones')::integer),
    'pagos_anulados', (
      select jsonb_build_object('monto', coalesce(sum(p.monto), 0)::numeric(14,2), 'cantidad', count(*))
      from public.pago p
      where p.anulado_at >= v_ini and p.anulado_at < v_fin),
    'arqueos', (
      -- Cierre vigente (mayor número) de cada sesión, cerrado en el periodo.
      with vig as (
        select distinct on (c.sesion_id) c.sesion_id, c.diferencia, c.created_at
        from public.cierre_caja c
        order by c.sesion_id, c.numero desc
      ), per as (
        select vig.* from vig where vig.created_at >= v_ini and vig.created_at < v_fin
      )
      select jsonb_build_object(
        'cierres', (select count(*) from per),
        'con_diferencia', (select count(*) from per where per.diferencia <> 0),
        'faltante', (select coalesce(-sum(per.diferencia), 0) from per where per.diferencia < 0)::numeric(14,2),
        'sobrante', (select coalesce(sum(per.diferencia), 0) from per where per.diferencia > 0)::numeric(14,2),
        'neto', (select coalesce(sum(per.diferencia), 0) from per)::numeric(14,2),
        'detalle', coalesce((
          select jsonb_agg(jsonb_build_object(
                   'sesion_id', d.sesion_id, 'jornada', s.jornada, 'cajero', pu.nombre,
                   'diferencia', d.diferencia, 'cerrado_at', d.created_at)
                 order by d.created_at desc)
          from (select per.* from per where per.diferencia <> 0
                order by per.created_at desc limit 10) d
          join public.sesion_caja s on s.id = d.sesion_id
          join public.perfil_usuario pu on pu.id = s.cajero_id), '[]'::jsonb)
      )),
    'cajas_abiertas', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'sesion_id', s.id, 'cajero', pu.nombre, 'jornada', s.jornada, 'estado', s.estado,
               'abierta_at', s.abierta_at, 'de_dias_anteriores', s.jornada < v_hoy)
             order by s.jornada, s.abierta_at), '[]'::jsonb)
      from public.sesion_caja s
      join public.perfil_usuario pu on pu.id = s.cajero_id
      where s.estado in ('ABIERTA', 'REABIERTA'))
  ) into v_control;

  -- Pacientes con órdenes (no anuladas) en el periodo: nuevos = su primera
  -- orden no anulada cae en el periodo; recurrentes = ya tenían una antes.
  select jsonb_build_object(
    'atendidos', count(*),
    'nuevos', count(*) filter (where x.primera >= p_desde),
    'recurrentes', count(*) filter (where x.primera < p_desde)
  ) into v_pacientes
  from (
    select o.paciente_id,
           (select min(o2.fecha) from public.orden o2
            where o2.paciente_id = o.paciente_id and o2.estado_pago <> 'ANULADO') as primera
    from public.orden o
    where o.estado_pago <> 'ANULADO' and o.fecha between p_desde and p_hasta
    group by o.paciente_id
  ) x;

  -- Operación (situación actual, no depende del periodo).
  select jsonb_agg(jsonb_build_object(
           'area', a.codigo,
           'nombre', a.nombre,
           'pendientes', coalesce(e.pendientes, 0),
           'en_proceso', coalesce(e.en_proceso, 0),
           'por_validar', coalesce(e.por_validar, 0),
           'listos_entrega', coalesce(e.listos, 0),
           'atrasados', coalesce(e.atrasados, 0)
         ) order by case a.codigo when 'LAB' then 1 when 'ECO' then 2 when 'RX' then 3 when 'DEN' then 4 else 5 end, a.codigo)
    into v_operacion
  from public.area a
  left join (
    select e.area,
           count(*) filter (where e.estado = 'PENDIENTE') as pendientes,
           count(*) filter (where e.estado = 'EN_PROCESO') as en_proceso,
           count(*) filter (where e.estado = 'POR_VALIDAR') as por_validar,
           count(*) filter (where e.estado = 'COMPLETADO') as listos,
           count(*) filter (where e.estado in ('PENDIENTE', 'EN_PROCESO', 'POR_VALIDAR')
                              and e.fecha_compromiso < now()) as atrasados
    from public.estudio e
    where e.estado in ('PENDIENTE', 'EN_PROCESO', 'POR_VALIDAR', 'COMPLETADO')
    group by e.area
  ) e on e.area = a.codigo;

  select jsonb_build_object(
    'lotes_vencidos', (select count(*) from public.lote l
                       where not l.generico and l.cantidad_disponible > 0
                         and app.semaforo_lote(l.fecha_caducidad, v_hoy) = 'VENCIDO'),
    'lotes_por_vencer', (select count(*) from public.lote l
                         where not l.generico and l.cantidad_disponible > 0
                           and app.semaforo_lote(l.fecha_caducidad, v_hoy) in ('ROJO', 'AMARILLO')),
    'reposicion_pendiente', (select count(*) from public.lista_reposicion r where r.estado = 'PENDIENTE'),
    'reposicion_pedida', (select count(*) from public.lista_reposicion r where r.estado = 'PEDIDO'),
    'bajo_minimo', (select count(*) from public.v_stock_insumo s where s.activo and s.bajo_minimo),
    'faltantes', (select count(*) from public.faltante_consumo f where not f.resuelto)
  ) into v_inventario;

  return jsonb_build_object(
    'desde', p_desde,
    'hasta', p_hasta,
    'anterior', jsonb_build_object('desde', v_ant_desde, 'hasta', v_ant_hasta),
    'generado_at', now(),
    'cifras', jsonb_build_object(
      'ingresos', app.panel_variacion((v_act ->> 'ingresos')::numeric, (v_ant ->> 'ingresos')::numeric),
      'egresos', app.panel_variacion((v_act ->> 'egresos')::numeric, (v_ant ->> 'egresos')::numeric),
      'utilidad', app.panel_variacion((v_act ->> 'utilidad')::numeric, (v_ant ->> 'utilidad')::numeric),
      'estudios', app.panel_variacion((v_act ->> 'estudios')::numeric, (v_ant ->> 'estudios')::numeric),
      'ordenes', app.panel_variacion((v_act ->> 'ordenes')::numeric, (v_ant ->> 'ordenes')::numeric),
      'ticket_promedio', app.panel_variacion((v_act ->> 'ticket_promedio')::numeric, (v_ant ->> 'ticket_promedio')::numeric)
    ),
    'estado_resultados', v_er,
    'ingresos_por_area', v_areas,
    'tendencia', jsonb_build_object('granularidad', case when v_por_mes then 'mes' else 'dia' end,
                                    'puntos', coalesce(v_tendencia, '[]'::jsonb)),
    'top_servicios', jsonb_build_object('por_monto', v_top_monto, 'por_cantidad', v_top_cant),
    'formas_pago', v_formas,
    'egresos_por_categoria', v_egresos,
    'control', v_control,
    'pacientes', v_pacientes,
    'operacion', jsonb_build_object('estudios_por_area', v_operacion, 'inventario', v_inventario)
  );
end;
$$;
comment on function public.panel_negocio(date, date) is 'Panel del negocio (TITA-235), solo lectura, para las jornadas de Ecuador [p_desde, p_hasta] (máx. 2 años): cifras clave con comparación al periodo anterior equivalente, ingresos por área (pagos y devoluciones prorrateados por precio de estudio; OTROS = extraordinarios), tendencia (día, o mes si > 92 días), top 10 servicios, formas de pago, egresos por categoría, control (descuentos, anulaciones, devoluciones, pagos anulados, arqueos, cajas abiertas), pacientes nuevos/recurrentes y operación (estudios por área, alertas de inventario). Ingresos, egresos y utilidad = public.estado_resultados; las sumas por área y por forma de pago cuadran con ingresos.total. Admin y dueño. Errores: PERMISO_DENEGADO, DATO_INVALIDO.';

-- -----------------------------------------------------------------------------
-- 5. Permisos
-- -----------------------------------------------------------------------------
revoke execute on function
  app.periodo_anterior(date, date),
  app.panel_cifras(date, date),
  app.panel_variacion(numeric, numeric),
  app.panel_movimientos(date, date)
from public, anon, authenticated;

revoke execute on function public.panel_negocio(date, date) from public, anon;
grant execute on function public.panel_negocio(date, date) to authenticated;
