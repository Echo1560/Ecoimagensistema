-- =============================================================================
-- TITA-200 — Valores con límite de detección (<0.5, >1000) y corrección de
--            informes de laboratorio ya firmados.
--   * resultado_lab.operador ('<' | '>'), separado de valor_numerico. Si no se
--     puede saber si el valor está dentro del rango, fuera_rango queda NULL.
--   * public.correccion_informe: versiones 2, 3... de un informe firmado, con
--     motivo y firma. La versión 1 (correccion_id NULL) no se toca.
--   * RPC iniciar_correccion, firmar_correccion y descartar_correccion; el
--     borrador se edita con guardar_resultados.
--   * resultados_estudio(estudio, version): por defecto, la versión vigente.
--   * Seguridad (PR #43): guardar_resultados devuelve solo lo enviado y registra
--     el acceso; validado_* solo cambia al firmar, también con service_role.
-- Ver docs/convenciones-bd.md §17 y docs/contratos.md §6.
-- Reversión: supabase/rollbacks/20261207060000_correccion_resultados.down.sql
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Firma inmutable
-- -----------------------------------------------------------------------------
create or replace function app.tg_estudio_transicion()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.validado_at, new.validado_por, new.validado_nombre, new.validado_registro)
     is distinct from (old.validado_at, old.validado_por, old.validado_nombre, old.validado_registro)
     and (old.estado, new.estado) is distinct from ('POR_VALIDAR'::text, 'COMPLETADO'::text) then
    raise exception using errcode = 'P0001', hint = 'ESTADO_INVALIDO',
      message = 'La firma de un estudio no se puede modificar.';
  end if;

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
comment on function app.tg_estudio_transicion() is 'Trigger BEFORE UPDATE de estudio: solo permite las transiciones de P-16 (cualquier rol, también service_role), registra inicio y entrega, y solo deja escribir validado_* al pasar de POR_VALIDAR a COMPLETADO.';

-- -----------------------------------------------------------------------------
-- Correcciones de un informe firmado
-- -----------------------------------------------------------------------------
create table public.correccion_informe (
  id                bigint generated always as identity primary key,
  estudio_id        bigint not null
                    references public.estudio (id) on delete restrict,
  version           integer not null
                    constraint correccion_informe_version_valida check (version >= 2),
  motivo            text not null
                    constraint correccion_informe_motivo_valido check (btrim(motivo) <> '' and length(motivo) <= 300),
  creado_por        uuid not null
                    references auth.users (id) on delete restrict,
  firmado_at        timestamptz,
  firmado_por       uuid
                    references auth.users (id) on delete restrict,
  firmado_nombre    text,
  firmado_registro  text,
  descartado_at     timestamptz,
  descartado_por    uuid
                    references auth.users (id) on delete restrict,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint correccion_informe_estudio_version_unico unique (estudio_id, version),
  -- Destino de la FK compuesta de resultado_lab.
  constraint correccion_informe_id_estudio_unico unique (id, estudio_id),
  constraint correccion_informe_firma_completa check (
    num_nonnulls(firmado_at, firmado_por, firmado_nombre, firmado_registro) in (0, 4)
  ),
  constraint correccion_informe_descarte_completo check ((descartado_at is null) = (descartado_por is null)),
  constraint correccion_informe_un_solo_final check (firmado_at is null or descartado_at is null)
);
comment on table public.correccion_informe is 'Versiones 2, 3... de un informe de laboratorio firmado. La versión 1 es la firma de public.estudio. Borrador = sin firmar ni descartar. Solo se escribe y se lee con las RPC.';
comment on column public.correccion_informe.version is 'Número de versión del informe. Uno descartado no se reutiliza: puede haber saltos.';
comment on column public.correccion_informe.motivo is 'Por qué se corrige (obligatorio). Sale en el informe corregido.';
comment on column public.correccion_informe.firmado_at is 'Firma = firmado_por + firmado_nombre + firmado_registro + firmado_at, congelados.';

-- Un solo borrador por estudio.
create unique index correccion_informe_borrador_unico_idx on public.correccion_informe (estudio_id)
  where firmado_at is null and descartado_at is null;
create index correccion_informe_creado_por_idx on public.correccion_informe (creado_por);
create index correccion_informe_firmado_por_idx on public.correccion_informe (firmado_por) where firmado_por is not null;
create index correccion_informe_descartado_por_idx on public.correccion_informe (descartado_por) where descartado_por is not null;

