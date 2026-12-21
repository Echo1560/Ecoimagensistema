-- =============================================================================
-- TITA-244 — Laboratorio: resultados anteriores del paciente y tendencia.
--   * app.valores_validados_lab(paciente): valores de parámetros de los informes
--     de laboratorio FIRMADOS del paciente. Solo estudios COMPLETADO o ENTREGADO
--     (no PENDIENTE/EN_PROCESO/POR_VALIDAR ni ANULADO) y, por estudio, solo la
--     versión vigente (la última corrección firmada, o la versión 1). Interna:
--     sin EXECUTE para public, anon ni authenticated.
--   * public.resultados_previos(estudio, limite): por parámetro del estudio, los
--     últimos valores validados ANTERIORES del mismo paciente (más reciente
--     primero). Mismas reglas de acceso que resultados_estudio: admin/dueño,
--     técnico del área, recepción solo si el estudio ya está firmado. Registra
--     el acceso (previos:<estudio_id>).
--   * public.tendencia_lab_paciente(paciente, limite): por parámetro, los
--     últimos valores validados del paciente (para la mini-gráfica del
--     historial). Admin/dueño, recepción y técnico de LAB. Registra el acceso
--     (tendencia_lab).
-- Solo lectura. Funciona igual en la instalación local (sin Realtime).
-- Reversión: supabase/rollbacks/20261221010000_resultados_previos.down.sql
-- =============================================================================

create function app.valores_validados_lab(p_paciente_id bigint)
returns table (
  estudio_id     bigint,
  parametro_id   bigint,
  codigo         text,
  nombre         text,
  unidad         text,
  validado_at    timestamptz,
  valor          text,
  valor_numerico numeric,
  fuera_rango    boolean,
  bandera        text
)
language sql
stable
set search_path = ''
as $$
  select e.id, r.parametro_id, p.codigo, r.nombre, r.unidad,
         case when c.id is null then e.validado_at else c.firmado_at end,
         r.valor, r.valor_numerico, r.fuera_rango, r.bandera
  from public.orden o
  join public.estudio e on e.orden_id = o.id
  join public.servicio s on s.id = e.servicio_id
  cross join lateral (select app.correccion_vigente(e.id) as id) v
  left join public.correccion_informe c on c.id = v.id
  join public.resultado_lab r on r.estudio_id = e.id and r.correccion_id is not distinct from v.id
  join public.parametro_lab p on p.id = r.parametro_id
  where o.paciente_id = p_paciente_id
    and s.area = 'LAB'
    and e.estado in ('COMPLETADO', 'ENTREGADO')
    and e.validado_at is not null
    and r.valor is not null
$$;
comment on function app.valores_validados_lab(bigint) is 'Valores de los informes de laboratorio firmados del paciente (versión vigente de cada estudio COMPLETADO o ENTREGADO). Nunca incluye anulados ni sin validar.';
revoke all on function app.valores_validados_lab(bigint) from public, anon, authenticated;

create function public.resultados_previos(p_estudio_id bigint, p_limite int default 6)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_estudio  public.estudio;
  v_paciente record;
  v_limite   int := least(greatest(coalesce(p_limite, 6), 1), 12);
  v_hasta    timestamptz;
