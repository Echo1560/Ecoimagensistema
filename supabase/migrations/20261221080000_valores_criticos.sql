-- =============================================================================
-- TITA-243 — Laboratorio: valores críticos con aviso y registro de notificación
-- (recomendación #5 de la épica TITA-240).
--   * public.limite_critico: límites críticos opcionales (bajo y alto) por
--     parámetro NUMERICO, con sexo y edad opcionales como rango_referencia (P-18).
--     Se aplica el más específico: app.limite_critico_aplicable().
--   * resultado_lab.critico (BAJO | ALTO) y los límites usados, congelados. Los
--     calcula el trigger resultado_lab_marcar_critico, que corre después de
--     resultado_lab_calcular. Sin límites críticos todo queda igual que antes.
--   * public.notificacion_critico: a quién se avisó (nombre, medio y hora), una
--     por versión del informe, inmutable y auditada.
--   * public.validar_estudio y public.firmar_correccion reciben la notificación
--     y la exigen si la versión tiene valores críticos (hint
--     NOTIFICACION_CRITICO_REQUERIDA). Se registra en la misma transacción.
--   * public.guardar_resultados y public.resultados_estudio devuelven critico;
--     resultados_estudio, además, los límites y la notificación de la versión.
--   * public.valores_criticos_hoy() (lista, registra el acceso) y
--     public.resumen_valores_criticos_hoy() (contadores para Inicio, sin datos
--     del paciente). Admin y dueño.
-- Ver docs/convenciones-bd.md §8 y docs/contratos.md §6.
-- Reversión: supabase/rollbacks/20261221080000_valores_criticos.down.sql
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Límites críticos (catálogo)
-- -----------------------------------------------------------------------------
create table public.limite_critico (
  id             bigint generated always as identity primary key,
  parametro_id   bigint not null
                 references public.parametro_lab (id) on delete restrict,
  sexo           text
                 constraint limite_critico_sexo_valido check (sexo in ('F', 'M')),
  edad_min_meses integer
                 constraint limite_critico_edad_min_valida check (edad_min_meses >= 0),
  edad_max_meses integer
                 constraint limite_critico_edad_max_valida check (edad_max_meses > 0),
  critico_bajo   numeric(14,4),
  critico_alto   numeric(14,4),
  activo         boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint limite_critico_edades_ordenadas check (edad_min_meses < edad_max_meses),
  constraint limite_critico_con_limite check (num_nonnulls(critico_bajo, critico_alto) >= 1),
  constraint limite_critico_limites_ordenados check (critico_bajo < critico_alto)
);
comment on table public.limite_critico is 'Límites críticos opcionales por parámetro NUMERICO, con sexo y edad opcionales (TITA-243). Se aplica el más específico: app.limite_critico_aplicable(). No se borran: se desactivan.';
comment on column public.limite_critico.sexo is 'F | M; NULL = ambos.';
comment on column public.limite_critico.edad_min_meses is 'Edad mínima en meses cumplidos, INCLUIDA. NULL = sin mínimo.';
comment on column public.limite_critico.edad_max_meses is 'Edad máxima en meses cumplidos, EXCLUIDA. NULL = sin máximo.';
comment on column public.limite_critico.critico_bajo is 'Un valor MENOR que este es crítico (el límite no lo es). NULL = sin límite bajo.';
comment on column public.limite_critico.critico_alto is 'Un valor MAYOR que este es crítico (el límite no lo es). NULL = sin límite alto.';

create index limite_critico_parametro_id_idx on public.limite_critico (parametro_id);
-- Dos límites activos para el mismo sexo y tramo de edad serían ambiguos.
create unique index limite_critico_activo_unico_idx on public.limite_critico
  (parametro_id, coalesce(sexo, '*'), coalesce(edad_min_meses, 0), coalesce(edad_max_meses, 2147483647))
  where activo;

create trigger limite_critico_set_updated_at
  before update on public.limite_critico
  for each row execute function app.tg_set_updated_at();
create trigger limite_critico_exigir_rol
  before insert or update on public.limite_critico
  for each statement execute function app.tg_exigir_rol('admin');

create function app.tg_limite_critico_validar()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.parametro_id is distinct from old.parametro_id then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Un límite crítico no se puede mover a otro parámetro. Desactívelo y cree otro.';
  end if;
  if not exists (select 1 from public.parametro_lab p where p.id = new.parametro_id and p.tipo = 'NUMERICO') then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Los límites críticos solo se definen en parámetros numéricos.';
  end if;
  return new;
end;
$$;
comment on function app.tg_limite_critico_validar() is 'Trigger de limite_critico: solo parámetros NUMERICO; el parámetro no cambia.';

create trigger limite_critico_validar
  before insert or update on public.limite_critico
  for each row execute function app.tg_limite_critico_validar();

create function app.limite_critico_aplicable(p_parametro_id bigint, p_sexo text, p_edad_meses int)
returns setof public.limite_critico
language sql
stable
set search_path = ''
as $$
  select l.*
  from public.limite_critico l
  where l.parametro_id = p_parametro_id
    and l.activo
    and (l.sexo is null or l.sexo = p_sexo)
    and p_edad_meses >= coalesce(l.edad_min_meses, 0)
    and (l.edad_max_meses is null or p_edad_meses < l.edad_max_meses)
  -- La misma regla que app.rango_aplicable(): la edad pesa más que el sexo.
  order by coalesce(l.edad_max_meses, 2147483647) - coalesce(l.edad_min_meses, 0),
           (l.sexo is null),
           l.id desc
  limit 1
$$;
comment on function app.limite_critico_aplicable(bigint, text, int) is 'Límite crítico activo más específico: primero el tramo de edad más estrecho y, a igual tramo, el del sexo del paciente. Sin filas si ninguno aplica.';

revoke all on public.limite_critico from anon, authenticated;
revoke all on sequence public.limite_critico_id_seq from anon, authenticated;
grant select on public.limite_critico to authenticated;
grant insert (parametro_id, sexo, edad_min_meses, edad_max_meses, critico_bajo, critico_alto, activo),
      update (sexo, edad_min_meses, edad_max_meses, critico_bajo, critico_alto, activo)
  on public.limite_critico to authenticated;

alter table public.limite_critico enable row level security;
create policy limite_critico_select on public.limite_critico
  for select to authenticated using ((select app.rol_actual()) is not null);
create policy limite_critico_insert_admin on public.limite_critico
  for insert to authenticated with check ((select app.es_admin()));
create policy limite_critico_update_admin on public.limite_critico
  for update to authenticated using ((select app.es_admin())) with check ((select app.es_admin()));

select app.habilitar_auditoria('public.limite_critico');

-- -----------------------------------------------------------------------------
-- 2. Resultado: crítico o no, con los límites usados congelados
-- -----------------------------------------------------------------------------
alter table public.resultado_lab
  add column critico_bajo numeric(14,4),
  add column critico_alto numeric(14,4),
  add column critico      text
                          constraint resultado_lab_critico_valido check (critico in ('BAJO', 'ALTO')),
  add constraint resultado_lab_critico_con_valor check (critico is null or valor_numerico is not null);
comment on column public.resultado_lab.critico_bajo is 'Límite crítico bajo con el que se evaluó el valor (congelado). NULL = sin límite.';
comment on column public.resultado_lab.critico_alto is 'Límite crítico alto con el que se evaluó el valor (congelado). NULL = sin límite.';
comment on column public.resultado_lab.critico is 'BAJO | ALTO si el valor es crítico; NULL = no crítico, sin límites o no se puede saber (p. ej. <5 con crítico bajo 3). Lo calcula app.tg_resultado_lab_marcar_critico().';

create index resultado_lab_critico_idx on public.resultado_lab (ingresado_at) where critico is not null;

create function app.tg_resultado_lab_marcar_critico()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_base   public.resultado_lab;
  v_limite public.limite_critico;
begin
  new.critico_bajo := null;
  new.critico_alto := null;
  new.critico := null;
  if new.valor_numerico is null then
    return new;
  end if;

  -- Al abrir una corrección, el valor copiado conserva los límites con que se
  -- firmó (igual que el rango en app.tg_resultado_lab_calcular()).
  if tg_op = 'INSERT' and new.correccion_id is not null then
    select r.* into v_base from public.resultado_lab r
    where r.estudio_id = new.estudio_id and r.parametro_id = new.parametro_id and r.valor = new.valor
      and r.correccion_id is not distinct from app.correccion_vigente(new.estudio_id);
    if found then
      new.critico_bajo := v_base.critico_bajo;
      new.critico_alto := v_base.critico_alto;
      new.critico := v_base.critico;
      return new;
    end if;
  end if;

  -- paciente_sexo y paciente_edad_meses ya los fijó resultado_lab_calcular.
  select * into v_limite
  from app.limite_critico_aplicable(new.parametro_id, new.paciente_sexo, new.paciente_edad_meses);
  if v_limite.id is null then
    return new;
  end if;

  new.critico_bajo := v_limite.critico_bajo;
  new.critico_alto := v_limite.critico_alto;
  new.critico := case
    -- <x: el valor real es menor que x; crítico solo si x ya no supera el límite.
    when new.operador = '<' then case when new.valor_numerico <= v_limite.critico_bajo then 'BAJO' end
    when new.operador = '>' then case when new.valor_numerico >= v_limite.critico_alto then 'ALTO' end
    when new.valor_numerico < v_limite.critico_bajo then 'BAJO'
    when new.valor_numerico > v_limite.critico_alto then 'ALTO'
  end;
  return new;
end;
$$;
comment on function app.tg_resultado_lab_marcar_critico() is 'Trigger BEFORE INSERT/UPDATE de resultado_lab (después de resultado_lab_calcular): congela los límites críticos aplicables al paciente y marca critico BAJO/ALTO. Sin límites, critico queda NULL.';

-- Los triggers BEFORE corren por orden alfabético: resultado_lab_calcular primero.
create trigger resultado_lab_marcar_critico
  before insert or update on public.resultado_lab
  for each row execute function app.tg_resultado_lab_marcar_critico();

-- -----------------------------------------------------------------------------
-- 3. Notificación de valores críticos
-- -----------------------------------------------------------------------------
create table public.notificacion_critico (
  id             bigint generated always as identity primary key,
  estudio_id     bigint not null
                 references public.estudio (id) on delete restrict,
  correccion_id  bigint
                 references public.correccion_informe (id) on delete restrict,
  notificado_a   text not null
                 constraint notificacion_critico_notificado_a_valido
                 check (length(btrim(notificado_a)) between 2 and 120),
  medio          text not null
                 constraint notificacion_critico_medio_valido check (medio in ('TELEFONO', 'PRESENCIAL', 'WHATSAPP')),
  notificado_at  timestamptz not null,
  registrado_por uuid not null
                 references auth.users (id) on delete restrict,
  created_at     timestamptz not null default now(),
  constraint notificacion_critico_version_unica unique nulls not distinct (estudio_id, correccion_id)
);
comment on table public.notificacion_critico is 'A quién se avisó de los valores críticos de una versión del informe (TITA-243). Se registra al validar o al firmar la corrección; no se modifica ni se borra.';
comment on column public.notificacion_critico.correccion_id is 'Versión notificada. NULL = versión 1 (el informe original).';
comment on column public.notificacion_critico.notificado_a is 'Nombre de quien recibió el aviso (médico, paciente o familiar).';
comment on column public.notificacion_critico.medio is 'TELEFONO | PRESENCIAL | WHATSAPP';
comment on column public.notificacion_critico.notificado_at is 'Hora del aviso, que indica quien valida.';

create index notificacion_critico_correccion_id_idx on public.notificacion_critico (correccion_id) where correccion_id is not null;
create index notificacion_critico_registrado_por_idx on public.notificacion_critico (registrado_por);

create trigger notificacion_critico_sin_update
  before update on public.notificacion_critico
  for each statement execute function app.tg_bloquear_modificacion();

-- Sin permisos directos: se escribe con validar_estudio / firmar_correccion y se
-- lee con resultados_estudio / valores_criticos_hoy.
revoke all on public.notificacion_critico from anon, authenticated;
revoke all on sequence public.notificacion_critico_id_seq from anon, authenticated;
alter table public.notificacion_critico enable row level security;

select app.habilitar_auditoria('public.notificacion_critico');

create function app.registrar_notificacion_critico(
  p_estudio_id bigint, p_correccion_id bigint, p_notificado_a text, p_medio text, p_notificado_at timestamptz
)
returns void
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_nombre text := nullif(btrim(p_notificado_a), '');
  v_medio  text := nullif(upper(btrim(p_medio)), '');
  v_hora   timestamptz := coalesce(p_notificado_at, now());
begin
  if v_nombre is null and v_medio is null then
    raise exception using errcode = 'P0001', hint = 'NOTIFICACION_CRITICO_REQUERIDA',
      message = 'Hay valores críticos. Registre a quién avisó (nombre, medio y hora) antes de validar.';
  end if;
  if v_nombre is null or length(v_nombre) not between 2 and 120 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Indique el nombre de quien recibió el aviso (de 2 a 120 caracteres).';
  end if;
  if v_medio is null or v_medio not in ('TELEFONO', 'PRESENCIAL', 'WHATSAPP') then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Elija cómo avisó: teléfono, presencial o WhatsApp.';
  end if;
  -- Unos minutos de margen por relojes desfasados entre equipos.
  if v_hora > now() + interval '5 minutes' or v_hora < now() - interval '7 days' then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'La hora del aviso no puede ser futura ni de hace más de 7 días.';
  end if;

  insert into public.notificacion_critico (estudio_id, correccion_id, notificado_a, medio, notificado_at, registrado_por)
  values (p_estudio_id, p_correccion_id, v_nombre, v_medio, v_hora, auth.uid());
end;
$$;
comment on function app.registrar_notificacion_critico(bigint, bigint, text, text, timestamptz) is 'Valida y registra el aviso de valores críticos de una versión. Sin nombre ni medio: NOTIFICACION_CRITICO_REQUERIDA. Hora NULL = ahora. Se llama dentro de validar_estudio y firmar_correccion.';
revoke execute on function app.registrar_notificacion_critico(bigint, bigint, text, text, timestamptz) from public, anon, authenticated;

create function app.notificacion_json(p_estudio_id bigint, p_correccion_id bigint)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'notificado_a', n.notificado_a, 'medio', n.medio, 'notificado_at', n.notificado_at,
    'registrado_nombre', u.nombre
  )
  from public.notificacion_critico n
  left join public.perfil_usuario u on u.id = n.registrado_por
  where n.estudio_id = p_estudio_id and n.correccion_id is not distinct from p_correccion_id
