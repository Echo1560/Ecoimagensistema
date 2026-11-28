-- =============================================================================
-- M0-04 — Esquema base: áreas, perfiles de usuario, roles, helpers RLS y zona
-- horaria. Ver docs/convenciones-bd.md.
-- Reversión: supabase/rollbacks/20261128160000_esquema_base.down.sql
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Esquema `app`: helpers internos (no expuesto por PostgREST).
-- -----------------------------------------------------------------------------
create schema if not exists app;
comment on schema app is 'Funciones internas de la aplicación (helpers RLS, fechas, validaciones). No expuesto en la API.';

revoke all on schema app from public;
grant usage on schema app to authenticated, service_role;

-- Las funciones nuevas en `app` no se ejecutan por PUBLIC (anon) por defecto.
alter default privileges in schema app revoke execute on functions from public;

-- -----------------------------------------------------------------------------
-- Zona horaria (RNF-15). La jornada siempre se calcula en America/Guayaquil,
-- sin depender de la zona horaria de la sesión.
-- -----------------------------------------------------------------------------
create function app.zona_horaria()
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$ select 'America/Guayaquil'::text $$;
comment on function app.zona_horaria() is 'Zona horaria oficial del centro (America/Guayaquil, UTC-5 sin horario de verano).';

create function app.ahora_local(p_momento timestamptz default now())
returns timestamp
language sql
stable
parallel safe
set search_path = ''
as $$ select p_momento at time zone app.zona_horaria() $$;
comment on function app.ahora_local(timestamptz) is 'Fecha y hora local de Ecuador (timestamp sin zona) para el instante dado; por defecto, ahora.';

create function app.hoy(p_momento timestamptz default now())
returns date
language sql
stable
parallel safe
set search_path = ''
as $$ select (p_momento at time zone app.zona_horaria())::date $$;
comment on function app.hoy(timestamptz) is 'Fecha de la jornada en Ecuador para el instante dado; por defecto, hoy. Usar en lugar de current_date.';

-- -----------------------------------------------------------------------------
-- Trigger genérico de updated_at.
-- -----------------------------------------------------------------------------
create function app.tg_set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
comment on function app.tg_set_updated_at() is 'Trigger BEFORE UPDATE que actualiza la columna updated_at.';

-- -----------------------------------------------------------------------------
-- Catálogo de áreas (referencia, no datos de prueba).
-- -----------------------------------------------------------------------------
create table public.area (
  codigo        text primary key
                constraint area_codigo_formato check (codigo ~ '^[A-Z]{2,5}$'),
  nombre        text not null
                constraint area_nombre_no_vacio check (btrim(nombre) <> '' and length(nombre) <= 80),
  prefijo_turno text not null
                constraint area_prefijo_turno_formato check (prefijo_turno ~ '^[A-Z]{1,3}$'),
  constraint area_nombre_unico unique (nombre),
  constraint area_prefijo_turno_unico unique (prefijo_turno)
);
comment on table public.area is 'Áreas de atención del centro (Laboratorio, Ecografía, Radiología Ósea, Radiología Dental).';
comment on column public.area.prefijo_turno is 'Letra que antecede al número de turno del área (p. ej. L-001).';

insert into public.area (codigo, nombre, prefijo_turno) values
  ('LAB', 'Laboratorio', 'L'),
  ('ECO', 'Ecografía', 'E'),
  ('RX', 'Radiología Ósea', 'R'),
  ('DEN', 'Radiología Dental', 'D');

-- -----------------------------------------------------------------------------
-- Perfil de usuario (RF-35). id = auth.users.id. Nunca se borra: se desactiva.
-- -----------------------------------------------------------------------------
create table public.perfil_usuario (
  id                   uuid primary key
                       references auth.users (id) on delete restrict,
  nombre               text not null
                       constraint perfil_usuario_nombre_no_vacio check (btrim(nombre) <> '' and length(nombre) <= 120),
  rol                  text not null
                       constraint perfil_usuario_rol_valido check (rol in ('admin', 'recepcion', 'tecnico')),
  area                 text
                       references public.area (codigo) on update cascade on delete restrict,
  registro_profesional text
                       constraint perfil_usuario_registro_no_vacio check (registro_profesional is null or (btrim(registro_profesional) <> '' and length(registro_profesional) <= 60)),
  activo               boolean not null default true,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint perfil_usuario_tecnico_con_area check (rol <> 'tecnico' or area is not null)
);
comment on table public.perfil_usuario is 'Perfil y rol de cada usuario de Supabase Auth. Se desactiva (activo = false), nunca se borra.';
comment on column public.perfil_usuario.rol is 'admin | recepcion | tecnico';
comment on column public.perfil_usuario.area is 'Área del técnico (obligatoria si rol = tecnico).';
comment on column public.perfil_usuario.registro_profesional is 'Registro profesional (Senescyt/ACESS) que se imprime al validar resultados.';
comment on column public.perfil_usuario.activo is 'Si es false, el usuario pierde todos los permisos (los helpers devuelven NULL).';