create trigger correccion_informe_set_updated_at
  before update on public.correccion_informe
  for each row execute function app.tg_set_updated_at();

create function app.tg_correccion_informe_validar()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (tg_op = 'INSERT' and num_nonnulls(new.firmado_at, new.descartado_at) > 0)
     or (tg_op = 'UPDATE' and (
       num_nonnulls(old.firmado_at, old.descartado_at) > 0
       or (new.estudio_id, new.version, new.motivo, new.creado_por, new.created_at)
          is distinct from (old.estudio_id, old.version, old.motivo, old.creado_por, old.created_at)
     )) then
    raise exception using errcode = 'P0001', hint = 'ESTADO_INVALIDO',
      message = 'Una corrección firmada o descartada no se puede modificar.';
  end if;
  if not exists (
    select 1 from public.estudio e where e.id = new.estudio_id and e.estado in ('COMPLETADO', 'ENTREGADO')
  ) then
    raise exception using errcode = 'P0001', hint = 'ESTADO_INVALIDO',
      message = 'Solo se puede corregir un informe ya firmado.';
  end if;
  return new;
end;
$$;
comment on function app.tg_correccion_informe_validar() is 'Trigger de correccion_informe (cualquier rol): nace como borrador, sobre un estudio firmado y no anulado; se firma o se descarta una sola vez y lo demás no cambia.';

create trigger correccion_informe_validar
  before insert or update on public.correccion_informe
  for each row execute function app.tg_correccion_informe_validar();

create function app.correccion_vigente(p_estudio_id bigint)
returns bigint
language sql
stable
set search_path = ''
as $$
  select c.id from public.correccion_informe c
  where c.estudio_id = p_estudio_id and c.firmado_at is not null
  order by c.version desc
  limit 1
$$;
comment on function app.correccion_vigente(bigint) is 'Última corrección firmada del estudio. NULL = vale la versión 1.';

create function app.correccion_borrador(p_estudio_id bigint)
returns public.correccion_informe
language sql
stable
set search_path = ''
as $$
  select c.* from public.correccion_informe c
  where c.estudio_id = p_estudio_id and c.firmado_at is null and c.descartado_at is null
$$;
comment on function app.correccion_borrador(bigint) is 'Corrección sin firmar ni descartar del estudio (a lo sumo una).';

-- -----------------------------------------------------------------------------
-- Resultados: operador, versión y datos del paciente usados para el rango
-- -----------------------------------------------------------------------------
alter table public.resultado_lab
  add column operador text
    constraint resultado_lab_operador_valido check (operador in ('<', '>')),
  add column paciente_sexo text,
  add column paciente_edad_meses integer,
  add column correccion_id bigint,
  add constraint resultado_lab_operador_con_numero check (operador is null or valor_numerico is not null),
  add constraint resultado_lab_correccion_fkey foreign key (correccion_id, estudio_id)
    references public.correccion_informe (id, estudio_id) on delete restrict,
  drop constraint resultado_lab_estudio_parametro_unico,
  add constraint resultado_lab_version_parametro_unico
    unique nulls not distinct (estudio_id, parametro_id, correccion_id);
create index resultado_lab_correccion_id_idx on public.resultado_lab (correccion_id, estudio_id) where correccion_id is not null;

comment on table public.resultado_lab is 'Valor de un parámetro en una versión del informe de un estudio. Solo se escribe con guardar_resultados() (estudio EN_PROCESO o corrección en borrador); se lee con resultados_estudio(), que registra el acceso.';
comment on column public.resultado_lab.valor is 'Valor normalizado para mostrar (decimal con punto), con su operador: <0.5. NULL = se borró el valor ingresado.';
comment on column public.resultado_lab.operador is '< o > si el valor es un límite de detección; NULL = valor exacto.';
comment on column public.resultado_lab.valor_numerico is 'Número sin el operador. No usarlo solo: con operador, el valor real es menor o mayor.';
comment on column public.resultado_lab.correccion_id is 'Corrección a la que pertenece. NULL = versión 1 (el informe original).';
comment on column public.resultado_lab.paciente_sexo is 'Sexo del paciente con el que se eligió el rango.';
comment on column public.resultado_lab.paciente_edad_meses is 'Edad del paciente (meses) con la que se eligió el rango.';
comment on column public.resultado_lab.fuera_rango is 'Lo calcula app.tg_resultado_lab_calcular(). NULL = sin valor, sin rango aplicable o no se puede saber (p. ej. <5 con rango 1–10). NULL no es normal.';

