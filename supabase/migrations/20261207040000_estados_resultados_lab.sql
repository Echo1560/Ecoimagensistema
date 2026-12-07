-- =============================================================================
-- M3-01 — Estados de estudio, parámetros de laboratorio, rangos, resultados y
--         validación (RF-10, RF-11, RF-13, RF-41; P-10, P-16, P-17, P-18).
--   * Máquina de estados en la BD (trigger en public.estudio) y RPC
--     public.cambiar_estado: no se inicia sin el pago completo.
--   * public.validar_estudio: firma del Técnico (usuario, nombre, registro
--     profesional y fecha, congelados en el estudio).
--   * public.parametro_lab, public.rango_referencia, public.resultado_lab.
--     fuera_rango lo calcula la BD según el sexo y la edad del paciente.
--   * public.guardar_resultados y public.resultados_estudio (registra acceso).
--   * Vistas public.bandeja_estudio y public.estudio_atrasado, sin anulados.
--   * Un técnico solo opera estudios de su área (revisión de M1-03).
-- Ver docs/convenciones-bd.md §16 y docs/contratos.md §6.
-- Reversión: supabase/rollbacks/20261207040000_estados_resultados_lab.down.sql
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Estudio: quién y cuándo inició, validó y entregó
-- -----------------------------------------------------------------------------
alter table public.estudio
  add column iniciado_at       timestamptz,
  add column iniciado_por      uuid references auth.users (id) on delete restrict,
  add column validado_at       timestamptz,
  add column validado_por      uuid references auth.users (id) on delete restrict,
  add column validado_nombre   text,
  add column validado_registro text,
  add column entregado_at      timestamptz,
  add column entregado_por     uuid references auth.users (id) on delete restrict,
  add constraint estudio_validacion_completa check (
    num_nonnulls(validado_at, validado_por, validado_nombre, validado_registro) in (0, 4)
  ),
  add constraint estudio_validacion_segun_estado check (
    case
      when estado in ('COMPLETADO', 'ENTREGADO') then validado_at is not null
      when estado = 'ANULADO' then true
      else validado_at is null
    end
  );
comment on column public.estudio.estado is 'PENDIENTE → EN_PROCESO → POR_VALIDAR → COMPLETADO → ENTREGADO; POR_VALIDAR puede volver a EN_PROCESO para corregir. ANULADO es final (solo anular_orden). Lo garantiza app.tg_estudio_transicion().';
comment on column public.estudio.iniciado_at is 'Primera vez que pasó a EN_PROCESO (lo fija el trigger).';
comment on column public.estudio.validado_por is 'Técnico que validó (P-17). Firma = validado_por + validado_nombre + validado_registro + validado_at.';
comment on column public.estudio.validado_nombre is 'Nombre del técnico al validar (congelado).';
comment on column public.estudio.validado_registro is 'Registro profesional del técnico al validar (congelado).';
comment on column public.estudio.entregado_at is 'Cuándo se entregó el resultado al paciente (lo fija el trigger).';

create index estudio_iniciado_por_idx on public.estudio (iniciado_por) where iniciado_por is not null;
create index estudio_validado_por_idx on public.estudio (validado_por) where validado_por is not null;
create index estudio_entregado_por_idx on public.estudio (entregado_por) where entregado_por is not null;

create function app.tg_estudio_transicion()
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

create trigger estudio_transicion
  before update on public.estudio
  for each row execute function app.tg_estudio_transicion();

