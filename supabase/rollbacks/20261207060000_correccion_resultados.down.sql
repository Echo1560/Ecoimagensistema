-- Reversión manual de 20261207060000_correccion_resultados.sql (solo desarrollo).
-- Borra las correcciones de informes y sus resultados; queda la versión 1. Los
-- valores con < o > de la versión 1 se conservan como texto.
begin;
drop function if exists public.descartar_correccion(bigint);
drop function if exists public.firmar_correccion(bigint);
drop function if exists public.iniciar_correccion(bigint, text);
drop function if exists public.resultados_estudio(bigint, int);

-- Los triggers de bloqueo de DELETE impiden borrar: se apagan solo para esto.
alter table public.resultado_lab disable trigger user;
delete from public.resultado_lab where correccion_id is not null;
alter table public.resultado_lab enable trigger user;
alter table public.resultado_lab
  drop constraint resultado_lab_version_parametro_unico,
  drop constraint resultado_lab_correccion_fkey,
  drop constraint resultado_lab_operador_con_numero,
  drop column correccion_id,
  drop column paciente_edad_meses,
  drop column paciente_sexo,
  drop column operador,
  add constraint resultado_lab_estudio_parametro_unico unique (estudio_id, parametro_id);
comment on column public.resultado_lab.valor_numerico is null;
comment on table public.resultado_lab is 'Valor de un parámetro en un estudio. Solo se escribe con guardar_resultados() y el estudio EN_PROCESO; se lee con resultados_estudio(), que registra el acceso.';
comment on column public.resultado_lab.valor is 'Valor normalizado (decimal con punto). NULL = se borró el valor ingresado.';
comment on column public.resultado_lab.fuera_rango is 'Lo calcula app.tg_resultado_lab_calcular(). NULL = sin valor o sin rango aplicable.';

create or replace function app.tg_estudio_transicion()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.estado = old.estado then
    return new;
  end if;

  if old.estado = 'ANULADO' then
    raise exception using errcode = 'P0001', hint = 'ESTUDIO_ANULADO',
      message = 'El estudio está anulado y no se puede modificar.';
  end if;

  if new.estado <> 'ANULADO' and (old.estado, new.estado) not in (
    ('PENDIENTE', 'EN_PROCESO'),
    ('EN_PROCESO', 'POR_VALIDAR'),
    ('POR_VALIDAR', 'EN_PROCESO'),
    ('POR_VALIDAR', 'COMPLETADO'),
    ('COMPLETADO', 'ENTREGADO')
  ) then
    raise exception using errcode = 'P0001', hint = 'TRANSICION_INVALIDA',
      message = 'El estudio no puede pasar a ese estado desde su estado actual. Actualice la lista e intente de nuevo.';
  end if;

  if new.estado = 'EN_PROCESO' and old.estado = 'PENDIENTE' then
    new.iniciado_at := now();
    new.iniciado_por := app.actor_actual();
  elsif new.estado = 'ENTREGADO' then
    new.entregado_at := now();
    new.entregado_por := app.actor_actual();
  end if;
  return new;
end;
$$;
comment on function app.tg_estudio_transicion() is 'Trigger BEFORE UPDATE de estudio: solo permite las transiciones de P-16 (cualquier rol, también service_role) y registra inicio y entrega.';

create or replace function app.tg_resultado_lab_calcular()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_estudio  public.estudio;
  v_param    public.parametro_lab;
  v_rango    public.rango_referencia;
  v_paciente record;
  v_opcion   text;
begin
  select e.* into v_estudio from public.estudio e where e.id = new.estudio_id;
  if v_estudio.estado is distinct from 'EN_PROCESO' then
    raise exception using errcode = 'P0001', hint = 'RESULTADOS_NO_EDITABLES',
      message = 'Solo se pueden ingresar o corregir resultados de un estudio en proceso.';
  end if;
  if tg_op = 'UPDATE' and (new.estudio_id, new.parametro_id) is distinct from (old.estudio_id, old.parametro_id) then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Un resultado no se puede mover a otro estudio o parámetro.';
  end if;

  select p.* into v_param from public.parametro_lab p where p.id = new.parametro_id;
  if v_param.servicio_id is distinct from v_estudio.servicio_id then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Uno de los parámetros no corresponde a este estudio.';
  end if;

  new.valor := nullif(btrim(new.valor), '');
  new.valor_numerico := null;
  new.nombre := v_param.nombre;
  new.unidad := v_param.unidad;
  new.rango_minimo := null;
  new.rango_maximo := null;
  new.rango_texto := null;
  new.fuera_rango := null;
  new.bandera := null;
  if new.valor is null then
    return new;
  end if;

  if v_param.tipo = 'NUMERICO' then
    new.valor := replace(new.valor, ',', '.');
    if new.valor !~ '^-?[0-9]{1,10}(\.[0-9]+)?$'
       or length(split_part(new.valor, '.', 2)) > v_param.decimales then
      raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
        message = format('%s: ingrese un número %s, sin separador de miles.', v_param.nombre,
          case v_param.decimales
            when 0 then 'entero'
            when 1 then 'con hasta 1 decimal'
            else format('con hasta %s decimales', v_param.decimales)
          end);
    end if;
    new.valor_numerico := new.valor::numeric;
  elsif v_param.tipo = 'OPCION' then
    select o into v_opcion from unnest(v_param.opciones) o where lower(o) = lower(new.valor) limit 1;
    if v_opcion is null then
      raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
        message = format('%s: elija una de las opciones de la lista.', v_param.nombre);
    end if;
    new.valor := v_opcion;
  elsif length(new.valor) > 500 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = format('%s: el texto puede tener hasta 500 caracteres.', v_param.nombre);
  end if;

  select * into v_paciente from app.paciente_de_estudio(new.estudio_id);
  select * into v_rango from app.rango_aplicable(new.parametro_id, v_paciente.sexo, v_paciente.edad_meses);
  if v_rango.id is null then
    return new;
  end if;

  new.rango_minimo := v_rango.minimo;
  new.rango_maximo := v_rango.maximo;
  new.rango_texto := coalesce(v_rango.texto, array_to_string(v_rango.valores_normales, ' / '));
  new.bandera := case
    when new.valor_numerico < v_rango.minimo then 'BAJO'
    when new.valor_numerico > v_rango.maximo then 'ALTO'
    when v_param.tipo <> 'NUMERICO'
         and not exists (select 1 from unnest(v_rango.valores_normales) n where lower(btrim(n)) = lower(new.valor))
      then 'ANORMAL'
  end;
  new.fuera_rango := new.bandera is not null;
  return new;