create or replace function app.tg_resultado_lab_calcular()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_estudio  public.estudio;
  v_param    public.parametro_lab;
  v_rango    public.rango_referencia;
  v_base     public.resultado_lab;
  v_paciente record;
  v_opcion   text;
  v_partes   text[];
  v_normal   boolean;
begin
  select e.* into v_estudio from public.estudio e where e.id = new.estudio_id;
  if new.correccion_id is null then
    if v_estudio.estado is distinct from 'EN_PROCESO' then
      raise exception using errcode = 'P0001', hint = 'RESULTADOS_NO_EDITABLES',
        message = 'Solo se pueden ingresar o corregir resultados de un estudio en proceso.';
    end if;
  elsif v_estudio.estado not in ('COMPLETADO', 'ENTREGADO')
        or (app.correccion_borrador(new.estudio_id)).id is distinct from new.correccion_id then
    raise exception using errcode = 'P0001', hint = 'RESULTADOS_NO_EDITABLES',
      message = 'Esta corrección ya no se puede editar.';
  end if;
  if tg_op = 'UPDATE' and (new.estudio_id, new.parametro_id, new.correccion_id)
     is distinct from (old.estudio_id, old.parametro_id, old.correccion_id) then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Un resultado no se puede mover a otro estudio, parámetro o versión.';
  end if;

  select p.* into v_param from public.parametro_lab p where p.id = new.parametro_id;
  if v_param.servicio_id is distinct from v_estudio.servicio_id then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Uno de los parámetros no corresponde a este estudio.';
  end if;

  new.valor := nullif(btrim(new.valor), '');
  new.operador := null;
  new.valor_numerico := null;
  new.nombre := v_param.nombre;
  new.unidad := v_param.unidad;
  new.rango_minimo := null;
  new.rango_maximo := null;
  new.rango_texto := null;
  new.fuera_rango := null;
  new.bandera := null;
  new.paciente_sexo := null;
  new.paciente_edad_meses := null;
  if new.valor is null then
    return new;
  end if;

  -- Al abrir una corrección, cada valor se copia con el nombre, la unidad y el
  -- rango con que se firmó, aunque el catálogo haya cambiado después.
  if tg_op = 'INSERT' and new.correccion_id is not null then
    select r.* into v_base from public.resultado_lab r
    where r.estudio_id = new.estudio_id and r.parametro_id = new.parametro_id and r.valor = new.valor
      and r.correccion_id is not distinct from app.correccion_vigente(new.estudio_id);
    if found then
      new.operador := v_base.operador;
      new.valor_numerico := v_base.valor_numerico;
      new.nombre := v_base.nombre;
      new.unidad := v_base.unidad;
      new.rango_minimo := v_base.rango_minimo;
      new.rango_maximo := v_base.rango_maximo;
      new.rango_texto := v_base.rango_texto;
      new.fuera_rango := v_base.fuera_rango;
      new.bandera := v_base.bandera;
      new.paciente_sexo := v_base.paciente_sexo;
      new.paciente_edad_meses := v_base.paciente_edad_meses;
      return new;
    end if;
  end if;

  if v_param.tipo = 'NUMERICO' then
    v_partes := regexp_match(replace(new.valor, ',', '.'), '^([<>]?) *(-?[0-9]{1,10}(?:\.[0-9]+)?)$');
    if v_partes is null or length(split_part(v_partes[2], '.', 2)) > v_param.decimales then
      raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
        message = format('%s: ingrese un número %s, sin separador de miles.', v_param.nombre,
          case v_param.decimales
            when 0 then 'entero'
            when 1 then 'con hasta 1 decimal'
            else format('con hasta %s decimales', v_param.decimales)
          end);
    end if;
    new.operador := nullif(v_partes[1], '');
    new.valor_numerico := v_partes[2]::numeric;
    new.valor := v_partes[1] || v_partes[2];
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
  new.paciente_sexo := v_paciente.sexo;
  new.paciente_edad_meses := v_paciente.edad_meses;
  select * into v_rango from app.rango_aplicable(new.parametro_id, v_paciente.sexo, v_paciente.edad_meses);
  if v_rango.id is null then
    return new;
  end if;

  new.rango_minimo := v_rango.minimo;
  new.rango_maximo := v_rango.maximo;
  new.rango_texto := coalesce(v_rango.texto, array_to_string(v_rango.valores_normales, ' / '));

  if new.operador = '<' then
    -- El valor real es menor que el número. Con mínimo 0 (o sin mínimo) no puede
    -- quedar por debajo: los límites de detección son de magnitudes no negativas.
    new.bandera := case when new.valor_numerico <= v_rango.minimo then 'BAJO' end;
    v_normal := coalesce(v_rango.minimo, 0) = 0 and (v_rango.maximo is null or new.valor_numerico <= v_rango.maximo);
  elsif new.operador = '>' then
    new.bandera := case when new.valor_numerico >= v_rango.maximo then 'ALTO' end;
    v_normal := v_rango.maximo is null and new.valor_numerico >= v_rango.minimo;
  else
    new.bandera := case
      when new.valor_numerico < v_rango.minimo then 'BAJO'
      when new.valor_numerico > v_rango.maximo then 'ALTO'
      when v_param.tipo <> 'NUMERICO'
           and not exists (select 1 from unnest(v_rango.valores_normales) n where lower(btrim(n)) = lower(new.valor))
        then 'ANORMAL'
    end;
    v_normal := true;
  end if;
  -- Ni fuera ni dentro con seguridad: NULL, nunca "normal".
  new.fuera_rango := case when new.bandera is not null then true when v_normal then false end;
  return new;