-- -----------------------------------------------------------------------------
-- Parámetros de laboratorio (catálogo)
-- -----------------------------------------------------------------------------
create table public.parametro_lab (
  id          bigint generated always as identity primary key,
  servicio_id bigint not null
              references public.servicio (id) on delete restrict,
  codigo      text not null
              constraint parametro_lab_codigo_formato check (codigo ~ '^[A-Z0-9]+([_-][A-Z0-9]+)*$' and length(codigo) <= 30),
  loinc       text
              constraint parametro_lab_loinc_formato check (loinc ~ '^[0-9]{1,7}-[0-9]$'),
  nombre      text not null
              constraint parametro_lab_nombre_valido check (btrim(nombre) <> '' and length(nombre) <= 120),
  unidad      text
              constraint parametro_lab_unidad_valida check (btrim(unidad) <> '' and length(unidad) <= 30),
  tipo        text not null default 'NUMERICO'
              constraint parametro_lab_tipo_valido check (tipo in ('NUMERICO', 'TEXTO', 'OPCION')),
  decimales   smallint not null default 2
              constraint parametro_lab_decimales_rango check (decimales between 0 and 4),
  opciones    text[],
  posicion    integer not null default 0
              constraint parametro_lab_posicion_no_negativa check (posicion >= 0),
  obligatorio boolean not null default true,
  activo      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint parametro_lab_servicio_codigo_unico unique (servicio_id, codigo),
  constraint parametro_lab_opciones_segun_tipo check (
    case when tipo = 'OPCION'
      then opciones is not null and cardinality(opciones) >= 2 and array_position(opciones, null) is null
      else opciones is null
    end
  )
);
comment on table public.parametro_lab is 'Parámetros que mide un servicio de Laboratorio (RF-10). No se borran: se desactivan.';
comment on column public.parametro_lab.codigo is 'Código ESTABLE (HGB, GLU) para mapear los equipos Dirui/Mindray/i-Chroma (RF-41). El mismo código puede repetirse en otro servicio. No se puede cambiar.';
comment on column public.parametro_lab.decimales is 'Máximo de decimales que admite el valor (NUMERICO). Con 0, "150.000" se rechaza en vez de leerse como 150.';
comment on column public.parametro_lab.opciones is 'Valores permitidos si tipo = OPCION.';
comment on column public.parametro_lab.posicion is 'Orden en pantalla y en el informe.';
comment on column public.parametro_lab.obligatorio is 'Si es true, debe tener valor para enviar el estudio a validar.';

create trigger parametro_lab_set_updated_at
  before update on public.parametro_lab
  for each row execute function app.tg_set_updated_at();
create trigger parametro_lab_exigir_rol
  before insert or update on public.parametro_lab
  for each statement execute function app.tg_exigir_rol('admin');

create function app.tg_parametro_lab_validar()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if (new.servicio_id, new.codigo, new.tipo) is distinct from (old.servicio_id, old.codigo, old.tipo) then
      raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
        message = 'No se puede cambiar el servicio, el código ni el tipo de un parámetro. Desactívelo y cree otro.';
    end if;
  elsif not exists (select 1 from public.servicio s where s.id = new.servicio_id and s.area = 'LAB') then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Los parámetros solo se definen en servicios de Laboratorio.';
  end if;
  return new;
end;
$$;
comment on function app.tg_parametro_lab_validar() is 'Trigger de parametro_lab: solo servicios de LAB; servicio, código y tipo no cambian.';

create trigger parametro_lab_validar
  before insert or update on public.parametro_lab
  for each row execute function app.tg_parametro_lab_validar();

-- -----------------------------------------------------------------------------
-- Rangos de referencia
-- -----------------------------------------------------------------------------
create table public.rango_referencia (
  id               bigint generated always as identity primary key,
  parametro_id     bigint not null
                   references public.parametro_lab (id) on delete restrict,
  sexo             text
                   constraint rango_referencia_sexo_valido check (sexo in ('F', 'M')),
  edad_min_meses   integer
                   constraint rango_referencia_edad_min_valida check (edad_min_meses >= 0),
  edad_max_meses   integer
                   constraint rango_referencia_edad_max_valida check (edad_max_meses > 0),
  minimo           numeric(14,4),
  maximo           numeric(14,4),
  valores_normales text[],
  texto            text
                   constraint rango_referencia_texto_valido check (btrim(texto) <> '' and length(texto) <= 200),
  activo           boolean not null default true,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint rango_referencia_edades_ordenadas check (edad_min_meses < edad_max_meses),
  constraint rango_referencia_limites_ordenados check (minimo <= maximo),
  constraint rango_referencia_valores_normales_validos check (
    cardinality(valores_normales) >= 1 and array_position(valores_normales, null) is null
  )
);
comment on table public.rango_referencia is 'Rangos de referencia por parámetro, con sexo y edad opcionales (P-18). Se aplica el más específico: app.rango_aplicable(). No se borran: se desactivan.';
comment on column public.rango_referencia.sexo is 'F | M; NULL = ambos.';
comment on column public.rango_referencia.edad_min_meses is 'Edad mínima en meses cumplidos, INCLUIDA. NULL = sin mínimo.';
comment on column public.rango_referencia.edad_max_meses is 'Edad máxima en meses cumplidos, EXCLUIDA (0–12 y 12–144 son contiguos). NULL = sin máximo.';
comment on column public.rango_referencia.minimo is 'Límite inferior normal, incluido (parámetros NUMERICO).';
comment on column public.rango_referencia.maximo is 'Límite superior normal, incluido (parámetros NUMERICO).';
comment on column public.rango_referencia.valores_normales is 'Valores normales (parámetros OPCION o TEXTO), sin distinguir mayúsculas.';
comment on column public.rango_referencia.texto is 'Texto de referencia para el informe (opcional).';