$$;
comment on function app.notificacion_json(bigint, bigint) is 'Aviso de valores críticos de una versión como {notificado_a, medio, notificado_at, registrado_nombre}; NULL si no hay.';
revoke execute on function app.notificacion_json(bigint, bigint) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 4. validar_estudio: exige el aviso si hay valores críticos
-- -----------------------------------------------------------------------------
drop function public.validar_estudio(bigint);
create function public.validar_estudio(
  p_estudio_id    bigint,
  p_notificado_a  text default null,
  p_medio         text default null,
  p_notificado_at timestamptz default null
)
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
  v_criticos int;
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

  select count(*) into v_criticos from public.resultado_lab r
  where r.estudio_id = v_estudio.id and r.correccion_id is null and r.critico is not null;
  -- Sin críticos, los datos del aviso se ignoran: no hay nada que notificar.
  if v_criticos > 0 then
    perform app.registrar_notificacion_critico(v_estudio.id, null, p_notificado_a, p_medio, p_notificado_at);
  end if;

  update public.estudio e
  set estado = 'COMPLETADO', validado_at = now(), validado_por = auth.uid(),
      validado_nombre = v_nombre, validado_registro = v_registro
  where e.id = v_estudio.id
  returning e.* into v_estudio;

  -- El informe redactado (ECO, RX, DEN) se firma con la misma firma del estudio.
  update public.informe_imagen i
  set estado = 'FIRMADO', firmado_at = v_estudio.validado_at, firmado_por = v_estudio.validado_por,
      firmado_nombre = v_estudio.validado_nombre, firmado_registro = v_estudio.validado_registro
  where i.estudio_id = v_estudio.id and i.estado = 'BORRADOR' and i.version = 1;

  return jsonb_build_object(
    'estudio_id', v_estudio.id,
    'estado', v_estudio.estado,
    'validado_at', v_estudio.validado_at,
    'validado_nombre', v_estudio.validado_nombre,
    'validado_registro', v_estudio.validado_registro,
    'criticos', v_criticos,
    'notificacion', app.notificacion_json(v_estudio.id, null)
  );