end;
$$;
comment on function app.tg_resultado_lab_calcular() is 'Trigger BEFORE INSERT/UPDATE de resultado_lab: exige el estudio EN_PROCESO, valida y normaliza el valor, congela nombre, unidad y rango, y calcula fuera_rango y bandera.';

create or replace function public.guardar_resultados(p_estudio_id bigint, p_resultados jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_estudio  public.estudio;
  v_item     jsonb;
  v_param_id bigint;
  v_vistos   bigint[] := '{}';
  v_valor    text;
  v_origen   text;
  v_equipo   text;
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
    raise exception using errcode = 'P0001', hint = 'RESULTADOS_NO_EDITABLES',
      message = 'Solo se pueden ingresar o corregir resultados de un estudio en proceso.';
  end if;

  for v_item in select x from jsonb_array_elements(p_resultados) x
  loop
    v_param_id := null;
    select p.id into v_param_id
    from public.parametro_lab p
    where p.servicio_id = v_estudio.servicio_id and p.activo and p.codigo = upper(btrim(v_item ->> 'codigo'));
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
      select 1 from public.resultado_lab r where r.estudio_id = v_estudio.id and r.parametro_id = v_param_id
    );

    insert into public.resultado_lab as r (estudio_id, parametro_id, valor, origen, equipo, ingresado_por)
    values (v_estudio.id, v_param_id, v_valor, v_origen, v_equipo, auth.uid())
    on conflict (estudio_id, parametro_id) do update
      set valor = excluded.valor, origen = excluded.origen, equipo = excluded.equipo,
          ingresado_por = excluded.ingresado_por, ingresado_at = now()
      where (r.valor, r.origen, r.equipo) is distinct from (excluded.valor, excluded.origen, excluded.equipo);
  end loop;

  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'codigo', p.codigo, 'valor', r.valor, 'fuera_rango', r.fuera_rango, 'bandera', r.bandera
    ) order by p.posicion, p.id), '[]'::jsonb)
    from public.resultado_lab r join public.parametro_lab p on p.id = r.parametro_id
    where r.estudio_id = v_estudio.id
  );
end;
$$;
comment on function public.guardar_resultados(bigint, jsonb) is 'Guarda (crea o corrige) resultados de un estudio EN_PROCESO, todo o nada. p_resultados: [{codigo, valor, origen?, equipo?}]; valor vacío borra el anterior. Devuelve [{codigo, valor, fuera_rango, bandera}] del estudio. Roles: admin y técnico del área.';

create function public.resultados_estudio(p_estudio_id bigint)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_estudio  public.estudio;
  v_paciente record;
begin
  perform app.exigir_rol('admin', 'recepcion', 'tecnico');
  perform app.exigir_area_estudio(p_estudio_id);

  select e.* into v_estudio from public.estudio e where e.id = p_estudio_id;
  if app.rol_actual() = 'recepcion' and v_estudio.estado not in ('COMPLETADO', 'ENTREGADO') then
    raise exception using errcode = 'P0001', hint = 'RESULTADOS_NO_DISPONIBLES',
      message = 'Los resultados de este estudio no están disponibles para Recepción.';
  end if;

  select * into v_paciente from app.paciente_de_estudio(p_estudio_id);
  perform app.registrar_acceso(v_paciente.paciente_id, 'resultado:' || p_estudio_id);

  return jsonb_build_object(
    'estudio_id', v_estudio.id,
    'estado', v_estudio.estado,
    'validado_at', v_estudio.validado_at,
    'validado_nombre', v_estudio.validado_nombre,
    'validado_registro', v_estudio.validado_registro,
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
      left join lateral app.rango_aplicable(p.id, v_paciente.sexo, v_paciente.edad_meses) g on true
      where p.servicio_id = v_estudio.servicio_id
        -- Ya firmado (o anulado): solo lo que tiene valor. Antes: también lo que falta.
        and (r.valor is not null or (p.activo and v_estudio.estado in ('PENDIENTE', 'EN_PROCESO', 'POR_VALIDAR')))
    )
  );
end;
$$;
comment on function public.resultados_estudio(bigint) is 'Parámetros del estudio con su rango y su valor, más la firma. Registra el acceso (resultado:<estudio_id>). Roles: admin; técnico del área; recepción solo si está COMPLETADO o ENTREGADO.';
revoke execute on function public.resultados_estudio(bigint) from public, anon, authenticated;
grant execute on function public.resultados_estudio(bigint) to authenticated;

drop function if exists app.exigir_correccion_borrador(bigint);
drop function if exists app.exigir_firmante(bigint);
drop function if exists app.correccion_borrador(bigint);
drop function if exists app.correccion_vigente(bigint);
drop table if exists public.correccion_informe;
drop function if exists app.tg_correccion_informe_validar();
commit;