begin
  perform app.exigir_rol('admin', 'recepcion', 'tecnico');
  perform app.exigir_area_estudio(p_estudio_id);

  select e.* into v_estudio from public.estudio e where e.id = p_estudio_id;
  if app.rol_actual() = 'recepcion' and v_estudio.estado not in ('COMPLETADO', 'ENTREGADO') then
    raise exception using errcode = 'P0001', hint = 'RESULTADOS_NO_DISPONIBLES',
      message = 'Los resultados de este estudio no están disponibles para Recepción.';
  end if;
  if v_estudio.area <> 'LAB' then
    return jsonb_build_object('estudio_id', v_estudio.id, 'parametros', '{}'::jsonb);
  end if;

  select * into v_paciente from app.paciente_de_estudio(p_estudio_id);
  perform app.registrar_acceso(v_paciente.paciente_id, 'previos:' || p_estudio_id);

  -- Solo lo firmado ANTES que este estudio (si ya está firmado, antes de su firma).
  v_hasta := coalesce(v_estudio.validado_at, now());

  return jsonb_build_object(
    'estudio_id', v_estudio.id,
    'parametros', (
      select coalesce(jsonb_object_agg(x.codigo, x.puntos), '{}'::jsonb)
      from (
        select p.codigo, jsonb_agg(jsonb_build_object(
                 'estudio_id', w.estudio_id, 'validado_at', w.validado_at, 'valor', w.valor,
                 'valor_numerico', w.valor_numerico, 'fuera_rango', w.fuera_rango, 'bandera', w.bandera
               ) order by w.validado_at desc, w.estudio_id desc) as puntos
        from public.parametro_lab p
        cross join lateral (
          select t.*
          from app.valores_validados_lab(v_paciente.paciente_id) t
          where t.parametro_id = p.id and t.estudio_id <> v_estudio.id and t.validado_at < v_hasta
          order by t.validado_at desc, t.estudio_id desc
          limit v_limite
        ) w
        where p.servicio_id = v_estudio.servicio_id
        group by p.codigo
      ) x
    )
  );
end;
$$;
comment on function public.resultados_previos(bigint, int) is 'Por código de parámetro del estudio, los últimos valores validados anteriores del mismo paciente (más reciente primero, máx. 12): {estudio_id, validado_at, valor, valor_numerico, fuera_rango, bandera}. Solo informes firmados no anulados. Registra el acceso (previos:<estudio_id>). Roles: admin; técnico del área; recepción solo si el estudio está COMPLETADO o ENTREGADO.';

create function public.tendencia_lab_paciente(p_paciente_id bigint, p_limite int default 8)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_limite int := least(greatest(coalesce(p_limite, 8), 2), 20);
begin
  perform app.exigir_rol('admin', 'recepcion', 'tecnico');
  if app.rol_actual() = 'tecnico' and app.area_actual() is distinct from 'LAB' then
    raise exception using errcode = '42501', hint = 'PERMISO_DENEGADO',
      message = 'No tiene permisos para realizar esta operación.';
  end if;
  if not exists (select 1 from public.paciente p where p.id = p_paciente_id) then
    raise exception using errcode = 'P0002', hint = 'NO_ENCONTRADO',
      message = 'No se encontró el paciente.';
  end if;
  perform app.registrar_acceso(p_paciente_id, 'tendencia_lab');

  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'codigo', g.codigo, 'nombre', g.nombre, 'unidad', g.unidad, 'puntos', g.puntos
           ) order by g.nombre), '[]'::jsonb)
    from (
      select u.codigo, max(u.nombre) as nombre, max(u.unidad) as unidad,
             jsonb_agg(jsonb_build_object(
               'estudio_id', u.estudio_id, 'validado_at', u.validado_at, 'valor', u.valor,
               'valor_numerico', u.valor_numerico, 'fuera_rango', u.fuera_rango, 'bandera', u.bandera
             ) order by u.validado_at desc, u.estudio_id desc) as puntos
      from (
        select t.*, row_number() over (partition by t.parametro_id order by t.validado_at desc, t.estudio_id desc) as rn
        from app.valores_validados_lab(p_paciente_id) t
        where t.valor_numerico is not null
      ) u
      where u.rn <= v_limite
      group by u.parametro_id, u.codigo
      having count(*) >= 2
    ) g
  );
end;
$$;
comment on function public.tendencia_lab_paciente(bigint, int) is 'Por parámetro numérico con al menos 2 valores validados, los últimos del paciente (más reciente primero, máx. 20) para la mini-gráfica del historial. Solo informes firmados no anulados. Registra el acceso (tendencia_lab). Roles: admin, recepción; técnico solo de LAB.';

revoke all on function public.resultados_previos(bigint, int), public.tendencia_lab_paciente(bigint, int)
  from public, anon, authenticated;
grant execute on function public.resultados_previos(bigint, int), public.tendencia_lab_paciente(bigint, int)
  to authenticated;