end;
$$;
comment on function public.validar_estudio(bigint, text, text, timestamptz) is 'Firma un estudio POR_VALIDAR y lo pasa a COMPLETADO (P-17). Solo un técnico del área con registro profesional; puede ser quien ingresó los valores. Si hay informe redactado (ECO, RX, DEN) lo firma con la misma firma. Si hay valores críticos exige p_notificado_a y p_medio (TELEFONO | PRESENCIAL | WHATSAPP); p_notificado_at NULL = ahora. Sin ellos: NOTIFICACION_CRITICO_REQUERIDA.';

revoke execute on function public.validar_estudio(bigint, text, text, timestamptz) from public, anon;
grant execute on function public.validar_estudio(bigint, text, text, timestamptz) to authenticated;

-- -----------------------------------------------------------------------------
-- 5. firmar_correccion: lo mismo si la corrección trae un crítico nuevo
-- -----------------------------------------------------------------------------
drop function public.firmar_correccion(bigint);
create function public.firmar_correccion(
  p_estudio_id    bigint,
  p_notificado_a  text default null,
  p_medio         text default null,
  p_notificado_at timestamptz default null
)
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
  v_criticos   int;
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

  -- Críticos nuevos: los que la versión vigente no tenía con el mismo valor (o
  -- que ya tenía pero nunca se avisaron, p. ej. firmados antes de TITA-243).
  select count(*) into v_criticos
  from public.resultado_lab r
  where r.correccion_id = v_correccion.id and r.critico is not null
    and not (
      exists (select 1 from public.notificacion_critico n
              where n.estudio_id = v_estudio.id and n.correccion_id is not distinct from v_vigente)
      and exists (select 1 from public.resultado_lab b
                  where b.estudio_id = r.estudio_id and b.parametro_id = r.parametro_id
                    and b.correccion_id is not distinct from v_vigente
                    and b.valor = r.valor and b.critico = r.critico)
    );
  if v_criticos > 0 then
    perform app.registrar_notificacion_critico(v_estudio.id, v_correccion.id, p_notificado_a, p_medio, p_notificado_at);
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
    'validado_registro', v_correccion.firmado_registro,
    'criticos', v_criticos,
    'notificacion', app.notificacion_json(v_estudio.id, v_correccion.id)
  );
