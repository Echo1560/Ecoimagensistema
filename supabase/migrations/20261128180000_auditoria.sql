-- =============================================================================
-- M0-05 — Auditoría (RF-36, RNF-05, RNF-07, RNF-08):
--   * public.audit_log + trigger genérico app.tg_auditar()
--   * public.acceso_expediente + app.registrar_acceso(paciente, recurso)
--   * bloqueo de DELETE/TRUNCATE en tablas de negocio (app.tg_bloquear_borrado)
--   * app.habilitar_auditoria(tabla): aplica todo lo anterior con una línea
-- Ver docs/convenciones-bd.md §6 y §9.
-- Reversión: supabase/rollbacks/20261128180000_auditoria.down.sql
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Log de auditoría: una fila por INSERT/UPDATE (y por cualquier DELETE que
-- llegue a ocurrir con el bloqueo desactivado) en las tablas auditadas.
-- Solo se escribe desde el trigger (SECURITY DEFINER); es inmutable.
-- -----------------------------------------------------------------------------
create table public.audit_log (
  id          bigint generated always as identity primary key,
  tabla       text not null
              constraint audit_log_tabla_no_vacia check (btrim(tabla) <> ''),
  registro_id text not null
              constraint audit_log_registro_id_no_vacio check (btrim(registro_id) <> ''),
  accion      text not null
              constraint audit_log_accion_valida check (accion in ('INSERT', 'UPDATE', 'DELETE')),
  antes       jsonb,
  despues     jsonb,
  usuario_id  uuid references auth.users (id) on delete restrict,
  fecha       timestamptz not null default now(),
  constraint audit_log_antes_despues_coherentes check (
    (accion = 'INSERT' and antes is null and despues is not null)
    or (accion = 'UPDATE' and antes is not null and despues is not null)
    or (accion = 'DELETE' and antes is not null and despues is null)
  )
);
comment on table public.audit_log is 'Historial inmutable de cambios en las tablas auditadas (antes/después en JSON, usuario y fecha). Solo lo lee el admin.';
comment on column public.audit_log.tabla is 'Tabla auditada, calificada con esquema (p. ej. public.perfil_usuario).';
comment on column public.audit_log.registro_id is 'Clave del registro modificado, como texto (id, uuid o código de catálogo).';
comment on column public.audit_log.usuario_id is 'Usuario autenticado que hizo el cambio; NULL si lo hizo el sistema (migración, service_role).';

create index audit_log_tabla_registro_id_idx on public.audit_log (tabla, registro_id, fecha desc);
create index audit_log_fecha_idx on public.audit_log (fecha desc);
create index audit_log_usuario_id_idx on public.audit_log (usuario_id, fecha desc) where usuario_id is not null;

-- -----------------------------------------------------------------------------
-- Registro de accesos a expedientes (RNF-07): quién abrió qué recurso clínico
-- de qué paciente y cuándo. paciente_id recibirá su FK a public.paciente en la
-- migración que crea esa tabla (M1).
-- -----------------------------------------------------------------------------
create table public.acceso_expediente (
  id          bigint generated always as identity primary key,
  paciente_id bigint not null
              constraint acceso_expediente_paciente_id_positivo check (paciente_id > 0),
  recurso     text not null
              constraint acceso_expediente_recurso_valido check (btrim(recurso) <> '' and length(recurso) <= 200),
  usuario_id  uuid not null references auth.users (id) on delete restrict,
  fecha       timestamptz not null default now()
);
comment on table public.acceso_expediente is 'Registro inmutable de accesos a expedientes clínicos (resultados, informes, imágenes). Solo lo lee el admin.';
comment on column public.acceso_expediente.recurso is 'Recurso consultado, p. ej. ''resultado:123'', ''informe_pdf:45'', ''imagen:eco/2026/abc.jpg''.';

create index acceso_expediente_paciente_id_idx on public.acceso_expediente (paciente_id, fecha desc);
create index acceso_expediente_usuario_id_idx on public.acceso_expediente (usuario_id, fecha desc);
create index acceso_expediente_fecha_idx on public.acceso_expediente (fecha desc);

-- -----------------------------------------------------------------------------
-- Actor de la auditoría. Con el JWT del usuario es auth.uid(). Las Edge
-- Functions que escriben con la service role (p. ej. admin-usuarios) no tienen
-- auth.uid(): deben enviar el id del usuario que las llamó en el header
-- `x-actor-id` (PostgREST lo expone en request.headers, dentro de la misma
-- transacción). El header solo se toma en cuenta con la service role (su clave
-- nunca sale del servidor) y debe ser un usuario activo; si falta o no es
-- válido, la escritura se rechaza: el actor nunca queda vacío en una escritura
-- hecha por la API. Sin JWT (migraciones, seeds, psql) el actor es NULL = sistema.
-- -----------------------------------------------------------------------------
create function app.actor_actual()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := auth.uid();
  v_rol    text;
  v_header text;
  v_actor  uuid;
