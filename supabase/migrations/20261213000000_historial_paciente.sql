-- =============================================================================
-- M3-06 — Historial clínico unificado (RF-05, RF-39):
--   * RPC public.historial_paciente(paciente, área, desde, hasta): línea de
--     tiempo de órdenes con sus estudios (estado, hitos y archivos), filtrable
--     por área y fecha de la orden. Cada llamada registra el acceso en
--     acceso_expediente (recurso 'historial').
-- Roles: admin y recepción ven todo; el técnico, solo los estudios de su área.
-- Reversión: supabase/rollbacks/20261213000000_historial_paciente.down.sql
-- =============================================================================

create function public.historial_paciente(
  p_paciente_id bigint,
  p_area        text default null,
  p_desde       date default null,
  p_hasta       date default null
)
returns jsonb
language plpgsql
volatile -- registra el acceso y lanza excepciones (convenciones §5)
security definer
set search_path = ''
as $$
declare
  v_rol  text;
  v_area text;
begin
  perform app.exigir_rol('admin', 'recepcion', 'tecnico');
  v_rol := app.rol_actual();
  v_area := app.area_actual();

  if p_paciente_id is null or not exists (select 1 from public.paciente p where p.id = p_paciente_id) then
    raise exception using errcode = 'P0002', hint = 'NO_ENCONTRADO',
      message = 'No se encontró el paciente.';
  end if;
  if p_area is not null and not exists (select 1 from public.area a where a.codigo = p_area) then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El área indicada no existe.';
  end if;
  if p_desde is not null and p_hasta is not null and p_desde > p_hasta then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'La fecha inicial no puede ser posterior a la final.';
  end if;

  perform app.registrar_acceso(p_paciente_id, 'historial');

  return coalesce((
    select jsonb_agg(x.fila order by x.created_at desc, x.id desc)
    from (
      select o.id, o.created_at, jsonb_build_object(
        'orden_id', o.id,
        'codigo', o.codigo,
        'fecha', o.fecha,
        'created_at', o.created_at,
        'estado_pago', o.estado_pago,
        'anulada_at', o.anulado_at,
        'estudios', (
          select jsonb_agg(jsonb_build_object(
            'id', e.id,
            'servicio', s.nombre,
            'area', e.area,
            'estado', e.estado,
            'fecha_compromiso', e.fecha_compromiso,
            'iniciado_at', e.iniciado_at,
            'validado_at', e.validado_at,
            'validado_nombre', e.validado_nombre,
            'entregado_at', e.entregado_at,
            'tiene_resultados', (e.area = 'LAB' and e.estado in ('COMPLETADO', 'ENTREGADO')
                                 and v_rol in ('admin', 'tecnico')),
            'archivos', case when app.puede_ver_archivo_estudio(e.id) then coalesce((
              select jsonb_agg(jsonb_build_object(
                       'id', a.id, 'nombre_original', a.nombre_original,
                       'tipo_mime', a.tipo_mime, 'created_at', a.created_at)
                     order by a.created_at, a.id)
              from public.archivo_estudio a where a.estudio_id = e.id), '[]'::jsonb)
              else '[]'::jsonb end
          ) order by e.id)
          from public.estudio e
          join public.servicio s on s.id = e.servicio_id
          where e.orden_id = o.id
            and (v_rol <> 'tecnico' or e.area = v_area)
            and (p_area is null or e.area = p_area)
        )
      ) as fila
      from public.orden o
      where o.paciente_id = p_paciente_id
        and (p_desde is null or o.fecha >= p_desde)
        and (p_hasta is null or o.fecha <= p_hasta)
        and exists (
          select 1 from public.estudio e
          where e.orden_id = o.id
            and (v_rol <> 'tecnico' or e.area = v_area)
            and (p_area is null or e.area = p_area))
    ) x
  ), '[]'::jsonb);
end;
$$;
comment on function public.historial_paciente(bigint, text, date, date) is 'Historial clínico del paciente: órdenes (más recientes primero, incluidas las anuladas) con sus estudios {id, servicio, area, estado, fecha_compromiso, iniciado_at, validado_at, validado_nombre, entregado_at, tiene_resultados, archivos[]}. Filtros opcionales por área y por fecha de la orden. Registra el acceso (recurso historial). Roles: admin, recepción; el técnico solo ve los estudios de su área.';

revoke execute on function public.historial_paciente(bigint, text, date, date) from public, anon;
grant execute on function public.historial_paciente(bigint, text, date, date) to authenticated;
