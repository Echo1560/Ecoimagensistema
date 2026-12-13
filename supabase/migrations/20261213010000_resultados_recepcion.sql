-- =============================================================================
-- M3-08 — Regla de resultados para Recepción en la BD (TITA-205):
--   * historial_paciente: tiene_resultados = estudio LAB COMPLETADO/ENTREGADO con
--     informe firmado, para admin, recepción y técnico (antes excluía a Recepción
--     y el frontend lo compensaba).
--   * resultados_estudio: Recepción solo recibe la versión firmada vigente en
--     'versiones' (ya se le rechazaban las versiones anteriores con p_version).
-- Reversión: supabase/rollbacks/20261213010000_resultados_recepcion.down.sql
-- =============================================================================

create or replace function public.historial_paciente(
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
                                 and e.validado_at is not null),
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
comment on function public.historial_paciente(bigint, text, date, date) is 'Historial clínico del paciente: órdenes (más recientes primero, incluidas las anuladas) con sus estudios {id, servicio, area, estado, fecha_compromiso, iniciado_at, validado_at, validado_nombre, entregado_at, tiene_resultados, archivos[]}. Filtros opcionales por área y por fecha de la orden. Registra el acceso (recurso historial). Roles: admin, recepción; el técnico solo ve los estudios de su área. tiene_resultados: informe de laboratorio firmado de un estudio COMPLETADO o ENTREGADO, para cualquier rol que ve el estudio.';


create or replace function public.resultados_estudio(p_estudio_id bigint, p_version int default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_estudio    public.estudio;
  v_paciente   record;
  v_vigente    int;
  v_version    int;
  v_correccion public.correccion_informe;
  v_borrador   int;
  v_editable   boolean;
begin
  perform app.exigir_rol('admin', 'recepcion', 'tecnico');
  perform app.exigir_area_estudio(p_estudio_id);

  select e.* into v_estudio from public.estudio e where e.id = p_estudio_id;
  v_vigente := coalesce(
    (select c.version from public.correccion_informe c where c.id = app.correccion_vigente(p_estudio_id)), 1);
  v_version := coalesce(p_version, v_vigente);

  -- Recepción solo ve el informe vigente: ni borradores ni versiones reemplazadas.
  if app.rol_actual() = 'recepcion'
     and (v_estudio.estado not in ('COMPLETADO', 'ENTREGADO') or v_version <> v_vigente) then
    raise exception using errcode = 'P0001', hint = 'RESULTADOS_NO_DISPONIBLES',
      message = 'Los resultados de este estudio no están disponibles para Recepción.';
  end if;

  if v_version <> 1 then
    select c.* into v_correccion from public.correccion_informe c
    where c.estudio_id = p_estudio_id and c.version = v_version;
    if not found then
      raise exception using errcode = 'P0002', hint = 'NO_ENCONTRADO',
        message = 'No se encontró esa versión del informe.';
    end if;
  end if;

  if v_estudio.estado in ('COMPLETADO', 'ENTREGADO') then
    v_borrador := (app.correccion_borrador(p_estudio_id)).version;
  end if;
  v_editable := v_estudio.estado in ('PENDIENTE', 'EN_PROCESO', 'POR_VALIDAR')
                or v_version is not distinct from v_borrador;

  select * into v_paciente from app.paciente_de_estudio(p_estudio_id);
  perform app.registrar_acceso(v_paciente.paciente_id,
    'resultado:' || p_estudio_id || case when p_version is null then '' else ':v' || p_version end);

  return jsonb_build_object(
    'estudio_id', v_estudio.id,
    'estado', v_estudio.estado,
    'version', v_version,
    'version_vigente', v_vigente,
    'version_borrador', v_borrador,
    'motivo_correccion', v_correccion.motivo,
    'validado_at', case when v_version = 1 then v_estudio.validado_at else v_correccion.firmado_at end,
    'validado_nombre', case when v_version = 1 then v_estudio.validado_nombre else v_correccion.firmado_nombre end,
    'validado_registro', case when v_version = 1 then v_estudio.validado_registro else v_correccion.firmado_registro end,
    -- Versiones firmadas, de la primera a la última.
    'versiones', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'version', v.version, 'motivo', v.motivo, 'validado_at', v.validado_at,
        'validado_nombre', v.nombre, 'validado_registro', v.registro
      ) order by v.version), '[]'::jsonb)
      from (
        select 1 as version, null::text as motivo, v_estudio.validado_at as validado_at,
               v_estudio.validado_nombre as nombre, v_estudio.validado_registro as registro
        union all
        select c.version, c.motivo, c.firmado_at, c.firmado_nombre, c.firmado_registro
        from public.correccion_informe c where c.estudio_id = p_estudio_id
      ) v
      where v.validado_at is not null
        -- Recepción solo ve la versión firmada vigente.
        and (app.rol_actual() <> 'recepcion' or v.version = v_vigente)
    ),
    'parametros', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'codigo', p.codigo,
        'nombre', case when r.valor is null then p.nombre else r.nombre end,
        'tipo', p.tipo,
        'decimales', p.decimales,
        'opciones', p.opciones,
        'obligatorio', p.obligatorio,
        'unidad', case when r.valor is null then p.unidad else r.unidad end,
        'rango_minimo', case when r.valor is null then g.minimo else r.rango_minimo end,
        'rango_maximo', case when r.valor is null then g.maximo else r.rango_maximo end,
        'rango_texto', case when r.valor is null
                         then coalesce(g.texto, array_to_string(g.valores_normales, ' / '))
                         else r.rango_texto end,
        'valor', r.valor,
        'fuera_rango', r.fuera_rango,
        'bandera', r.bandera,
        'origen', r.origen,
        'equipo', r.equipo
      ) order by p.posicion, p.id), '[]'::jsonb)
      from public.parametro_lab p
      left join public.resultado_lab r on r.parametro_id = p.id and r.estudio_id = v_estudio.id
        and r.correccion_id is not distinct from v_correccion.id
      left join lateral app.rango_aplicable(p.id, v_paciente.sexo, v_paciente.edad_meses) g on true
      where p.servicio_id = v_estudio.servicio_id
        -- Ya firmado (o anulado): solo lo que tiene valor. En edición: también lo que falta.
        and (r.valor is not null or (p.activo and v_editable))
    )
  );
end;
$$;
comment on function public.resultados_estudio(bigint, int) is 'Parámetros del estudio con su rango y su valor, más la firma y la lista de versiones firmadas. Sin p_version: la versión firmada vigente. Registra el acceso (resultado:<estudio_id>, o resultado:<estudio_id>:v<n> si se pide una versión). Roles: admin; técnico del área; recepción solo la vigente de un estudio COMPLETADO o ENTREGADO (y su lista de versiones trae solo la vigente).';