end;
$$;
comment on function public.firmar_correccion(bigint, text, text, timestamptz) is 'Firma la corrección en borrador, que pasa a ser la versión vigente. El estado del estudio no cambia. Solo un técnico del área con registro profesional. Si la corrección trae valores críticos nuevos (o la versión anterior no tenía aviso) exige p_notificado_a y p_medio, como validar_estudio.';

revoke execute on function public.firmar_correccion(bigint, text, text, timestamptz) from public, anon;
grant execute on function public.firmar_correccion(bigint, text, text, timestamptz) to authenticated;

-- -----------------------------------------------------------------------------
-- 6. guardar_resultados: devuelve también critico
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
      'codigo', p.codigo, 'valor', r.valor, 'fuera_rango', r.fuera_rango, 'bandera', r.bandera,
      'critico', r.critico
    ) order by p.posicion, p.id), '[]'::jsonb)
    from public.resultado_lab r join public.parametro_lab p on p.id = r.parametro_id
    where r.estudio_id = v_estudio.id and r.correccion_id is not distinct from v_correccion_id
      and r.parametro_id = any (v_vistos)
  );
end;
$$;
comment on function public.guardar_resultados(bigint, jsonb) is 'Guarda (crea o corrige) resultados de un estudio EN_PROCESO, o de su corrección en borrador, todo o nada. p_resultados: [{codigo, valor, origen?, equipo?}]; valor vacío borra el anterior. Devuelve [{codigo, valor, fuera_rango, bandera, critico}] solo de los enviados y registra el acceso (resultado:<estudio_id>). Roles: admin y técnico del área; en una corrección, solo técnico del área con registro profesional.';

