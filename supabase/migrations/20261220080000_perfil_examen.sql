-- =============================================================================
-- TITA-245 — Perfiles de exámenes (recomendación #7).
--   * public.perfil_examen: un perfil SOLO agrupa servicios del catálogo
--     («Perfil lipídico», «Prenatal», …). No tiene precio propio ni descuento:
--     cada servicio conserva su precio vigente (P-13) y el total es la suma.
--   * public.perfil_examen_servicio: los servicios de cada perfil. No se borra:
--     quitar un servicio deja la línea con activo = false (historial + auditoría).
--   * Todos los usuarios autenticados leen; solo admin y dueño editan, y lo hacen
--     por la RPC guardar_perfil_examen (las tablas no tienen INSERT/UPDATE
--     directo).
--   * expandir_perfil_examen: lo que Recepción agrega a la orden al elegir un
--     perfil. Devuelve los servicios ACTIVOS con su precio vigente y, aparte,
--     los inactivos omitidos para avisar. La orden se crea igual que siempre con
--     crear_orden(p_servicios), así que es idéntica a agregarlos uno a uno.
--   * Perfiles iniciales (datos de referencia, ajustables desde el Catálogo).
-- Ver docs/convenciones-bd.md §24 y docs/contratos.md.
-- Reversión: supabase/rollbacks/20261220080000_perfil_examen.down.sql
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Tablas
-- -----------------------------------------------------------------------------
create table public.perfil_examen (
  id         bigint generated always as identity primary key,
  nombre     text not null
             constraint perfil_examen_nombre_valido check (btrim(nombre) <> '' and length(nombre) <= 80),
  activo     boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete restrict,
  updated_at timestamptz not null default now()
);
comment on table public.perfil_examen is 'Perfil de exámenes (TITA-245): agrupa servicios del catálogo para agregarlos juntos a una orden. Sin precio propio: cada servicio cobra su precio vigente. No se borra: activo = false lo saca de Recepción.';
comment on column public.perfil_examen.activo is 'false: Recepción ya no lo ve en el buscador de servicios.';

-- Nombre único sin distinguir mayúsculas ni espacios de más.
create unique index perfil_examen_nombre_unico_idx on public.perfil_examen (lower(btrim(nombre)));

create trigger perfil_examen_set_updated_at
  before update on public.perfil_examen
  for each row execute function app.tg_set_updated_at();

create table public.perfil_examen_servicio (
  id          bigint generated always as identity primary key,
  perfil_id   bigint not null
              references public.perfil_examen (id) on delete restrict,
  servicio_id bigint not null
              references public.servicio (id) on delete restrict,
  activo      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint perfil_examen_servicio_unico unique (perfil_id, servicio_id)
);
comment on table public.perfil_examen_servicio is 'Servicios de un perfil de exámenes. No se borra: activo = false quita el servicio del perfil y conserva el historial.';
comment on column public.perfil_examen_servicio.activo is 'false: el servicio ya no forma parte del perfil.';

-- La FK perfil_id la cubre el índice único (perfil_id, servicio_id).
create index perfil_examen_servicio_servicio_idx on public.perfil_examen_servicio (servicio_id);

create trigger perfil_examen_servicio_set_updated_at
  before update on public.perfil_examen_servicio
  for each row execute function app.tg_set_updated_at();

-- -----------------------------------------------------------------------------
-- 2. Permisos y RLS: todos leen; nadie escribe directo (solo por RPC).
-- -----------------------------------------------------------------------------
revoke all on public.perfil_examen, public.perfil_examen_servicio from anon, authenticated;
grant select on public.perfil_examen, public.perfil_examen_servicio to authenticated;
-- Secuencias de identidad: solo usage (sin setval), como en 20261219060000.
revoke all on sequence public.perfil_examen_id_seq, public.perfil_examen_servicio_id_seq from anon, authenticated;
grant usage on sequence public.perfil_examen_id_seq, public.perfil_examen_servicio_id_seq to authenticated;

alter table public.perfil_examen enable row level security;
alter table public.perfil_examen_servicio enable row level security;

create policy perfil_examen_select on public.perfil_examen
  for select to authenticated
  using ((select app.rol_actual()) is not null);

create policy perfil_examen_servicio_select on public.perfil_examen_servicio
  for select to authenticated
  using ((select app.rol_actual()) is not null);

select app.habilitar_auditoria('public.perfil_examen');
select app.habilitar_auditoria('public.perfil_examen_servicio');

-- -----------------------------------------------------------------------------
-- 3. guardar_perfil_examen: crea (p_id null) o edita un perfil y deja sus
--    servicios exactamente como p_servicios. Solo admin y dueño.
-- -----------------------------------------------------------------------------
create function public.guardar_perfil_examen(
  p_id        bigint,
  p_nombre    text,
  p_servicios bigint[],
  p_activo    boolean default true
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_nombre text := nullif(btrim(regexp_replace(p_nombre, '\s+', ' ', 'g')), '');
  v_id     bigint := p_id;
begin
  perform app.exigir_rol('admin');

  if v_nombre is null then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Indique el nombre del perfil.';
  end if;
  if length(v_nombre) > 80 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El nombre del perfil puede tener hasta 80 caracteres.';
  end if;
  if p_activo is null then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Indique si el perfil está activo.';
  end if;
  if p_servicios is null or cardinality(p_servicios) = 0 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Agregue al menos un servicio al perfil.';
  end if;
  if cardinality(p_servicios) > 50 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Un perfil puede tener como máximo 50 servicios.';
  end if;
  if array_position(p_servicios, null) is not null then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'La lista de servicios no es válida.';
  end if;
  if (select count(distinct s) from unnest(p_servicios) s) <> cardinality(p_servicios) then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Hay servicios repetidos en el perfil. Agregue cada servicio una sola vez.';
  end if;
  if (select count(*) from public.servicio s where s.id = any (p_servicios)) <> cardinality(p_servicios) then
    raise exception using errcode = 'P0002', hint = 'NO_ENCONTRADO',
      message = 'Uno o más servicios no existen. Actualice la lista e intente de nuevo.';
  end if;

  if v_id is null then
    insert into public.perfil_examen (nombre, activo, created_by)
    values (v_nombre, p_activo, auth.uid())
    returning id into v_id;
  else
    perform 1 from public.perfil_examen p where p.id = v_id for update;
    if not found then
      raise exception using errcode = 'P0002', hint = 'NO_ENCONTRADO',
        message = 'No se encontró el perfil.';
    end if;
    update public.perfil_examen
    set nombre = v_nombre, activo = p_activo
    where id = v_id
      and (nombre is distinct from v_nombre or activo is distinct from p_activo);
  end if;

  -- Un servicio inactivo no se puede AGREGAR (sí se conserva si ya estaba).
  if exists (
    select 1 from public.servicio s
    where s.id = any (p_servicios) and not s.activo
      and not exists (select 1 from public.perfil_examen_servicio ps
                      where ps.perfil_id = v_id and ps.servicio_id = s.id and ps.activo)
  ) then
    raise exception using errcode = 'P0001', hint = 'SERVICIO_NO_DISPONIBLE',
      message = 'No se puede agregar un servicio desactivado al perfil.';
  end if;

  -- Quitar los que ya no están; agregar o reactivar los nuevos.
  update public.perfil_examen_servicio ps
  set activo = false
  where ps.perfil_id = v_id and ps.activo and not (ps.servicio_id = any (p_servicios));

  insert into public.perfil_examen_servicio (perfil_id, servicio_id)
  select v_id, s from unnest(p_servicios) s
  on conflict (perfil_id, servicio_id) do update
    set activo = true
    where not public.perfil_examen_servicio.activo;

  return jsonb_build_object('id', v_id, 'nombre', v_nombre, 'activo', p_activo,
                            'servicios', to_jsonb(p_servicios));
exception
  when unique_violation then
    raise exception using errcode = '23505', hint = 'DUPLICADO',
      message = 'Ya existe un perfil con ese nombre.';
end;
$$;
comment on function public.guardar_perfil_examen(bigint, text, bigint[], boolean) is 'Solo admin y dueño. Crea (p_id null) o edita un perfil de exámenes y deja sus servicios exactamente como p_servicios (1 a 50, sin repetir). No admite agregar servicios desactivados (SERVICIO_NO_DISPONIBLE). Nombre único (DUPLICADO). Devuelve {id, nombre, activo, servicios}.';
revoke execute on function public.guardar_perfil_examen(bigint, text, bigint[], boolean) from public, anon;
grant execute on function public.guardar_perfil_examen(bigint, text, bigint[], boolean) to authenticated;

-- -----------------------------------------------------------------------------
-- 4. expandir_perfil_examen: servicios que Recepción agrega a la orden.
-- -----------------------------------------------------------------------------
create function public.expandir_perfil_examen(p_perfil_id bigint)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_perfil public.perfil_examen%rowtype;
begin
  perform app.exigir_rol('admin', 'recepcion');

  select p.* into v_perfil from public.perfil_examen p where p.id = p_perfil_id;
  if not found or not v_perfil.activo then
    raise exception using errcode = 'P0001', hint = 'PERFIL_NO_DISPONIBLE',
      message = 'El perfil no existe o está desactivado. Actualice la lista de servicios.';
  end if;

  return jsonb_build_object(
    'perfil_id', v_perfil.id,
    'nombre', v_perfil.nombre,
    'servicios', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', s.id, 'codigo', s.codigo, 'nombre', s.nombre, 'area', s.area,
               'precio', s.precio, 'tiempo_entrega', s.tiempo_entrega)
             order by s.area, s.nombre, s.id)
      from public.perfil_examen_servicio ps
      join public.servicio s on s.id = ps.servicio_id
      where ps.perfil_id = v_perfil.id and ps.activo and s.activo
    ), '[]'::jsonb),
    'omitidos', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'codigo', s.codigo, 'nombre', s.nombre)
             order by s.nombre, s.id)
      from public.perfil_examen_servicio ps
      join public.servicio s on s.id = ps.servicio_id
      where ps.perfil_id = v_perfil.id and ps.activo and not s.activo
    ), '[]'::jsonb)
  );