begin
  if v_uid is not null then
    return v_uid;
  end if;

  v_rol := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'
  );
  if v_rol is distinct from 'service_role' then
    return null;
  end if;

  v_header := nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-actor-id';
  if v_header is null or v_header !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception using
      errcode = '42501',
      message = 'No se pudo identificar al usuario que realiza la operación.',
      hint = 'ACTOR_REQUERIDO';
  end if;
  v_actor := v_header::uuid;

  if not exists (select 1 from public.perfil_usuario p where p.id = v_actor and p.activo) then
    raise exception using
      errcode = '42501',
      message = 'No se pudo identificar al usuario que realiza la operación.',
      hint = 'ACTOR_REQUERIDO';
  end if;

  return v_actor;
end;
$$;
comment on function app.actor_actual() is 'Usuario responsable de la operación: auth.uid(); con service role, el header x-actor-id (obligatorio, usuario activo); NULL si es el sistema (sin JWT).';

-- -----------------------------------------------------------------------------
-- Trigger genérico de auditoría. AFTER ... FOR EACH ROW, para registrar los
-- valores finales (después de los BEFORE como updated_at).
-- TG_ARGV[0] = columna clave (por defecto 'id').
-- -----------------------------------------------------------------------------
create function app.tg_auditar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_columna text := coalesce(tg_argv[0], 'id');
  v_antes   jsonb;
  v_despues jsonb;
begin
  if tg_op in ('UPDATE', 'DELETE') then
    v_antes := to_jsonb(old);
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    v_despues := to_jsonb(new);
  end if;

  -- Un UPDATE que no cambia nada (salvo updated_at, que pone el trigger
  -- BEFORE) no deja rastro.
  if tg_op = 'UPDATE' and (v_antes - 'updated_at') = (v_despues - 'updated_at') then
    return null;
  end if;

  insert into public.audit_log (tabla, registro_id, accion, antes, despues, usuario_id)
  values (
    tg_table_schema || '.' || tg_table_name,
    coalesce(v_despues, v_antes) ->> v_columna,
    tg_op,
    v_antes,
    v_despues,
    app.actor_actual()
  );

  return null;
end;
$$;
comment on function app.tg_auditar() is 'Trigger AFTER INSERT/UPDATE/DELETE que escribe antes/después en public.audit_log. Argumento opcional: columna clave (por defecto id).';

-- -----------------------------------------------------------------------------
-- Bloqueo de borrado. Statement-level: rechaza el DELETE (o TRUNCATE) aunque no
-- afecte filas y para cualquier rol, incluidos service_role y postgres.
-- -----------------------------------------------------------------------------
create function app.tg_bloquear_borrado()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception using
    errcode = '42501',
    message = 'No se permite eliminar registros. Anule el registro indicando el motivo.',
    hint = 'BORRADO_NO_PERMITIDO',
    detail = format('%s en %I.%I', tg_op, tg_table_schema, tg_table_name);
end;
$$;
comment on function app.tg_bloquear_borrado() is 'Trigger BEFORE DELETE/TRUNCATE FOR EACH STATEMENT que rechaza todo borrado (se anula en su lugar).';

-- Las tablas de registro son de solo-agregar: tampoco se editan.
create function app.tg_bloquear_modificacion()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception using
    errcode = '42501',
    message = 'Este registro es histórico y no se puede modificar.',
    hint = 'REGISTRO_INMUTABLE',
    detail = format('%s en %I.%I', tg_op, tg_table_schema, tg_table_name);
end;
$$;
comment on function app.tg_bloquear_modificacion() is 'Trigger BEFORE UPDATE FOR EACH STATEMENT para tablas de solo-agregar (audit_log, acceso_expediente).';

-- -----------------------------------------------------------------------------
-- Helpers para aplicar todo con una línea en cada migración nueva:
--   select app.habilitar_auditoria('public.mi_tabla');
--   select app.habilitar_auditoria('public.mi_catalogo', 'codigo');
-- -----------------------------------------------------------------------------
create function app.bloquear_borrado(p_tabla regclass)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_nombre text := (select c.relname from pg_catalog.pg_class c where c.oid = p_tabla);
begin
  execute format(
    'create trigger %I before delete on %s for each statement execute function app.tg_bloquear_borrado()',
    v_nombre || '_sin_delete', p_tabla
  );
  execute format(
    'create trigger %I before truncate on %s for each statement execute function app.tg_bloquear_borrado()',
    v_nombre || '_sin_truncate', p_tabla
  );
