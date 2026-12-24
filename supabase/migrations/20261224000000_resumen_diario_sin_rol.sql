-- TITA-284: el resumen diario no se generaba cuando Recepción cerraba la última
-- caja, ni desde el respaldo de pg_cron (sin usuario):
-- app.resumen_diario_datos -> app.panel_cifras -> public.estado_resultados, que
-- exige admin/dueño. El trigger de caja solo dejaba un warning.
--
-- El cálculo pasa a app.estado_resultados_calculo (interno, no ejecutable desde
-- la API, sin comprobación de rol). public.estado_resultados conserva su firma,
-- su contrato y sus permisos; app.panel_cifras usa el cálculo interno porque sus
-- llamadores (public.panel_negocio y el resumen diario) validan el acceso.
-- Sin cambios de tablas, RLS ni grants públicos.
--
-- Reversión: supabase/rollbacks/20261224000000_resumen_diario_sin_rol.down.sql

create function app.estado_resultados_calculo(p_desde date, p_hasta date)
returns jsonb
language plpgsql
volatile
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
comment on function app.estado_resultados_calculo(date, date) is 'Cifras del estado de resultados de [p_desde, p_hasta] (mismo contrato que public.estado_resultados). Interna: no valida rol ni rango; quien la llame debe haberlo hecho (TITA-284).';
revoke execute on function app.estado_resultados_calculo(date, date) from public, anon, authenticated;

create or replace function public.estado_resultados(p_desde date, p_hasta date)
returns jsonb
language plpgsql
volatile -- valida y lanza (convenciones §5)
security definer
set search_path = ''
as $$
begin
  perform app.exigir_rol('admin');
  perform app.exigir_rango_fechas(p_desde, p_hasta);
  return app.estado_resultados_calculo(p_desde, p_hasta);
end;
$$;

create or replace function app.panel_cifras(p_desde date, p_hasta date)
returns jsonb
language plpgsql
volatile -- llama a estado_resultados_calculo (volatile)
set search_path = ''
as $$
declare
  v_er       jsonb := app.estado_resultados_calculo(p_desde, p_hasta);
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
comment on function app.panel_cifras(date, date) is 'Cifras clave del panel del negocio para [p_desde, p_hasta] (TITA-235). Interna: no valida rol; la llaman public.panel_negocio y el resumen diario (TITA-250).';