end;
$$;
comment on function app.tg_resultado_lab_calcular() is 'Trigger BEFORE INSERT/UPDATE de resultado_lab: exige el estudio EN_PROCESO o la corrección en borrador, valida y normaliza el valor (separa < y >), congela nombre, unidad, rango y datos del paciente, y calcula fuera_rango y bandera.';

-- -----------------------------------------------------------------------------
-- Quién corrige: la misma regla que para firmar
-- -----------------------------------------------------------------------------
create function app.exigir_firmante(p_estudio_id bigint, out nombre text, out registro text)
language plpgsql
volatile
set search_path = ''
as $$
begin
  perform app.exigir_rol('tecnico');
  perform app.exigir_area_estudio(p_estudio_id);
  select p.nombre, nullif(btrim(p.registro_profesional), '') into nombre, registro
  from public.perfil_usuario p where p.id = auth.uid();
  if registro is null then
    raise exception using errcode = 'P0001', hint = 'REGISTRO_PROFESIONAL_REQUERIDO',
      message = 'Su usuario no tiene registro profesional. Pida al administrador que lo agregue para poder validar.';
  end if;
end;
$$;
comment on function app.exigir_firmante(bigint) is 'Exige un técnico del área del estudio con registro profesional y devuelve su nombre y registro para la firma.';

create function app.exigir_correccion_borrador(p_estudio_id bigint)
returns public.correccion_informe
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_correccion public.correccion_informe := app.correccion_borrador(p_estudio_id);
begin
  if v_correccion.id is null then
    raise exception using errcode = 'P0001', hint = 'ESTADO_INVALIDO',
      message = 'Este informe no tiene una corrección en curso. Actualice la pantalla.';
  end if;
  return v_correccion;
end;
$$;
comment on function app.exigir_correccion_borrador(bigint) is 'Corrección en borrador del estudio, o error ESTADO_INVALIDO. Se llama después de app.bloquear_estudio().';

