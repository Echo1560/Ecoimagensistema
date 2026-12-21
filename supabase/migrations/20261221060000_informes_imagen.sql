-- =============================================================================
-- TITA-253 — Informes de Ecografía, Rayos X y Dental con plantillas dentro del
--            sistema (recomendación #1).
--   * public.plantilla_informe: plantillas por área (ECO, RX, DEN), opcionalmente
--     asignadas a un servicio. Texto predefinido en secciones + conclusión.
--     Las edita el admin o el dueño sin tocar código. Set inicial incluido.
--   * public.informe_imagen: informe redactado de un estudio de imagen. Versión 1
--     = borrador que se firma con validar_estudio (misma firma del laboratorio);
--     versiones 2, 3... = correcciones con motivo. Lo firmado no se modifica.
--   * RPC guardar_informe_imagen, iniciar_correccion_informe,
--     firmar_correccion_informe, descartar_correccion_informe e
--     informe_imagen_estudio (lectura; registra el acceso).
--   * cambiar_estado: un estudio de imagen se envía a validar con archivo O con
--     informe redactado. validar_estudio firma también el borrador v1.
--   * El enlace de resultados del paciente (app.informe_lab_vigente) devuelve el
--     informe firmado de los estudios de imagen.
-- El informe sigue siendo opcional: un estudio puede completarse solo con archivo.
-- Reversión: supabase/rollbacks/20261221060000_informes_imagen.down.sql
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Estructura de secciones (compartida por plantillas e informes)
-- -----------------------------------------------------------------------------
create function app.secciones_validas(p_secciones jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when jsonb_typeof(p_secciones) is distinct from 'array' then false
    when jsonb_array_length(p_secciones) not between 1 and 30 then false
    else not exists (
      select 1 from jsonb_array_elements(p_secciones) s
      where jsonb_typeof(s) is distinct from 'object'
        or jsonb_typeof(s -> 'titulo') is distinct from 'string'
        or btrim(s ->> 'titulo') = '' or length(s ->> 'titulo') > 120
        or jsonb_typeof(s -> 'texto') is distinct from 'string'
        or length(s ->> 'texto') > 4000
    )
  end
$$;
comment on function app.secciones_validas(jsonb) is 'true si es una lista de 1 a 30 secciones {titulo, texto}: título de hasta 120 caracteres y texto de hasta 4000.';

-- -----------------------------------------------------------------------------
-- Plantillas
-- -----------------------------------------------------------------------------
create table public.plantilla_informe (
  id          bigint generated always as identity primary key,
  area        text not null
              references public.area (codigo) on delete restrict
              constraint plantilla_informe_area_imagen check (area in ('ECO', 'RX', 'DEN')),
  servicio_id bigint
              references public.servicio (id) on delete restrict,
  nombre      text not null
              constraint plantilla_informe_nombre_valido check (btrim(nombre) <> '' and length(nombre) <= 80),
  titulo      text not null
              constraint plantilla_informe_titulo_valido check (btrim(titulo) <> '' and length(titulo) <= 150),
  secciones   jsonb not null
              constraint plantilla_informe_secciones_validas check (app.secciones_validas(secciones)),
  conclusion  text not null default ''
              constraint plantilla_informe_conclusion_valida check (length(conclusion) <= 4000),
  activo      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint plantilla_informe_area_nombre_unico unique (area, nombre)
);
comment on table public.plantilla_informe is 'Plantillas de informe de Ecografía, Rayos X y Dental. Las edita admin o dueño. No se borran: se desactivan.';
comment on column public.plantilla_informe.servicio_id is 'Servicio al que se ofrece. NULL = todos los servicios del área.';
comment on column public.plantilla_informe.secciones is 'Lista [{titulo, texto}]. El texto es el predefinido; los campos por rellenar se marcan con ___.';
comment on column public.plantilla_informe.conclusion is 'Texto predefinido de la conclusión (puede quedar vacío).';

create index plantilla_informe_servicio_id_idx on public.plantilla_informe (servicio_id) where servicio_id is not null;
create index plantilla_informe_area_idx on public.plantilla_informe (area) where activo;

create trigger plantilla_informe_set_updated_at
  before update on public.plantilla_informe
  for each row execute function app.tg_set_updated_at();
create trigger plantilla_informe_exigir_rol
  before insert or update on public.plantilla_informe
  for each statement execute function app.tg_exigir_rol('admin');

create function app.tg_plantilla_informe_validar()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.area is distinct from old.area then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'No se puede cambiar el área de una plantilla. Desactívela y cree otra.';
  end if;
  if new.servicio_id is not null and not exists (
    select 1 from public.servicio s where s.id = new.servicio_id and s.area = new.area
  ) then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El servicio elegido no pertenece al área de la plantilla.';
  end if;
  return new;
end;
$$;
comment on function app.tg_plantilla_informe_validar() is 'Trigger de plantilla_informe: el área no cambia y el servicio debe ser de la misma área.';

create trigger plantilla_informe_validar
  before insert or update on public.plantilla_informe
  for each row execute function app.tg_plantilla_informe_validar();

-- -----------------------------------------------------------------------------
-- Informes redactados
-- -----------------------------------------------------------------------------
create table public.informe_imagen (
  id               bigint generated always as identity primary key,
  estudio_id       bigint not null
                   references public.estudio (id) on delete restrict,
  version          integer not null
                   constraint informe_imagen_version_valida check (version >= 1),
  plantilla_id     bigint
                   references public.plantilla_informe (id) on delete restrict,
  plantilla_nombre text,
  titulo           text not null
                   constraint informe_imagen_titulo_valido check (btrim(titulo) <> '' and length(titulo) <= 150),
  secciones        jsonb not null
                   constraint informe_imagen_secciones_validas check (app.secciones_validas(secciones)),
  conclusion       text not null default ''
                   constraint informe_imagen_conclusion_valida check (length(conclusion) <= 4000),
  motivo           text
                   constraint informe_imagen_motivo_valido check (btrim(motivo) <> '' and length(motivo) <= 300),
  estado           text not null default 'BORRADOR'
                   constraint informe_imagen_estado_valido check (estado in ('BORRADOR', 'FIRMADO', 'DESCARTADO')),
  creado_por       uuid not null
                   references auth.users (id) on delete restrict,
  firmado_at       timestamptz,
  firmado_por      uuid
                   references auth.users (id) on delete restrict,
  firmado_nombre   text,
  firmado_registro text,
  descartado_at    timestamptz,
  descartado_por   uuid
                   references auth.users (id) on delete restrict,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint informe_imagen_estudio_version_unico unique (estudio_id, version),
  constraint informe_imagen_motivo_segun_version check ((version > 1) = (motivo is not null)),
  constraint informe_imagen_firma_segun_estado check (
    (estado = 'FIRMADO') = (num_nonnulls(firmado_at, firmado_por, firmado_nombre, firmado_registro) = 4)
    and num_nonnulls(firmado_at, firmado_por, firmado_nombre, firmado_registro) in (0, 4)
  ),
  constraint informe_imagen_descarte_segun_estado check (
    (estado = 'DESCARTADO') = (num_nonnulls(descartado_at, descartado_por) = 2)
    and num_nonnulls(descartado_at, descartado_por) in (0, 2)
  )
);
comment on table public.informe_imagen is 'Informe redactado en el sistema de un estudio de ECO, RX o DEN. Versión 1 = informe original (se firma con validar_estudio); 2, 3... = correcciones con motivo. Solo se escribe y se lee con las RPC.';
comment on column public.informe_imagen.plantilla_nombre is 'Nombre de la plantilla de origen, congelado.';
comment on column public.informe_imagen.estado is 'BORRADOR (editable) | FIRMADO (inmutable) | DESCARTADO (corrección abandonada; su número de versión no se reutiliza).';

-- Un solo borrador por estudio.
create unique index informe_imagen_borrador_unico_idx on public.informe_imagen (estudio_id) where estado = 'BORRADOR';
create index informe_imagen_plantilla_id_idx on public.informe_imagen (plantilla_id) where plantilla_id is not null;
create index informe_imagen_creado_por_idx on public.informe_imagen (creado_por);
create index informe_imagen_firmado_por_idx on public.informe_imagen (firmado_por) where firmado_por is not null;
create index informe_imagen_descartado_por_idx on public.informe_imagen (descartado_por) where descartado_por is not null;

create trigger informe_imagen_set_updated_at
  before update on public.informe_imagen
  for each row execute function app.tg_set_updated_at();

create function app.tg_informe_imagen_validar()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_estudio public.estudio;
begin
  select e.* into v_estudio from public.estudio e where e.id = new.estudio_id;
  if v_estudio.area is null or v_estudio.area = 'LAB' then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Los informes redactados son de Ecografía, Rayos X y Dental.';
  end if;

  if tg_op = 'INSERT' then
    if new.estado <> 'BORRADOR' then
      raise exception using errcode = 'P0001', hint = 'ESTADO_INVALIDO',
        message = 'Un informe nace como borrador.';
    end if;
  else
    if old.estado <> 'BORRADOR'
       or (new.estudio_id, new.version, new.motivo, new.creado_por, new.created_at)
          is distinct from (old.estudio_id, old.version, old.motivo, old.creado_por, old.created_at) then
      raise exception using errcode = 'P0001', hint = 'ESTADO_INVALIDO',
        message = 'Un informe firmado o descartado no se puede modificar.';
    end if;
    if new.estado <> 'BORRADOR' and (new.titulo, new.secciones, new.conclusion, new.plantilla_id)
       is distinct from (old.titulo, old.secciones, old.conclusion, old.plantilla_id) then
      raise exception using errcode = 'P0001', hint = 'ESTADO_INVALIDO',
        message = 'El contenido no puede cambiar al firmar o descartar.';
    end if;
  end if;
  return new;
end;
$$;
comment on function app.tg_informe_imagen_validar() is 'Trigger de informe_imagen (cualquier rol): solo áreas de imagen; nace como borrador; firmado o descartado no se modifica, y al firmar el contenido no cambia.';

create trigger informe_imagen_validar
  before insert or update on public.informe_imagen
  for each row execute function app.tg_informe_imagen_validar();

-- -----------------------------------------------------------------------------
-- Ayudas internas
-- -----------------------------------------------------------------------------
create function app.informe_imagen_json(p public.informe_imagen)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p.id,
    'version', p.version,
    'estado', p.estado,
    'plantilla_id', p.plantilla_id,
    'plantilla_nombre', p.plantilla_nombre,
    'titulo', p.titulo,
    'secciones', p.secciones,
    'conclusion', p.conclusion,
    'motivo_correccion', p.motivo,
    'validado_at', p.firmado_at,
    'validado_nombre', p.firmado_nombre,
    'validado_registro', p.firmado_registro,
    'updated_at', p.updated_at
  )
$$;
comment on function app.informe_imagen_json(public.informe_imagen) is 'Representación JSON de un informe de imagen (la firma sale como validado_*, igual que en laboratorio).';

create function app.exigir_informe_editable(p_estudio public.estudio)
returns public.informe_imagen
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_borrador public.informe_imagen;
begin
  if p_estudio.area = 'LAB' then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Los informes redactados son de Ecografía, Rayos X y Dental.';
  end if;
  select i.* into v_borrador from public.informe_imagen i where i.estudio_id = p_estudio.id and i.estado = 'BORRADOR';
  return v_borrador;
end;
$$;
comment on function app.exigir_informe_editable(public.estudio) is 'Rechaza (22023) los estudios de laboratorio y devuelve el borrador del estudio, si lo hay. Se llama después de app.bloquear_estudio().';

-- -----------------------------------------------------------------------------
-- RPC guardar_informe_imagen
-- -----------------------------------------------------------------------------
create function public.guardar_informe_imagen(
  p_estudio_id bigint,
  p_plantilla_id bigint,
  p_titulo text,
  p_secciones jsonb,
  p_conclusion text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_estudio   public.estudio;
  v_borrador  public.informe_imagen;
  v_plantilla public.plantilla_informe;
  v_titulo    text := btrim(p_titulo);
  v_nombre    text;
begin
  perform app.exigir_rol('admin', 'tecnico');
  perform app.exigir_area_estudio(p_estudio_id);

  if coalesce(v_titulo, '') = '' or length(v_titulo) > 150
     or not app.secciones_validas(p_secciones) or length(coalesce(p_conclusion, '')) > 4000 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El informe no es válido: ponga un título (hasta 150 caracteres), de 1 a 30 secciones con título y una conclusión de hasta 4000 caracteres.';
  end if;

  v_estudio := app.bloquear_estudio(p_estudio_id);
  v_borrador := app.exigir_informe_editable(v_estudio);

  if p_plantilla_id is not null then
    select t.* into v_plantilla from public.plantilla_informe t where t.id = p_plantilla_id and t.area = v_estudio.area;
    if v_plantilla.id is null then
      raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
        message = 'La plantilla elegida no corresponde al área del estudio.';
    end if;
    v_nombre := v_plantilla.nombre;
  end if;

  if v_borrador.id is not null then
    if v_borrador.version = 1 and v_estudio.estado <> 'EN_PROCESO' then
      raise exception using errcode = 'P0001', hint = 'RESULTADOS_NO_EDITABLES',
        message = 'Solo se puede redactar el informe de un estudio en proceso. Devuélvalo a en proceso para editarlo.';
    end if;
    update public.informe_imagen i
    set plantilla_id = p_plantilla_id, plantilla_nombre = v_nombre, titulo = v_titulo,
        secciones = p_secciones, conclusion = coalesce(p_conclusion, '')
    where i.id = v_borrador.id
    returning i.* into v_borrador;
  elsif v_estudio.estado = 'EN_PROCESO'
        and not exists (select 1 from public.informe_imagen i where i.estudio_id = v_estudio.id) then
    insert into public.informe_imagen (estudio_id, version, plantilla_id, plantilla_nombre, titulo, secciones, conclusion, creado_por)
    values (v_estudio.id, 1, p_plantilla_id, v_nombre, v_titulo, p_secciones, coalesce(p_conclusion, ''), auth.uid())
    returning * into v_borrador;
  else
    raise exception using errcode = 'P0001', hint = 'RESULTADOS_NO_EDITABLES',
      message = 'Solo se puede redactar el informe de un estudio en proceso, o editar una corrección en curso.';
  end if;

  return app.informe_imagen_json(v_borrador);
end;
$$;
comment on function public.guardar_informe_imagen(bigint, bigint, text, jsonb, text) is 'Guarda el borrador del informe de un estudio de ECO, RX o DEN: crea la versión 1 (estudio EN_PROCESO) o edita el borrador en curso (también el de una corrección). p_secciones: [{titulo, texto}]. Roles: admin, dueño y técnico del área.';

-- -----------------------------------------------------------------------------
-- RPC iniciar_correccion_informe / firmar_correccion_informe / descartar_correccion_informe
-- -----------------------------------------------------------------------------
create function public.iniciar_correccion_informe(p_estudio_id bigint, p_motivo text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_estudio  public.estudio;
  v_vigente  public.informe_imagen;
  v_nuevo    public.informe_imagen;
  v_motivo   text := btrim(p_motivo);
begin
  perform app.exigir_firmante(p_estudio_id);

  if coalesce(v_motivo, '') = '' or length(v_motivo) > 300 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Ingrese el motivo de la corrección (hasta 300 caracteres).';
  end if;

  v_estudio := app.bloquear_estudio(p_estudio_id);
  v_nuevo := app.exigir_informe_editable(v_estudio);
  if v_nuevo.id is not null then
    raise exception using errcode = 'P0001', hint = 'ESTADO_INVALIDO',
      message = 'Este informe ya tiene una corrección en curso. Fírmela o descártela antes de iniciar otra.';
  end if;
  if v_estudio.estado not in ('COMPLETADO', 'ENTREGADO') then
    raise exception using errcode = 'P0001', hint = 'ESTADO_INVALIDO',
      message = 'Solo se puede corregir un informe ya firmado.';
  end if;

  select i.* into v_vigente from public.informe_imagen i
  where i.estudio_id = v_estudio.id and i.estado = 'FIRMADO' order by i.version desc limit 1;
  if v_vigente.id is null then
    raise exception using errcode = 'P0001', hint = 'ESTADO_INVALIDO',
      message = 'Este estudio no tiene un informe redactado en el sistema para corregir.';
  end if;

  insert into public.informe_imagen (estudio_id, version, plantilla_id, plantilla_nombre, titulo, secciones, conclusion, motivo, creado_por)
  values (
    v_estudio.id,
    (select max(i.version) + 1 from public.informe_imagen i where i.estudio_id = v_estudio.id),
    v_vigente.plantilla_id, v_vigente.plantilla_nombre, v_vigente.titulo, v_vigente.secciones, v_vigente.conclusion,
    v_motivo, auth.uid()
  )
  returning * into v_nuevo;

  return app.informe_imagen_json(v_nuevo);
end;
$$;
comment on function public.iniciar_correccion_informe(bigint, text) is 'Abre un borrador de corrección (versión 2, 3...) del informe de imagen firmado, con una copia de la versión vigente. Motivo obligatorio. Solo un técnico del área con registro profesional.';

create function public.firmar_correccion_informe(p_estudio_id bigint)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_firmante record;
  v_estudio  public.estudio;
  v_borrador public.informe_imagen;
begin
  select * into v_firmante from app.exigir_firmante(p_estudio_id);
  v_estudio := app.bloquear_estudio(p_estudio_id);
  v_borrador := app.exigir_informe_editable(v_estudio);
  if v_borrador.id is null or v_borrador.version = 1 then
    raise exception using errcode = 'P0001', hint = 'ESTADO_INVALIDO',
      message = 'Este informe no tiene una corrección en curso. Actualice la pantalla.';
  end if;
  if btrim(v_borrador.conclusion) = '' then
    raise exception using errcode = 'P0001', hint = 'INFORME_INCOMPLETO',
      message = 'Falta la conclusión del informe. Escríbala antes de firmar.';
  end if;

  update public.informe_imagen i
  set estado = 'FIRMADO', firmado_at = now(), firmado_por = auth.uid(),
      firmado_nombre = v_firmante.nombre, firmado_registro = v_firmante.registro
  where i.id = v_borrador.id
  returning i.* into v_borrador;

  return app.informe_imagen_json(v_borrador);
end;
$$;
comment on function public.firmar_correccion_informe(bigint) is 'Firma la corrección en borrador: pasa a ser la versión vigente y la anterior queda en el historial. Solo un técnico del área con registro profesional; la conclusión es obligatoria.';

create function public.descartar_correccion_informe(p_estudio_id bigint)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_estudio  public.estudio;
  v_borrador public.informe_imagen;
begin
  perform app.exigir_rol('admin', 'tecnico');
  perform app.exigir_area_estudio(p_estudio_id);
  v_estudio := app.bloquear_estudio(p_estudio_id);
  v_borrador := app.exigir_informe_editable(v_estudio);
  if v_borrador.id is null or v_borrador.version = 1 then
    raise exception using errcode = 'P0001', hint = 'ESTADO_INVALIDO',
      message = 'Este informe no tiene una corrección en curso. Actualice la pantalla.';
  end if;

  update public.informe_imagen i
  set estado = 'DESCARTADO', descartado_at = now(), descartado_por = auth.uid()
  where i.id = v_borrador.id;

  return jsonb_build_object('estudio_id', v_estudio.id, 'version', v_borrador.version, 'descartada', true);
end;
$$;
comment on function public.descartar_correccion_informe(bigint) is 'Descarta la corrección en borrador; la versión firmada vigente no cambia. Roles: admin, dueño y técnico del área.';

-- -----------------------------------------------------------------------------
-- RPC informe_imagen_estudio (lectura clínica: registra el acceso)
-- -----------------------------------------------------------------------------
create function public.informe_imagen_estudio(p_estudio_id bigint, p_version int default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_estudio  public.estudio;
  v_paciente record;
  v_firmado  public.informe_imagen;
  v_borrador public.informe_imagen;
begin
  perform app.exigir_rol('admin', 'recepcion', 'tecnico');
  perform app.exigir_area_estudio(p_estudio_id);

  select e.* into v_estudio from public.estudio e where e.id = p_estudio_id;
  if app.rol_actual() = 'recepcion' and v_estudio.estado not in ('COMPLETADO', 'ENTREGADO') then
    raise exception using errcode = 'P0001', hint = 'RESULTADOS_NO_DISPONIBLES',
      message = 'Los resultados de este estudio no están disponibles para Recepción.';
  end if;

  select i.* into v_firmado from public.informe_imagen i
  where i.estudio_id = v_estudio.id and i.estado = 'FIRMADO'
    and (p_version is null or i.version = p_version)
  order by i.version desc limit 1;
  if app.rol_actual() <> 'recepcion' then
    select i.* into v_borrador from public.informe_imagen i where i.estudio_id = v_estudio.id and i.estado = 'BORRADOR';
  end if;

  select * into v_paciente from app.paciente_de_estudio(p_estudio_id);
  perform app.registrar_acceso(v_paciente.paciente_id, 'informe:' || p_estudio_id);

  return jsonb_build_object(
    'estudio_id', v_estudio.id,
    'estado', v_estudio.estado,
    'informe', case when v_firmado.id is null then null else app.informe_imagen_json(v_firmado) end,
    'borrador', case when v_borrador.id is null then null else app.informe_imagen_json(v_borrador) end,
    'versiones', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'version', i.version, 'motivo_correccion', i.motivo, 'validado_at', i.firmado_at,
        'validado_nombre', i.firmado_nombre, 'validado_registro', i.firmado_registro
      ) order by i.version desc), '[]'::jsonb)
      from public.informe_imagen i where i.estudio_id = v_estudio.id and i.estado = 'FIRMADO'
    )
  );
