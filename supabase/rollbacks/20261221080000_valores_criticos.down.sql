-- Reversión manual de 20261221080000_valores_criticos.sql (solo desarrollo).
-- Restaura validar_estudio (versión de informes de imagen) y firmar_correccion de un solo argumento, y
-- guardar_resultados / resultados_estudio sin critico; borra los límites
-- críticos, las notificaciones y las columnas critico* de resultado_lab.
begin;
drop function public.resumen_valores_criticos_hoy();
drop function public.valores_criticos_hoy();
drop function app.criticos_hoy();

drop function public.validar_estudio(bigint, text, text, timestamptz);
drop function public.firmar_correccion(bigint, text, text, timestamptz);
create function public.validar_estudio(p_estudio_id bigint)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_estudio  public.estudio;
  v_nombre   text;
  v_registro text;
begin
  perform app.exigir_rol('tecnico');
  perform app.exigir_area_estudio(p_estudio_id);

  v_estudio := app.bloquear_estudio(p_estudio_id);
  if v_estudio.estado <> 'POR_VALIDAR' then
    raise exception using errcode = 'P0001', hint = 'TRANSICION_INVALIDA',
      message = 'Solo se puede validar un estudio que está por validar. Actualice la lista e intente de nuevo.';
  end if;

  select p.nombre, nullif(btrim(p.registro_profesional), '') into v_nombre, v_registro
  from public.perfil_usuario p where p.id = auth.uid();
  if v_registro is null then
    raise exception using errcode = 'P0001', hint = 'REGISTRO_PROFESIONAL_REQUERIDO',
      message = 'Su usuario no tiene registro profesional. Pida al administrador que lo agregue para poder validar.';
  end if;

  -- Un borrador de informe sin conclusión no se firma (aunque el estudio tenga archivos).
  if exists (
    select 1 from public.informe_imagen i
    where i.estudio_id = v_estudio.id and i.estado = 'BORRADOR' and i.version = 1 and btrim(i.conclusion) = ''
  ) then
    raise exception using errcode = 'P0001', hint = 'INFORME_INCOMPLETO',
      message = 'Falta la conclusión del informe. Escríbala antes de firmar.';
  end if;

  update public.estudio e
  set estado = 'COMPLETADO', validado_at = now(), validado_por = auth.uid(),
      validado_nombre = v_nombre, validado_registro = v_registro
  where e.id = v_estudio.id
  returning e.* into v_estudio;

  -- El informe redactado se firma con la misma firma del estudio.
  update public.informe_imagen i
  set estado = 'FIRMADO', firmado_at = v_estudio.validado_at, firmado_por = v_estudio.validado_por,
      firmado_nombre = v_estudio.validado_nombre, firmado_registro = v_estudio.validado_registro
  where i.estudio_id = v_estudio.id and i.estado = 'BORRADOR' and i.version = 1;

  return jsonb_build_object(
    'estudio_id', v_estudio.id,
    'estado', v_estudio.estado,
    'validado_at', v_estudio.validado_at,
    'validado_nombre', v_estudio.validado_nombre,
    'validado_registro', v_estudio.validado_registro
  );
end;
$$;
comment on function public.validar_estudio(bigint) is 'Firma un estudio POR_VALIDAR y lo pasa a COMPLETADO (P-17); si tiene informe redactado (ECO, RX, DEN) lo firma con la misma firma. Solo un técnico del área con registro profesional.';
revoke execute on function public.validar_estudio(bigint) from public, anon;
grant execute on function public.validar_estudio(bigint) to authenticated;

create function public.firmar_correccion(p_estudio_id bigint)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_firmante   record;
  v_estudio    public.estudio;
  v_correccion public.correccion_informe;
  v_vigente    bigint;
  v_paciente   record;