create index rango_referencia_parametro_id_idx on public.rango_referencia (parametro_id);
-- Dos rangos activos para el mismo sexo y tramo de edad serían ambiguos.
create unique index rango_referencia_activo_unico_idx on public.rango_referencia
  (parametro_id, coalesce(sexo, '*'), coalesce(edad_min_meses, 0), coalesce(edad_max_meses, 2147483647))
  where activo;

create trigger rango_referencia_set_updated_at
  before update on public.rango_referencia
  for each row execute function app.tg_set_updated_at();
create trigger rango_referencia_exigir_rol
  before insert or update on public.rango_referencia
  for each statement execute function app.tg_exigir_rol('admin');

create function app.tg_rango_referencia_validar()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_tipo text;
begin
  select p.tipo into v_tipo from public.parametro_lab p where p.id = new.parametro_id;
  if v_tipo = 'NUMERICO' and (num_nonnulls(new.minimo, new.maximo) = 0 or new.valores_normales is not null) then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El rango de un parámetro numérico necesita un mínimo, un máximo o ambos.';
  elsif v_tipo <> 'NUMERICO' and (num_nonnulls(new.minimo, new.maximo) > 0 or new.valores_normales is null) then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El rango de un parámetro no numérico necesita la lista de valores normales, sin mínimo ni máximo.';
  end if;
  return new;
end;
$$;
comment on function app.tg_rango_referencia_validar() is 'Trigger de rango_referencia: minimo/maximo para NUMERICO, valores_normales para TEXTO y OPCION.';

create trigger rango_referencia_validar
  before insert or update on public.rango_referencia
  for each row execute function app.tg_rango_referencia_validar();

create function app.rango_aplicable(p_parametro_id bigint, p_sexo text, p_edad_meses int)
returns setof public.rango_referencia
language sql
stable
set search_path = ''
as $$
  select r.*
  from public.rango_referencia r
  where r.parametro_id = p_parametro_id
    and r.activo
    and (r.sexo is null or r.sexo = p_sexo)
    and p_edad_meses >= coalesce(r.edad_min_meses, 0)
    and (r.edad_max_meses is null or p_edad_meses < r.edad_max_meses)
  -- La edad pesa más que el sexo: a un niño no se le aplica el rango "Hombres"
  -- sin edad si existe uno de niños para ambos sexos.
  order by coalesce(r.edad_max_meses, 2147483647) - coalesce(r.edad_min_meses, 0),
           (r.sexo is null),
           r.id desc
  limit 1
$$;
comment on function app.rango_aplicable(bigint, text, int) is 'Rango activo más específico: primero el tramo de edad más estrecho y, a igual tramo, el del sexo del paciente. Sin filas si ninguno aplica.';

create function app.paciente_de_estudio(p_estudio_id bigint, out paciente_id bigint, out sexo text, out edad_meses int)
language sql
stable
set search_path = ''
as $$
  select p.id, p.sexo, ed.anios * 12 + ed.meses
  from public.estudio e
  join public.orden o on o.id = e.orden_id
  join public.paciente p on p.id = o.paciente_id
  cross join lateral app.edad(p.fecha_nacimiento, o.fecha) ed
  where e.id = p_estudio_id
$$;
comment on function app.paciente_de_estudio(bigint) is 'Paciente del estudio, con su sexo y su edad en meses cumplidos en la fecha de la orden.';