end;
$$;
comment on function public.informe_imagen_estudio(bigint, int) is 'Informe redactado de un estudio de imagen: {informe (firmado: el vigente o la versión pedida), borrador (no para Recepción), versiones[]}. Registra el acceso (informe:<estudio_id>). Roles: admin, dueño; técnico del área; recepción solo si el estudio está COMPLETADO o ENTREGADO.';

-- -----------------------------------------------------------------------------
-- cambiar_estado: archivo O informe redactado para enviar a validar
-- -----------------------------------------------------------------------------
create or replace function public.cambiar_estado(p_estudio_id bigint, p_estado text)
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
    -- TITA-203 / TITA-253: un estudio de imagen (ECO, RX, DEN) no se envía a
    -- validar sin al menos un archivo o un informe redactado con conclusión.
    if v_estudio.area <> 'LAB'
       and not exists (select 1 from public.archivo_estudio a where a.estudio_id = v_estudio.id)
       and not exists (
         select 1 from public.informe_imagen i
         where i.estudio_id = v_estudio.id and i.estado = 'BORRADOR' and i.version = 1 and btrim(i.conclusion) <> ''
       ) then
      raise exception using errcode = 'P0001', hint = 'ARCHIVOS_FALTANTES',
        message = 'Faltan archivos. Cargue un archivo, o redacte el informe con su conclusión, antes de enviar a validar.';
    end if;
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
comment on function public.cambiar_estado(bigint, text) is 'Cambia el estado de un estudio: EN_PROCESO (orden PAGADA, o devolver desde POR_VALIDAR), POR_VALIDAR (LAB: resultados obligatorios completos; ECO, RX y DEN: al menos un archivo o un informe redactado con conclusión) o ENTREGADO. Roles: admin; técnico del área; recepción solo ENTREGADO. COMPLETADO va por validar_estudio y ANULADO por anular_orden.';