-- -----------------------------------------------------------------------------
-- 7. resultados_estudio: critico, límites críticos y aviso de la versión
-- -----------------------------------------------------------------------------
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
    'notificacion_critico', app.notificacion_json(p_estudio_id, v_correccion.id),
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
        -- Sin valor: los límites que se aplicarán, para resaltar al escribir.
        'critico_bajo', case when r.valor is null then l.critico_bajo else r.critico_bajo end,
        'critico_alto', case when r.valor is null then l.critico_alto else r.critico_alto end,
        'valor', r.valor,
        'fuera_rango', r.fuera_rango,
        'bandera', r.bandera,
        'critico', r.critico,
        'origen', r.origen,
        'equipo', r.equipo
      ) order by p.posicion, p.id), '[]'::jsonb)
      from public.parametro_lab p
      left join public.resultado_lab r on r.parametro_id = p.id and r.estudio_id = v_estudio.id
        and r.correccion_id is not distinct from v_correccion.id
      left join lateral app.rango_aplicable(p.id, v_paciente.sexo, v_paciente.edad_meses) g on true
      left join lateral app.limite_critico_aplicable(p.id, v_paciente.sexo, v_paciente.edad_meses) l on true
      where p.servicio_id = v_estudio.servicio_id
        -- Ya firmado (o anulado): solo lo que tiene valor. En edición: también lo que falta.
        and (r.valor is not null or (p.activo and v_editable))
    )
  );