-- -----------------------------------------------------------------------------
-- Resultados
-- -----------------------------------------------------------------------------
create table public.resultado_lab (
  id             bigint generated always as identity primary key,
  estudio_id     bigint not null
                 references public.estudio (id) on delete restrict,
  parametro_id   bigint not null
                 references public.parametro_lab (id) on delete restrict,
  valor          text
                 constraint resultado_lab_valor_valido check (btrim(valor) <> '' and length(valor) <= 500),
  valor_numerico numeric(14,4),
  nombre         text not null,
  unidad         text,
  rango_minimo   numeric(14,4),
  rango_maximo   numeric(14,4),
  rango_texto    text,
  fuera_rango    boolean,
  bandera        text
                 constraint resultado_lab_bandera_valida check (bandera in ('BAJO', 'ALTO', 'ANORMAL')),
  origen         text not null default 'MANUAL'
                 constraint resultado_lab_origen_valido check (origen in ('MANUAL', 'EQUIPO')),
  equipo         text
                 constraint resultado_lab_equipo_valido check (btrim(equipo) <> '' and length(equipo) <= 80),
  ingresado_por  uuid
                 references auth.users (id) on delete restrict,
  ingresado_at   timestamptz not null default now(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint resultado_lab_estudio_parametro_unico unique (estudio_id, parametro_id),
  constraint resultado_lab_equipo_segun_origen check ((origen = 'EQUIPO') = (equipo is not null)),
  constraint resultado_lab_bandera_coherente check ((bandera is not null) = coalesce(fuera_rango, false))
);
comment on table public.resultado_lab is 'Valor de un parámetro en un estudio. Solo se escribe con guardar_resultados() y el estudio EN_PROCESO; se lee con resultados_estudio(), que registra el acceso.';
comment on column public.resultado_lab.valor is 'Valor normalizado (decimal con punto). NULL = se borró el valor ingresado.';
comment on column public.resultado_lab.rango_texto is 'El rango usado (minimo, maximo, texto), el nombre del parámetro y la unidad quedan congelados: cambiar el catálogo no altera informes ya validados.';
comment on column public.resultado_lab.fuera_rango is 'Lo calcula app.tg_resultado_lab_calcular(). NULL = sin valor o sin rango aplicable.';
comment on column public.resultado_lab.origen is 'MANUAL | EQUIPO (RF-41). Con EQUIPO, equipo es obligatorio.';

create index resultado_lab_parametro_id_idx on public.resultado_lab (parametro_id);
create index resultado_lab_ingresado_por_idx on public.resultado_lab (ingresado_por) where ingresado_por is not null;

create trigger resultado_lab_set_updated_at
  before update on public.resultado_lab
  for each row execute function app.tg_set_updated_at();

create function app.tg_resultado_lab_calcular()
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

create trigger resultado_lab_calcular
  before insert or update on public.resultado_lab
  for each row execute function app.tg_resultado_lab_calcular();

-- -----------------------------------------------------------------------------
-- Ayuda común de las RPC: área del técnico, bloqueo y anulados
-- -----------------------------------------------------------------------------
create function app.exigir_area_estudio(p_estudio_id bigint)
returns void
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_area text;
begin
  select e.area into v_area from public.estudio e where e.id = p_estudio_id;
  if v_area is null then
    raise exception using errcode = 'P0002', hint = 'NO_ENCONTRADO',
      message = 'No se encontró el estudio.';
  end if;
  if app.rol_actual() = 'tecnico' and app.area_actual() is distinct from v_area then
    raise exception using errcode = '42501', hint = 'PERMISO_DENEGADO',
      message = 'No tiene permisos para realizar esta operación.';
  end if;
end;
$$;
comment on function app.exigir_area_estudio(bigint) is 'Rechaza (42501) a un técnico si el estudio no es de su área. Se llama después de app.exigir_rol().';

create function app.bloquear_estudio(p_estudio_id bigint)
returns public.estudio
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_estudio public.estudio;
begin
  -- Mismo orden que anular_orden: orden → estudio (sin deadlocks).
  perform 1 from public.orden o
  where o.id = (select e.orden_id from public.estudio e where e.id = p_estudio_id)
  for share;
  select e.* into v_estudio from public.estudio e where e.id = p_estudio_id for update;
  if v_estudio.estado = 'ANULADO' then
    raise exception using errcode = 'P0001', hint = 'ESTUDIO_ANULADO',
      message = 'El estudio está anulado y no se puede modificar.';
  end if;
  return v_estudio;
end;
$$;
comment on function app.bloquear_estudio(bigint) is 'Bloquea la orden (FOR SHARE) y el estudio (FOR UPDATE) y rechaza los anulados.';

-- -----------------------------------------------------------------------------
-- RPC cambiar_estado
-- -----------------------------------------------------------------------------
create function public.cambiar_estado(p_estudio_id bigint, p_estado text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_estado  text := upper(btrim(p_estado));
  v_estudio public.estudio;
begin
  perform app.exigir_rol('admin', 'recepcion', 'tecnico');
  -- Recepción solo entrega resultados.
  if v_estado is distinct from 'ENTREGADO' then
    perform app.exigir_rol('admin', 'tecnico');
  end if;
  perform app.exigir_area_estudio(p_estudio_id);

  if v_estado is null or v_estado not in ('EN_PROCESO', 'POR_VALIDAR', 'ENTREGADO') then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El estado indicado no es válido. Para completar un estudio, valídelo; para anularlo, anule la orden.';
  end if;

  v_estudio := app.bloquear_estudio(p_estudio_id);

  if v_estudio.estado = v_estado then
    raise exception using errcode = 'P0001', hint = 'TRANSICION_INVALIDA',
      message = 'El estudio ya está en ese estado. Actualice la lista.';
  end if;

  -- P-10: no se atiende sin el pago completo.
  if v_estudio.estado = 'PENDIENTE' and v_estado = 'EN_PROCESO' and not exists (
    select 1 from public.orden o where o.id = v_estudio.orden_id and o.estado_pago = 'PAGADO'
  ) then
    raise exception using errcode = 'P0001', hint = 'PAGO_PENDIENTE',
      message = 'La orden no está pagada. El paciente debe pagar en Recepción antes de iniciar el estudio.';
  end if;

  if v_estudio.estado = 'EN_PROCESO' and v_estado = 'POR_VALIDAR' then
    if exists (
      select 1 from public.parametro_lab p
      where p.servicio_id = v_estudio.servicio_id and p.activo and p.obligatorio
        and not exists (select 1 from public.resultado_lab r
                        where r.estudio_id = v_estudio.id and r.parametro_id = p.id and r.valor is not null)
    ) then
      raise exception using errcode = 'P0001', hint = 'RESULTADOS_INCOMPLETOS',
        message = 'Faltan resultados. Ingrese todos los parámetros obligatorios antes de enviar a validar.';
    end if;
    -- Con todos los parámetros opcionales, tampoco se firma un informe vacío.
    if exists (select 1 from public.parametro_lab p where p.servicio_id = v_estudio.servicio_id and p.activo)
       and not exists (select 1 from public.resultado_lab r where r.estudio_id = v_estudio.id and r.valor is not null) then
      raise exception using errcode = 'P0001', hint = 'RESULTADOS_INCOMPLETOS',
        message = 'Faltan resultados. Ingrese al menos un resultado antes de enviar a validar.';
    end if;
    -- Recalcula por si se corrigió el sexo o la fecha de nacimiento, o un rango.
    update public.resultado_lab r set valor = r.valor where r.estudio_id = v_estudio.id;
  end if;

  update public.estudio e set estado = v_estado where e.id = v_estudio.id returning e.* into v_estudio;

  return jsonb_build_object(
    'estudio_id', v_estudio.id,
    'estado', v_estudio.estado,
    'iniciado_at', v_estudio.iniciado_at,
    'entregado_at', v_estudio.entregado_at
  );
end;
$$;
comment on function public.cambiar_estado(bigint, text) is 'Cambia el estado de un estudio: EN_PROCESO (orden PAGADA, o devolver desde POR_VALIDAR), POR_VALIDAR (resultados obligatorios completos) o ENTREGADO. Roles: admin; técnico del área; recepción solo ENTREGADO. COMPLETADO va por validar_estudio y ANULADO por anular_orden.';

-- -----------------------------------------------------------------------------
-- RPC validar_estudio
-- -----------------------------------------------------------------------------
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

  update public.estudio e
  set estado = 'COMPLETADO', validado_at = now(), validado_por = auth.uid(),
      validado_nombre = v_nombre, validado_registro = v_registro
  where e.id = v_estudio.id
  returning e.* into v_estudio;

  return jsonb_build_object(
    'estudio_id', v_estudio.id,
    'estado', v_estudio.estado,
    'validado_at', v_estudio.validado_at,
    'validado_nombre', v_estudio.validado_nombre,
    'validado_registro', v_estudio.validado_registro
  );
end;
$$;
comment on function public.validar_estudio(bigint) is 'Firma un estudio POR_VALIDAR y lo pasa a COMPLETADO (P-17). Solo un técnico del área con registro profesional; puede ser quien ingresó los valores.';

-- -----------------------------------------------------------------------------
-- RPC guardar_resultados
-- -----------------------------------------------------------------------------
create function public.guardar_resultados(p_estudio_id bigint, p_resultados jsonb)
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

-- -----------------------------------------------------------------------------
-- RPC resultados_estudio (lectura clínica: registra el acceso)
-- -----------------------------------------------------------------------------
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

-- -----------------------------------------------------------------------------
-- Vistas de trabajo. security_invoker: se aplica la RLS de quien consulta (el
-- técnico solo ve su área). Nunca incluyen estudios ANULADOS.
-- -----------------------------------------------------------------------------
create view public.bandeja_estudio
with (security_invoker = true)
as
select
  e.id, e.orden_id, o.codigo as orden_codigo, o.fecha, o.estado_pago, t.codigo as turno,
  e.area, e.servicio_id, s.nombre as servicio,
  o.paciente_id, p.nombres as paciente_nombres, p.apellidos as paciente_apellidos,
  p.identificacion as paciente_identificacion, p.sexo as paciente_sexo, p.edad as paciente_edad,
  e.estado, e.tiempo_entrega, e.fecha_compromiso, e.iniciado_at, e.validado_at, e.created_at,
  (e.estado in ('PENDIENTE', 'EN_PROCESO', 'POR_VALIDAR') and e.fecha_compromiso < now()) as atrasado
from public.estudio e
join public.orden o on o.id = e.orden_id
join public.servicio s on s.id = e.servicio_id
join public.paciente_basico p on p.id = o.paciente_id
left join public.turno t on t.orden_id = e.orden_id and t.area = e.area
where e.estado in ('PENDIENTE', 'EN_PROCESO', 'POR_VALIDAR', 'COMPLETADO');
comment on view public.bandeja_estudio is 'Estudios por trabajar o por entregar (sin ANULADO ni ENTREGADO), con paciente, turno, pago y atrasado. Admin y recepción ven todo; el técnico, su área.';

create view public.estudio_atrasado
with (security_invoker = true)
as
select b.* from public.bandeja_estudio b where b.atrasado;
comment on view public.estudio_atrasado is 'Estudios sin completar cuya fecha_compromiso ya pasó (sin ANULADO).';

-- -----------------------------------------------------------------------------
-- Permisos, RLS y auditoría
-- -----------------------------------------------------------------------------
revoke execute on function
  app.tg_estudio_transicion(),
  app.tg_parametro_lab_validar(),
  app.tg_rango_referencia_validar(),
  app.tg_resultado_lab_calcular(),
  app.rango_aplicable(bigint, text, int),
  app.paciente_de_estudio(bigint),
  app.exigir_area_estudio(bigint),
  app.bloquear_estudio(bigint),
  public.cambiar_estado(bigint, text),
  public.validar_estudio(bigint),
  public.guardar_resultados(bigint, jsonb),
  public.resultados_estudio(bigint)
from public, anon, authenticated;
grant execute on function
  public.cambiar_estado(bigint, text),
  public.validar_estudio(bigint),
  public.guardar_resultados(bigint, jsonb),
  public.resultados_estudio(bigint)
to authenticated;

revoke all on public.parametro_lab, public.rango_referencia, public.resultado_lab,
  public.bandeja_estudio, public.estudio_atrasado from anon, authenticated;
grant select on public.parametro_lab, public.rango_referencia,
  public.bandeja_estudio, public.estudio_atrasado to authenticated;
grant insert (servicio_id, codigo, loinc, nombre, unidad, tipo, decimales, opciones, posicion, obligatorio, activo),
      update (loinc, nombre, unidad, decimales, opciones, posicion, obligatorio, activo)
  on public.parametro_lab to authenticated;
grant insert (parametro_id, sexo, edad_min_meses, edad_max_meses, minimo, maximo, valores_normales, texto, activo),
      update (sexo, edad_min_meses, edad_max_meses, minimo, maximo, valores_normales, texto, activo)
  on public.rango_referencia to authenticated;

alter table public.parametro_lab enable row level security;
alter table public.rango_referencia enable row level security;
-- Sin políticas ni permisos: los resultados solo se leen con resultados_estudio().
alter table public.resultado_lab enable row level security;

create policy parametro_lab_select on public.parametro_lab
  for select to authenticated using ((select app.rol_actual()) is not null);
create policy parametro_lab_insert_admin on public.parametro_lab
  for insert to authenticated with check ((select app.es_admin()));
create policy parametro_lab_update_admin on public.parametro_lab
  for update to authenticated using ((select app.es_admin())) with check ((select app.es_admin()));

create policy rango_referencia_select on public.rango_referencia
  for select to authenticated using ((select app.rol_actual()) is not null);
create policy rango_referencia_insert_admin on public.rango_referencia
  for insert to authenticated with check ((select app.es_admin()));
create policy rango_referencia_update_admin on public.rango_referencia
  for update to authenticated using ((select app.es_admin())) with check ((select app.es_admin()));

select app.habilitar_auditoria('public.parametro_lab');
select app.habilitar_auditoria('public.rango_referencia');
select app.habilitar_auditoria('public.resultado_lab');