-- -----------------------------------------------------------------------------
-- validar_estudio: firma también el borrador (versión 1) del informe de imagen
-- -----------------------------------------------------------------------------
create or replace function public.validar_estudio(p_estudio_id bigint)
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

-- -----------------------------------------------------------------------------
-- Enlace de resultados del paciente: informe firmado de los estudios de imagen
-- -----------------------------------------------------------------------------
create or replace function app.informe_lab_vigente(p_estudio_id bigint)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_estudio    public.estudio;
  v_correccion public.correccion_informe;
  v_imagen     public.informe_imagen;
  v_parametros jsonb;
begin
  select e.* into v_estudio from public.estudio e where e.id = p_estudio_id;
  if v_estudio.estado not in ('COMPLETADO', 'ENTREGADO') or v_estudio.validado_at is null then
    return null;
  end if;

  if v_estudio.area <> 'LAB' then
    select i.* into v_imagen from public.informe_imagen i
    where i.estudio_id = v_estudio.id and i.estado = 'FIRMADO' order by i.version desc limit 1;
    if v_imagen.id is null then
      return null;
    end if;
    return (
      select app.informe_imagen_json(v_imagen) || jsonb_build_object(
        'tipo', 'IMAGEN',
        'estudio_id', v_estudio.id,
        'servicio', s.nombre,
        'orden', o.codigo,
        'paciente', jsonb_build_object(
          'nombre', p.apellidos || ' ' || p.nombres,
          'identificacion', p.identificacion,
          'sexo', case p.sexo when 'F' then 'Femenino' when 'M' then 'Masculino' else p.sexo end,
          'edad', public.edad(p)))
      from public.orden o
      join public.paciente p on p.id = o.paciente_id
      join public.servicio s on s.id = v_estudio.servicio_id
      where o.id = v_estudio.orden_id);
  end if;

  select c.* into v_correccion from public.correccion_informe c where c.id = app.correccion_vigente(p_estudio_id);

  select jsonb_agg(jsonb_build_object(
           'codigo', p.codigo,
           'nombre', r.nombre,
           'tipo', p.tipo,
           'unidad', r.unidad,
           'rango_minimo', r.rango_minimo,
           'rango_maximo', r.rango_maximo,
           'rango_texto', r.rango_texto,
           'valor', r.valor,
           'fuera_rango', r.fuera_rango,
           'bandera', r.bandera
         ) order by p.posicion, p.id)
  into v_parametros
  from public.resultado_lab r
  join public.parametro_lab p on p.id = r.parametro_id
  where r.estudio_id = p_estudio_id
    and r.correccion_id is not distinct from v_correccion.id
    and r.valor is not null;
  if v_parametros is null then
    return null;
  end if;

  return (
    select jsonb_build_object(
      'estudio_id', v_estudio.id,
      'version', coalesce(v_correccion.version, 1),
      'motivo_correccion', v_correccion.motivo,
      'validado_at', coalesce(v_correccion.firmado_at, v_estudio.validado_at),
      'validado_nombre', coalesce(v_correccion.firmado_nombre, v_estudio.validado_nombre),
      'validado_registro', case when v_correccion.id is null then v_estudio.validado_registro
                                else v_correccion.firmado_registro end,
      'servicio', s.nombre,
      'orden', o.codigo,
      'paciente', jsonb_build_object(
        'nombre', p.apellidos || ' ' || p.nombres,
        'identificacion', p.identificacion,
        'sexo', case p.sexo when 'F' then 'Femenino' when 'M' then 'Masculino' else p.sexo end,
        'edad', public.edad(p)),
      'parametros', v_parametros)
    from public.orden o
    join public.paciente p on p.id = o.paciente_id
    join public.servicio s on s.id = v_estudio.servicio_id
    where o.id = v_estudio.orden_id);