begin
  select * into v_firmante from app.exigir_firmante(p_estudio_id);
  v_estudio := app.bloquear_estudio(p_estudio_id);
  v_correccion := app.exigir_correccion_borrador(v_estudio.id);
  v_vigente := app.correccion_vigente(v_estudio.id);

  -- Solo cuentan los obligatorios que el informe vigente ya tenía: un parámetro
  -- agregado después al catálogo no bloquea la corrección.
  if not exists (select 1 from public.resultado_lab r where r.correccion_id = v_correccion.id and r.valor is not null)
     or exists (
       select 1
       from public.resultado_lab r
       join public.parametro_lab p on p.id = r.parametro_id and p.activo and p.obligatorio
       where r.correccion_id = v_correccion.id and r.valor is null
         and exists (
           select 1 from public.resultado_lab b
           where b.estudio_id = r.estudio_id and b.parametro_id = r.parametro_id and b.valor is not null
             and b.correccion_id is not distinct from v_vigente
         )
     ) then
    raise exception using errcode = 'P0001', hint = 'RESULTADOS_INCOMPLETOS',
      message = 'Faltan resultados. Ingrese todos los parámetros obligatorios antes de firmar la corrección.';
  end if;

  -- Si cambió el sexo o la fecha de nacimiento, los rangos copiados ya no valen.
  select * into v_paciente from app.paciente_de_estudio(v_estudio.id);
  if exists (
    select 1 from public.resultado_lab r
    where r.correccion_id = v_correccion.id and r.valor is not null
      and (r.paciente_sexo, r.paciente_edad_meses) is distinct from (v_paciente.sexo, v_paciente.edad_meses)
  ) then
    raise exception using errcode = 'P0001', hint = 'RESULTADOS_DESACTUALIZADOS',
      message = 'Cambió el sexo o la edad del paciente. Guarde de nuevo todos los resultados y revise los rangos antes de firmar.';
  end if;

  update public.correccion_informe c
  set firmado_at = now(), firmado_por = auth.uid(),
      firmado_nombre = v_firmante.nombre, firmado_registro = v_firmante.registro
  where c.id = v_correccion.id
  returning c.* into v_correccion;

  return jsonb_build_object(
    'estudio_id', v_estudio.id,
    'version', v_correccion.version,
    'validado_at', v_correccion.firmado_at,
    'validado_nombre', v_correccion.firmado_nombre,
    'validado_registro', v_correccion.firmado_registro
  );
end;
$$;
comment on function public.firmar_correccion(bigint) is 'Firma la corrección en borrador, que pasa a ser la versión vigente. El estado del estudio no cambia. Solo un técnico del área con registro profesional.';
revoke execute on function public.firmar_correccion(bigint) from public, anon;
grant execute on function public.firmar_correccion(bigint) to authenticated;