end;
$$;
comment on function public.expandir_perfil_examen(bigint) is 'Roles: admin, dueño, recepción. Servicios que agrega a la orden el perfil p_perfil_id: {perfil_id, nombre, servicios: [{id, codigo, nombre, area, precio, tiempo_entrega}] (solo activos, precio vigente), omitidos: [{id, codigo, nombre}] (servicios desactivados, para avisar)}. Perfil inexistente o inactivo: PERFIL_NO_DISPONIBLE. La orden se crea con crear_orden(p_servicios) como siempre.';
revoke execute on function public.expandir_perfil_examen(bigint) from public, anon;
grant execute on function public.expandir_perfil_examen(bigint) to authenticated;

-- -----------------------------------------------------------------------------
-- 5. Perfiles iniciales (datos de referencia: la demo en la nube también los
--    tiene). El admin o el dueño los ajustan desde el Catálogo. Si un código no
--    existe (catálogo ya cambiado), ese servicio simplemente no se agrega.
-- -----------------------------------------------------------------------------
with perfiles (nombre, codigos) as (
  values
    ('Perfil lipídico',   array['LAB-LIP', 'LAB-GLU']),
    ('Prenatal',          array['LAB-BH', 'LAB-GS', 'LAB-GLU', 'LAB-VDRL', 'LAB-VIH', 'LAB-EMO']),
    ('Control diabético', array['LAB-GLU', 'LAB-HBA1C', 'LAB-CRE', 'LAB-EMO']),
    ('Hepático',          array['LAB-HEP', 'LAB-TPT']),
    ('Renal',             array['LAB-URE', 'LAB-CRE', 'LAB-AUR', 'LAB-EMO'])
),
nuevos as (
  insert into public.perfil_examen (nombre)
  select nombre from perfiles
  returning id, nombre
)
insert into public.perfil_examen_servicio (perfil_id, servicio_id)
select n.id, s.id
from nuevos n
join perfiles p on p.nombre = n.nombre
join public.servicio s on s.codigo = any (p.codigos);