end;
$$;
comment on function app.informe_lab_vigente(bigint) is 'Informe firmado vigente de un estudio COMPLETADO o ENTREGADO: laboratorio (parámetros con valor) o imagen (tipo IMAGEN: título, secciones, conclusión). NULL si no hay. Lo usa descargar_resultado.';

-- -----------------------------------------------------------------------------
-- Historial del paciente: tiene_informe (informe redactado y firmado de imagen)
-- -----------------------------------------------------------------------------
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
            'tiene_informe', (e.area <> 'LAB' and exists (
                               select 1 from public.informe_imagen i where i.estudio_id = e.id and i.estado = 'FIRMADO')),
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
comment on function public.historial_paciente(bigint, text, date, date) is 'Historial clínico del paciente: órdenes (más recientes primero, incluidas las anuladas) con sus estudios {id, servicio, area, estado, fecha_compromiso, iniciado_at, validado_at, validado_nombre, entregado_at, tiene_resultados, tiene_informe, archivos[]}. Filtros opcionales por área y por fecha de la orden. Registra el acceso (recurso historial). Roles: admin, dueño, recepción; el técnico solo ve los estudios de su área. tiene_resultados: informe de laboratorio firmado; tiene_informe: informe redactado y firmado de un estudio de imagen.';

-- -----------------------------------------------------------------------------
-- Plantillas iniciales (datos de referencia; el dueño las ajusta en Gestión)
-- -----------------------------------------------------------------------------
create function pg_temp.sec(variadic p_pares text[])
returns jsonb
language sql
as $$
  select jsonb_agg(jsonb_build_object('titulo', p_pares[i], 'texto', p_pares[i + 1]) order by i)
  from generate_series(1, cardinality(p_pares), 2) i