create or replace function public.guardar_resultados(p_estudio_id bigint, p_resultados jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_estudio       public.estudio;
  v_correccion_id bigint;
  v_item          jsonb;
  v_param_id      bigint;
  v_vistos        bigint[] := '{}';
  v_valor         text;
  v_origen        text;
  v_equipo        text;
begin
  perform app.exigir_rol('admin', 'tecnico');
  perform app.exigir_area_estudio(p_estudio_id);

  if p_resultados is null or jsonb_typeof(p_resultados) <> 'array' then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'La lista de resultados no es válida.';
  end if;
  if jsonb_array_length(p_resultados) not between 1 and 200 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Ingrese entre 1 y 200 resultados.';
  end if;

  v_estudio := app.bloquear_estudio(p_estudio_id);
  if v_estudio.estado <> 'EN_PROCESO' then
    v_correccion_id := (app.correccion_borrador(v_estudio.id)).id;
    if v_correccion_id is null or v_estudio.estado not in ('COMPLETADO', 'ENTREGADO') then
      raise exception using errcode = 'P0001', hint = 'RESULTADOS_NO_EDITABLES',
        message = 'Solo se pueden ingresar o corregir resultados de un estudio en proceso.';
    end if;
    -- Corregir un informe firmado: la misma regla que para firmar.
    perform app.exigir_firmante(v_estudio.id);
  end if;

  for v_item in select x from jsonb_array_elements(p_resultados) x
  loop
    v_param_id := null;
    select p.id into v_param_id
    from public.parametro_lab p
    where p.servicio_id = v_estudio.servicio_id and p.codigo = upper(btrim(v_item ->> 'codigo'))
      -- En una corrección también se edita un parámetro ya desactivado que está en el informe.
      and (p.activo or exists (select 1 from public.resultado_lab r
                               where r.correccion_id = v_correccion_id and r.parametro_id = p.id));
    if v_param_id is null then
      raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
        message = 'Uno de los parámetros no corresponde a este estudio.';
    end if;
    if v_param_id = any (v_vistos) then
      raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
        message = 'Hay parámetros repetidos en la lista de resultados.';
    end if;
    v_vistos := v_vistos || v_param_id;

    v_valor := nullif(btrim(v_item ->> 'valor'), '');
    v_origen := upper(btrim(coalesce(v_item ->> 'origen', 'MANUAL')));
    v_equipo := nullif(btrim(v_item ->> 'equipo'), '');
    if v_origen not in ('MANUAL', 'EQUIPO') or (v_origen = 'EQUIPO') <> (v_equipo is not null)
       or length(v_equipo) > 80 then
      raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
        message = 'Indique el equipo (hasta 80 caracteres) solo cuando el resultado viene de un equipo.';
    end if;

    -- Un valor vacío no crea fila, pero sí borra uno ingresado antes.
    continue when v_valor is null and not exists (
      select 1 from public.resultado_lab r
      where r.estudio_id = v_estudio.id and r.parametro_id = v_param_id
        and r.correccion_id is not distinct from v_correccion_id
    );

    insert into public.resultado_lab as r (estudio_id, parametro_id, correccion_id, valor, origen, equipo, ingresado_por)
    values (v_estudio.id, v_param_id, v_correccion_id, v_valor, v_origen, v_equipo, auth.uid())
    on conflict (estudio_id, parametro_id, correccion_id) do update
      set valor = excluded.valor, origen = excluded.origen, equipo = excluded.equipo,
          ingresado_por = excluded.ingresado_por, ingresado_at = now()
      -- En una corrección, guardar el mismo valor lo recalcula con el rango actual.
      where v_correccion_id is not null
         or (r.valor, r.origen, r.equipo) is distinct from (excluded.valor, excluded.origen, excluded.equipo);
  end loop;

  perform app.registrar_acceso((app.paciente_de_estudio(v_estudio.id)).paciente_id, 'resultado:' || v_estudio.id);

  -- Solo los parámetros enviados: guardar no sirve para leer el resto.
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'codigo', p.codigo, 'valor', r.valor, 'fuera_rango', r.fuera_rango, 'bandera', r.bandera
    ) order by p.posicion, p.id), '[]'::jsonb)
    from public.resultado_lab r join public.parametro_lab p on p.id = r.parametro_id
    where r.estudio_id = v_estudio.id and r.correccion_id is not distinct from v_correccion_id
      and r.parametro_id = any (v_vistos)
  );
end;
$$;
comment on function public.guardar_resultados(bigint, jsonb) is 'Guarda (crea o corrige) resultados de un estudio EN_PROCESO, o de su corrección en borrador, todo o nada. p_resultados: [{codigo, valor, origen?, equipo?}]; valor vacío borra el anterior. Devuelve [{codigo, valor, fuera_rango, bandera}] solo de los enviados y registra el acceso (resultado:<estudio_id>). Roles: admin y técnico del área; en una corrección, solo técnico del área con registro profesional.';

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

drop function app.notificacion_json(bigint, bigint);
drop function app.registrar_notificacion_critico(bigint, bigint, text, text, timestamptz);
-- Las tablas tienen triggers que bloquean DELETE/TRUNCATE, pero no DROP.
drop table public.notificacion_critico;

drop trigger resultado_lab_marcar_critico on public.resultado_lab;
drop function app.tg_resultado_lab_marcar_critico();
drop index public.resultado_lab_critico_idx;
alter table public.resultado_lab
  drop constraint resultado_lab_critico_con_valor,
  drop column critico,
  drop column critico_alto,
  drop column critico_bajo;

drop function app.limite_critico_aplicable(bigint, text, int);
drop table public.limite_critico;
drop function app.tg_limite_critico_validar();
commit;