end;
$$;
comment on function app.bloquear_borrado(regclass) is 'Crea los triggers <tabla>_sin_delete y <tabla>_sin_truncate. Uso en migraciones.';

create function app.habilitar_auditoria(p_tabla regclass, p_columna_id text default 'id')
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_nombre text := (select c.relname from pg_catalog.pg_class c where c.oid = p_tabla);
begin
  if not exists (
    select 1 from pg_catalog.pg_attribute a
    where a.attrelid = p_tabla and a.attname = p_columna_id and a.attnum > 0 and not a.attisdropped
  ) then
    raise exception using
      errcode = '42703',
      message = format('La tabla %s no tiene la columna clave %I.', p_tabla, p_columna_id);
  end if;

  execute format(
    'create trigger %I after insert or update or delete on %s for each row execute function app.tg_auditar(%L)',
    v_nombre || '_auditar', p_tabla, p_columna_id
  );
  perform app.bloquear_borrado(p_tabla);
end;
$$;
comment on function app.habilitar_auditoria(regclass, text) is 'Aplica a una tabla de negocio el trigger de auditoría (<tabla>_auditar) y el bloqueo de DELETE/TRUNCATE. Uso en migraciones.';

-- -----------------------------------------------------------------------------
-- Registro de acceso a expediente. Lo llaman las RPC / Edge Functions que
-- entregan información clínica (resultados, informes, URLs firmadas).
-- -----------------------------------------------------------------------------
create function app.registrar_acceso(p_paciente_id bigint, p_recurso text)
returns bigint
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id bigint;
begin
  if app.rol_actual() is null then
    raise exception using
      errcode = '42501',
      message = 'No tiene permisos para realizar esta operación.',
      hint = 'PERMISO_DENEGADO';
  end if;

  if p_paciente_id is null or p_recurso is null or btrim(p_recurso) = '' then
    raise exception using
      errcode = '22023',
      message = 'Debe indicar el paciente y el recurso consultado.',
      hint = 'DATOS_INVALIDOS';
  end if;

  insert into public.acceso_expediente (paciente_id, recurso, usuario_id)
  values (p_paciente_id, btrim(p_recurso), auth.uid())
  returning id into v_id;

  return v_id;
end;
$$;
comment on function app.registrar_acceso(bigint, text) is 'Registra que el usuario autenticado y activo accedió a un recurso del expediente de un paciente. Devuelve el id del registro.';

-- -----------------------------------------------------------------------------
-- Permisos. Las funciones de migración (habilitar_auditoria, bloquear_borrado)
-- no se ejecutan desde la API.
-- -----------------------------------------------------------------------------
revoke execute on function
  app.actor_actual(),
  app.tg_auditar(),
  app.tg_bloquear_borrado(),
  app.tg_bloquear_modificacion(),
  app.bloquear_borrado(regclass),
  app.habilitar_auditoria(regclass, text),
  app.registrar_acceso(bigint, text)
from public, anon, authenticated;
-- Solo usuarios autenticados: con service_role auth.uid() es NULL. Las Edge
-- Functions que usen service_role necesitarán una variante con p_usuario_id
-- (TITA-154).
grant execute on function app.registrar_acceso(bigint, text) to authenticated;

revoke all on public.audit_log, public.acceso_expediente from anon, authenticated;
grant select on public.audit_log, public.acceso_expediente to authenticated;

alter table public.audit_log enable row level security;
alter table public.acceso_expediente enable row level security;

-- Solo el admin lee; nadie escribe directo (solo las funciones SECURITY DEFINER).
create policy audit_log_select_admin on public.audit_log
  for select to authenticated
  using ((select app.es_admin()));

create policy acceso_expediente_select_admin on public.acceso_expediente
  for select to authenticated
  using ((select app.es_admin()));

-- Solo-agregar: sin UPDATE, DELETE ni TRUNCATE para nadie.
select app.bloquear_borrado('public.audit_log');
select app.bloquear_borrado('public.acceso_expediente');
create trigger audit_log_sin_update
  before update on public.audit_log
  for each statement execute function app.tg_bloquear_modificacion();
create trigger acceso_expediente_sin_update
  before update on public.acceso_expediente
  for each statement execute function app.tg_bloquear_modificacion();

-- -----------------------------------------------------------------------------
-- Tablas existentes (M0-04).
-- -----------------------------------------------------------------------------
select app.habilitar_auditoria('public.area', 'codigo');
select app.habilitar_auditoria('public.perfil_usuario');