$$;

insert into public.plantilla_informe (area, nombre, titulo, secciones, conclusion) values
  ('ECO', 'Abdomen completo', 'Ecografía abdominal completa', pg_temp.sec(
    'Hígado', 'De tamaño y ecogenicidad normales, bordes regulares. Sin lesiones focales. Vía biliar intrahepática no dilatada.',
    'Vesícula y vía biliar', 'Vesícula de paredes finas, sin litiasis. Colédoco de ___ mm.',
    'Páncreas', 'Visible en la porción explorada, de tamaño y ecogenicidad normales.',
    'Bazo', 'De tamaño normal (___ mm), ecogenicidad homogénea.',
    'Riñones', 'De tamaño, forma y ecogenicidad normales. Sin dilatación del sistema pielocalicial ni litiasis.',
    'Aorta y retroperitoneo', 'Aorta abdominal de calibre normal. Sin adenopatías evidentes.',
    'Vejiga', 'De paredes finas, contenido anecoico.'),
   'Estudio ecográfico abdominal sin alteraciones significativas.'),
  ('ECO', 'Pélvica', 'Ecografía pélvica', pg_temp.sec(
    'Vejiga', 'Replecionada, paredes finas, contenido anecoico.',
    'Útero', 'En ___ versoflexión, de ___ x ___ x ___ mm. Miometrio homogéneo. Endometrio de ___ mm.',
    'Ovario derecho', 'De ___ x ___ mm, de aspecto normal.',
    'Ovario izquierdo', 'De ___ x ___ mm, de aspecto normal.',
    'Fondo de saco', 'Libre.'),
   'Estudio ecográfico pélvico sin alteraciones significativas.'),
  ('ECO', 'Obstétrica 1.er trimestre', 'Ecografía obstétrica del primer trimestre', pg_temp.sec(
    'Saco gestacional', 'Intrauterino, único, de implantación ___.',
    'Embrión', 'Longitud cráneo-caudal de ___ mm. Actividad cardíaca presente, ___ latidos por minuto.',
    'Edad gestacional', '___ semanas ___ días por biometría. Fecha probable de parto: ___.',
    'Anexos', 'Ovarios de aspecto normal. Sin líquido libre en fondo de saco.'),
   'Gestación única intrauterina de ___ semanas, con embrión vivo.'),
  ('ECO', 'Obstétrica 2.º-3.er trimestre', 'Ecografía obstétrica del segundo y tercer trimestre', pg_temp.sec(
    'Presentación y situación', 'Feto único, en situación ___ y presentación ___.',
    'Biometría', 'DBP ___ mm, CC ___ mm, CA ___ mm, LF ___ mm. Peso fetal estimado ___ g.',
    'Actividad fetal', 'Frecuencia cardíaca de ___ latidos por minuto. Movimientos fetales presentes.',
    'Placenta', 'De localización ___, grado ___. Sin signos de desprendimiento.',
    'Líquido amniótico', 'Cantidad ___ (ILA ___ cm).',
    'Edad gestacional', '___ semanas ___ días por biometría. Fecha probable de parto: ___.'),
   'Gestación única de ___ semanas, feto vivo, biometría acorde a la edad gestacional.'),
  ('ECO', 'Tiroides', 'Ecografía de tiroides', pg_temp.sec(
    'Lóbulo derecho', 'De ___ x ___ x ___ mm. Ecoestructura homogénea.',
    'Lóbulo izquierdo', 'De ___ x ___ x ___ mm. Ecoestructura homogénea.',
    'Istmo', 'De ___ mm de espesor.',
    'Nódulos', 'No se identifican nódulos.',
    'Ganglios cervicales', 'Sin adenopatías de aspecto patológico.'),
   'Glándula tiroides de tamaño y ecoestructura normales.'),
  ('ECO', 'Mamas', 'Ecografía mamaria', pg_temp.sec(
    'Mama derecha', 'Tejido glandular y graso de ecoestructura conservada. Sin masas sólidas ni quistes.',
    'Mama izquierda', 'Tejido glandular y graso de ecoestructura conservada. Sin masas sólidas ni quistes.',
    'Axilas', 'Sin adenopatías de aspecto patológico.'),
   'Estudio ecográfico mamario sin alteraciones significativas.'),
  ('ECO', 'Renal y vías urinarias', 'Ecografía renal y de vías urinarias', pg_temp.sec(
    'Riñón derecho', 'De ___ mm, parénquima de grosor y ecogenicidad normales. Sin dilatación ni litiasis.',
    'Riñón izquierdo', 'De ___ mm, parénquima de grosor y ecogenicidad normales. Sin dilatación ni litiasis.',
    'Vejiga', 'Paredes finas, contenido anecoico. Volumen posmiccional ___ ml.',
    'Próstata', 'Volumen de ___ ml (solo en pacientes masculinos).'),
   'Estudio ecográfico renal y de vías urinarias sin alteraciones significativas.'),
  ('ECO', 'Partes blandas', 'Ecografía de partes blandas', pg_temp.sec(
    'Región explorada', '___',
    'Hallazgos', 'Planos cutáneo y subcutáneo conservados. Sin colecciones ni masas.'),
   'Sin hallazgos ecográficos significativos en la región explorada.'),
  ('RX', 'Tórax PA', 'Radiografía de tórax PA', pg_temp.sec(
    'Técnica', 'Proyección posteroanterior, inspiración adecuada.',
    'Parénquima pulmonar', 'Campos pulmonares bien ventilados, sin consolidaciones ni nódulos.',
    'Silueta cardiomediastínica', 'De tamaño y morfología normales.',
    'Pleura y senos costofrénicos', 'Senos costofrénicos libres.',
    'Estructuras óseas', 'Sin lesiones óseas evidentes.'),
   'Radiografía de tórax sin alteraciones significativas.'),
  ('RX', 'Columna cervical', 'Radiografía de columna cervical', pg_temp.sec(
    'Alineación', 'Conservada la lordosis fisiológica.',
    'Cuerpos vertebrales y discos', 'Sin fracturas. Espacios discales conservados.',
    'Partes blandas', 'Sin alteraciones.'),
   'Columna cervical sin alteraciones radiográficas significativas.'),
  ('RX', 'Columna dorsal', 'Radiografía de columna dorsal', pg_temp.sec(
    'Alineación', 'Cifosis fisiológica conservada.',
    'Cuerpos vertebrales y discos', 'Sin fracturas. Espacios discales conservados.',
    'Partes blandas', 'Sin alteraciones.'),
   'Columna dorsal sin alteraciones radiográficas significativas.'),
  ('RX', 'Columna lumbar', 'Radiografía de columna lumbar', pg_temp.sec(
    'Alineación', 'Conservada la lordosis lumbar.',
    'Cuerpos vertebrales y discos', 'Sin fracturas. Espacios discales conservados.',
    'Articulaciones sacroilíacas', 'Sin alteraciones.',
    'Partes blandas', 'Sin alteraciones.'),
   'Columna lumbar sin alteraciones radiográficas significativas.'),
  ('RX', 'Extremidades', 'Radiografía de extremidad', pg_temp.sec(
    'Región estudiada', '___ (proyecciones ___).',
    'Hallazgos óseos', 'Sin fracturas ni lesiones líticas o blásticas.',
    'Articulaciones', 'Interlínea articular conservada.',
    'Partes blandas', 'Sin alteraciones.'),
   'Sin hallazgos radiográficos significativos.'),
  ('DEN', 'Periapical', 'Radiografía periapical', pg_temp.sec(
    'Pieza dental', 'Pieza ___.',
    'Corona y raíz', 'Sin imágenes radiolúcidas compatibles con caries. Raíz de longitud y forma normales.',
    'Periápice', 'Espacio del ligamento periodontal conservado. Sin lesión periapical.',
    'Hueso alveolar', 'Altura de la cresta ósea conservada.'),
   'Sin hallazgos radiográficos significativos en la pieza estudiada.'),
  ('DEN', 'Panorámica', 'Radiografía panorámica dental', pg_temp.sec(
    'Piezas dentales', 'Presentes ___ piezas. Ausentes: ___.',
    'Hueso alveolar', 'Altura de la cresta ósea conservada.',
    'Senos maxilares', 'Neumatizados, sin velamientos.',
    'Articulaciones temporomandibulares', 'Cóndilos simétricos, sin alteraciones evidentes.',
    'Terceros molares', '___.'),
   'Estudio panorámico sin alteraciones significativas, salvo lo descrito.');