end;
$$;
comment on function public.resultados_estudio(bigint, int) is 'Parámetros del estudio con su rango, sus límites críticos y su valor (con critico BAJO/ALTO), más la firma, el aviso de críticos de la versión (notificacion_critico) y la lista de versiones firmadas. Sin p_version: la versión firmada vigente. Registra el acceso (resultado:<estudio_id>, o resultado:<estudio_id>:v<n> si se pide una versión). Roles: admin; técnico del área; recepción solo la vigente de un estudio COMPLETADO o ENTREGADO (y su lista de versiones trae solo la vigente).';

-- -----------------------------------------------------------------------------
-- 8. Valores críticos de hoy (admin y dueño)
-- -----------------------------------------------------------------------------
-- Críticos de la versión en curso de cada estudio no anulado (la vigente, o la
-- original mientras no se valida), ingresados hoy en Ecuador.
create function app.criticos_hoy()
returns table (
  estudio_id bigint, correccion_id bigint, paciente_id bigint, estado text,
  resultado_id bigint, parametro_id bigint, ingresado_at timestamptz, notificado boolean
)
language sql
stable
set search_path = ''
as $$
  select e.id, r.correccion_id, o.paciente_id, e.estado, r.id, r.parametro_id, r.ingresado_at,
         exists (select 1 from public.notificacion_critico n
                 where n.estudio_id = e.id and n.correccion_id is not distinct from r.correccion_id)
  from public.resultado_lab r
  join public.estudio e on e.id = r.estudio_id
  join public.orden o on o.id = e.orden_id
  where r.critico is not null
    and r.ingresado_at >= (app.hoy()::timestamp at time zone app.zona_horaria())
    and e.estado <> 'ANULADO'
    and r.correccion_id is not distinct from app.correccion_vigente(e.id)