create index perfil_usuario_area_idx on public.perfil_usuario (area) where area is not null;

create trigger perfil_usuario_set_updated_at
  before update on public.perfil_usuario
  for each row execute function app.tg_set_updated_at();

-- Protege contra cambios peligrosos aunque la política RLS los permita.
create function app.tg_perfil_usuario_proteger()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id is distinct from old.id then
    raise exception using
      errcode = '22023',
      message = 'No se puede cambiar el identificador de un usuario.';
  end if;

  if old.id = auth.uid() and (new.rol is distinct from old.rol or new.activo is distinct from old.activo) then
    raise exception using
      errcode = '42501',
      message = 'No puede cambiar su propio rol ni desactivar su propia cuenta.',
      hint = 'PERMISO_DENEGADO';
  end if;

  return new;
end;
$$;

create trigger perfil_usuario_proteger
  before update on public.perfil_usuario
  for each row execute function app.tg_perfil_usuario_proteger();

-- -----------------------------------------------------------------------------
-- Helpers de rol para RLS y RPC (RNF-06). SECURITY DEFINER para leer
-- perfil_usuario sin recursión de RLS. Un usuario inactivo o sin perfil
-- obtiene NULL / false en todos.
-- -----------------------------------------------------------------------------
create function app.rol_actual()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.rol
  from public.perfil_usuario p
  where p.id = auth.uid()
    and p.activo
$$;
comment on function app.rol_actual() is 'Rol del usuario autenticado y activo; NULL si no tiene perfil o está inactivo.';

create function app.es_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select coalesce(app.rol_actual() = 'admin', false) $$;
comment on function app.es_admin() is 'true si el usuario autenticado es admin activo.';

create function app.area_actual()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.area
  from public.perfil_usuario p
  where p.id = auth.uid()
    and p.activo
$$;
comment on function app.area_actual() is 'Área del usuario autenticado y activo; NULL si no tiene área, perfil o está inactivo.';

create function app.tiene_rol(variadic p_roles text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select coalesce(app.rol_actual() = any (p_roles), false) $$;
comment on function app.tiene_rol(text[]) is 'true si el rol del usuario autenticado está en la lista. Ej.: app.tiene_rol(''admin'', ''recepcion'').';

create function app.exigir_rol(variadic p_roles text[])
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app.tiene_rol(variadic p_roles) then
    raise exception using
      errcode = '42501',
      message = 'No tiene permisos para realizar esta operación.',
      hint = 'PERMISO_DENEGADO';
  end if;
end;
$$;
comment on function app.exigir_rol(text[]) is 'Primera línea de toda RPC SECURITY DEFINER: lanza 42501 si el usuario no tiene alguno de los roles.';

revoke execute on all functions in schema app from public;
grant execute on function
  app.zona_horaria(),
  app.ahora_local(timestamptz),
  app.hoy(timestamptz),
  app.rol_actual(),
  app.es_admin(),
  app.area_actual(),
  app.tiene_rol(text[]),
  app.exigir_rol(text[])
to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Permisos de tabla + RLS (deny-all + políticas explícitas).
-- DELETE revocado: se desactiva/anula en vez de borrar.
-- -----------------------------------------------------------------------------
revoke all on public.area, public.perfil_usuario from anon, authenticated;
grant select on public.area to authenticated;
grant insert, update on public.area to authenticated;
grant select, insert, update on public.perfil_usuario to authenticated;

alter table public.area enable row level security;
alter table public.perfil_usuario enable row level security;

-- area: todos los autenticados leen; solo admin modifica.
create policy area_select on public.area
  for select to authenticated
  using (true);

create policy area_insert_admin on public.area
  for insert to authenticated
  with check ((select app.es_admin()));

create policy area_update_admin on public.area
  for update to authenticated
  using ((select app.es_admin()))
  with check ((select app.es_admin()));

-- perfil_usuario: cada uno ve su propio perfil; admin ve y edita todos.
create policy perfil_usuario_select on public.perfil_usuario
  for select to authenticated
  using (id = (select auth.uid()) or (select app.es_admin()));

create policy perfil_usuario_insert_admin on public.perfil_usuario
  for insert to authenticated
  with check ((select app.es_admin()));

create policy perfil_usuario_update_admin on public.perfil_usuario
  for update to authenticated
  using ((select app.es_admin()))
  with check ((select app.es_admin()));