-- -----------------------------------------------------------------------------
-- Permisos, RLS y auditoría
-- -----------------------------------------------------------------------------
revoke execute on function
  app.tg_plantilla_informe_validar(),
  app.tg_informe_imagen_validar(),
  app.informe_imagen_json(public.informe_imagen),
  app.exigir_informe_editable(public.estudio),
  public.guardar_informe_imagen(bigint, bigint, text, jsonb, text),
  public.iniciar_correccion_informe(bigint, text),
  public.firmar_correccion_informe(bigint),
  public.descartar_correccion_informe(bigint),
  public.informe_imagen_estudio(bigint, int)
from public, anon, authenticated;
grant execute on function
  public.guardar_informe_imagen(bigint, bigint, text, jsonb, text),
  public.iniciar_correccion_informe(bigint, text),
  public.firmar_correccion_informe(bigint),
  public.descartar_correccion_informe(bigint),
  public.informe_imagen_estudio(bigint, int)
to authenticated;
-- La restricción CHECK de las dos tablas se evalúa con los permisos de quien escribe.
grant execute on function app.secciones_validas(jsonb) to authenticated;
-- Las funciones reemplazadas conservan sus permisos; se reafirman por seguridad.
revoke execute on function public.cambiar_estado(bigint, text), public.validar_estudio(bigint),
  app.informe_lab_vigente(bigint) from public, anon;

revoke all on public.plantilla_informe, public.informe_imagen from anon, authenticated;
revoke all on sequence public.plantilla_informe_id_seq, public.informe_imagen_id_seq from anon, authenticated;
grant usage on sequence public.plantilla_informe_id_seq to authenticated;
grant select on public.plantilla_informe to authenticated;
grant insert (area, servicio_id, nombre, titulo, secciones, conclusion, activo),
      update (servicio_id, nombre, titulo, secciones, conclusion, activo)
  on public.plantilla_informe to authenticated;

alter table public.plantilla_informe enable row level security;
-- Sin políticas ni permisos: los informes solo se leen y escriben con las RPC.
alter table public.informe_imagen enable row level security;

create policy plantilla_informe_select on public.plantilla_informe
  for select to authenticated using ((select app.rol_actual()) is not null);
create policy plantilla_informe_insert_admin on public.plantilla_informe
  for insert to authenticated with check ((select app.es_admin()));
create policy plantilla_informe_update_admin on public.plantilla_informe
  for update to authenticated using ((select app.es_admin())) with check ((select app.es_admin()));

select app.habilitar_auditoria('public.plantilla_informe');
select app.habilitar_auditoria('public.informe_imagen');