$$;
comment on function app.criticos_hoy() is 'Resultados críticos de hoy (zona de Ecuador) en la versión en curso de cada estudio no anulado, con notificado = ya se registró el aviso.';
revoke execute on function app.criticos_hoy() from public, anon, authenticated;

create function public.valores_criticos_hoy()
returns table (
  estudio_id      bigint,
  orden_codigo    text,
  paciente_nombre text,
  servicio        text,
  estado          text,
  parametro       text,
  valor           text,
  unidad          text,
  critico         text,
  critico_bajo    numeric,
  critico_alto    numeric,
  ingresado_at    timestamptz,
  validado_at     timestamptz,
  notificado_a    text,
  medio           text,
  notificado_at   timestamptz
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_paciente_id bigint;
begin
  perform app.exigir_rol('admin');

  -- Lectura clínica: queda el acceso por cada paciente que aparece.
  for v_paciente_id in select distinct c.paciente_id from app.criticos_hoy() c
  loop
    perform app.registrar_acceso(v_paciente_id, 'valores_criticos_hoy');
  end loop;

  return query
  select c.estudio_id, o.codigo, pa.nombres || ' ' || pa.apellidos, s.nombre, c.estado,
         r.nombre, r.valor, r.unidad, r.critico, r.critico_bajo, r.critico_alto, r.ingresado_at,
         case when c.correccion_id is null then e.validado_at else ci.firmado_at end,
         n.notificado_a, n.medio, n.notificado_at
  from app.criticos_hoy() c
  join public.resultado_lab r on r.id = c.resultado_id
  join public.estudio e on e.id = c.estudio_id
  join public.orden o on o.id = e.orden_id
  join public.paciente pa on pa.id = c.paciente_id
  join public.servicio s on s.id = e.servicio_id
  join public.parametro_lab p on p.id = c.parametro_id
  left join public.correccion_informe ci on ci.id = c.correccion_id
  left join public.notificacion_critico n
    on n.estudio_id = c.estudio_id and n.correccion_id is not distinct from c.correccion_id
  -- Sin avisar primero; luego lo más reciente.
  order by (n.id is not null), r.ingresado_at desc, p.posicion, p.id;
end;
$$;
comment on function public.valores_criticos_hoy() is 'Valores críticos ingresados hoy (versión en curso, sin anulados): primero los no avisados, luego los más recientes. Incluye a quién se avisó, por qué medio y a qué hora. Registra el acceso por paciente (valores_criticos_hoy). Roles: admin y dueño.';

create function public.resumen_valores_criticos_hoy()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform app.exigir_rol('admin');
  return (
    select jsonb_build_object(
      'valores', count(*),
      'estudios', count(distinct c.estudio_id),
      'estudios_sin_aviso', count(distinct c.estudio_id) filter (where not c.notificado)
    )
    from app.criticos_hoy() c
  );
end;
$$;
comment on function public.resumen_valores_criticos_hoy() is 'Contadores para el aviso de Inicio, sin datos del paciente: {valores, estudios, estudios_sin_aviso} de hoy. Roles: admin y dueño.';

revoke execute on function public.valores_criticos_hoy(), public.resumen_valores_criticos_hoy() from public, anon;
grant execute on function public.valores_criticos_hoy(), public.resumen_valores_criticos_hoy() to authenticated;