-- -----------------------------------------------------------------------------
-- RPC iniciar_correccion
-- -----------------------------------------------------------------------------
create function public.iniciar_correccion(p_estudio_id bigint, p_motivo text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_estudio    public.estudio;
  v_correccion public.correccion_informe;
  v_vigente    bigint;
  v_motivo     text := btrim(p_motivo);
begin
  perform app.exigir_firmante(p_estudio_id);

  if coalesce(v_motivo, '') = '' or length(v_motivo) > 300 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Ingrese el motivo de la corrección (hasta 300 caracteres).';
  end if;

  v_estudio := app.bloquear_estudio(p_estudio_id);
  if v_estudio.estado not in ('COMPLETADO', 'ENTREGADO') then
    raise exception using errcode = 'P0001', hint = 'ESTADO_INVALIDO',
      message = 'Solo se puede corregir un informe ya firmado.';
  end if;
  if (app.correccion_borrador(v_estudio.id)).id is not null then
    raise exception using errcode = 'P0001', hint = 'ESTADO_INVALIDO',
      message = 'Este informe ya tiene una corrección en curso. Fírmela o descártela antes de iniciar otra.';
  end if;

  v_vigente := app.correccion_vigente(v_estudio.id);
  if not exists (
    select 1 from public.resultado_lab r
    where r.estudio_id = v_estudio.id and r.correccion_id is not distinct from v_vigente and r.valor is not null
  ) then
    raise exception using errcode = 'P0001', hint = 'ESTADO_INVALIDO',
      message = 'Este estudio no tiene resultados de laboratorio para corregir.';
  end if;

  insert into public.correccion_informe (estudio_id, version, motivo, creado_por)
  values (
    v_estudio.id,
    (select coalesce(max(c.version), 1) + 1 from public.correccion_informe c where c.estudio_id = v_estudio.id),
    v_motivo, auth.uid()
  )
  returning * into v_correccion;

  -- El trigger copia también el nombre, la unidad y el rango firmados.
  insert into public.resultado_lab (estudio_id, parametro_id, correccion_id, valor, origen, equipo, ingresado_por, ingresado_at)
  select r.estudio_id, r.parametro_id, v_correccion.id, r.valor, r.origen, r.equipo, r.ingresado_por, r.ingresado_at
  from public.resultado_lab r
  where r.estudio_id = v_estudio.id and r.correccion_id is not distinct from v_vigente and r.valor is not null;

  return jsonb_build_object(
    'estudio_id', v_estudio.id, 'version', v_correccion.version, 'motivo', v_correccion.motivo
  );
end;
$$;
comment on function public.iniciar_correccion(bigint, text) is 'Abre un borrador de corrección de un informe de laboratorio firmado, con una copia de la versión vigente. Motivo obligatorio. Solo un técnico del área con registro profesional.';

-- -----------------------------------------------------------------------------
-- RPC firmar_correccion
-- -----------------------------------------------------------------------------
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

-- -----------------------------------------------------------------------------
-- RPC descartar_correccion
-- -----------------------------------------------------------------------------
create function public.descartar_correccion(p_estudio_id bigint)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_estudio    public.estudio;
  v_correccion public.correccion_informe;
begin
  perform app.exigir_firmante(p_estudio_id);
  v_estudio := app.bloquear_estudio(p_estudio_id);
  v_correccion := app.exigir_correccion_borrador(v_estudio.id);

  update public.correccion_informe c set descartado_at = now(), descartado_por = auth.uid()
  where c.id = v_correccion.id;

  return jsonb_build_object('estudio_id', v_estudio.id, 'version', v_correccion.version);
end;
$$;
comment on function public.descartar_correccion(bigint) is 'Descarta la corrección en borrador (queda registrada). Sigue vigente la última versión firmada. Solo un técnico del área con registro profesional.';

-- -----------------------------------------------------------------------------
-- RPC guardar_resultados
-- -----------------------------------------------------------------------------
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

-- -----------------------------------------------------------------------------
-- RPC resultados_estudio (lectura clínica: registra el acceso)
-- -----------------------------------------------------------------------------
drop function public.resultados_estudio(bigint);
create function public.resultados_estudio(p_estudio_id bigint, p_version int default null)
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
comment on function public.resultados_estudio(bigint, int) is 'Parámetros del estudio con su rango y su valor, más la firma y la lista de versiones firmadas. Sin p_version: la versión firmada vigente. Registra el acceso (resultado:<estudio_id>, o resultado:<estudio_id>:v<n> si se pide una versión). Roles: admin; técnico del área; recepción solo la vigente de un estudio COMPLETADO o ENTREGADO.';

-- -----------------------------------------------------------------------------
-- Permisos, RLS y auditoría
-- -----------------------------------------------------------------------------
revoke execute on function
  app.tg_correccion_informe_validar(),
  app.correccion_vigente(bigint),
  app.correccion_borrador(bigint),
  app.exigir_firmante(bigint),
  app.exigir_correccion_borrador(bigint),
  public.iniciar_correccion(bigint, text),
  public.firmar_correccion(bigint),
  public.descartar_correccion(bigint),
  public.resultados_estudio(bigint, int)
from public, anon, authenticated;
grant execute on function
  public.iniciar_correccion(bigint, text),
  public.firmar_correccion(bigint),
  public.descartar_correccion(bigint),
  public.resultados_estudio(bigint, int)
to authenticated;

revoke all on public.correccion_informe from anon, authenticated;
-- Sin políticas ni permisos: las versiones solo se leen con resultados_estudio().
alter table public.correccion_informe enable row level security;

select app.habilitar_auditoria('public.correccion_informe');
