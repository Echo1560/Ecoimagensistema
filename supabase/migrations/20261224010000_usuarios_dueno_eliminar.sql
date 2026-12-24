-- =============================================================================
-- TITA-285 — El Dueño también administra cuentas; eliminar cuentas sin
-- historial; cambiar correo y contraseña.
--
-- Diseño:
--   * Escrituras de perfil_usuario: siguen entrando por la Edge Function
--     `admin-usuarios` (service role). Las políticas RLS NO se amplían al dueño.
--   * Protecciones en la base (trigger perfil_usuario_proteger), válidas también
--     con la service role: nadie cambia su rol ni se desactiva; el dueño no
--     crea, modifica ni degrada cuentas admin; siempre queda un admin activo.
--   * public.eliminar_usuario: borra perfil y usuario de Auth en una
--     transacción, solo si ninguna fila del sistema apunta a la cuenta. Es la
--     única vía que puede hacer DELETE en perfil_usuario. La auditoría guarda
--     la fila borrada y quién la borró. Haber iniciado sesión ya deja historial
--     (dispositivo y eventos de PIN, inmutables): esa cuenta se desactiva.
-- Reversión: supabase/rollbacks/20261224010000_usuarios_dueno_eliminar.down.sql
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 0. «No tiene permisos» al crear o editar cuentas en la nube. Los proyectos de
--    Supabase nuevos no exponen las tablas solos: `service_role` (la Edge
--    Function) no podía ni leer perfil_usuario. Se concede de forma explícita.
--    El aviso deja en el log del deploy cómo estaba antes.
-- -----------------------------------------------------------------------------
do $$
begin
  raise notice 'service_role sobre perfil_usuario antes: select=%, insert=%, update=%',
    has_table_privilege('service_role', 'public.perfil_usuario', 'select'),
    has_table_privilege('service_role', 'public.perfil_usuario', 'insert'),
    has_table_privilege('service_role', 'public.perfil_usuario', 'update');
end;
$$;
grant select, insert, update on public.perfil_usuario to service_role;

-- -----------------------------------------------------------------------------
-- 1. Protecciones de perfil_usuario.
-- -----------------------------------------------------------------------------
create or replace function app.tg_perfil_usuario_proteger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor     uuid;
  v_rol_actor text;
begin
  if tg_op = 'UPDATE' and new.id is distinct from old.id then
    raise exception using
      errcode = '22023',
      message = 'No se puede cambiar el identificador de un usuario.';
  end if;

  -- NULL = sistema (migración, seed, psql).
  v_actor := app.actor_actual();
  if v_actor is null then
    return new;
  end if;

  if tg_op = 'UPDATE' and old.id = v_actor
     and (new.rol is distinct from old.rol or new.activo is distinct from old.activo) then
    raise exception using
      errcode = '42501',
      message = 'No puede cambiar su propio rol ni desactivar su propia cuenta.',
      hint = 'PERMISO_DENEGADO';
  end if;

  select p.rol into v_rol_actor from public.perfil_usuario p where p.id = v_actor and p.activo;
  if v_rol_actor = 'dueno' and (new.rol = 'admin' or (tg_op = 'UPDATE' and old.rol = 'admin')) then
    raise exception using
      errcode = '42501',
      message = 'Solo un Administrador puede crear o modificar cuentas de Administrador.',
      hint = 'PERMISO_DENEGADO';
  end if;

  if tg_op = 'UPDATE' and old.rol = 'admin' and old.activo
     and (new.rol <> 'admin' or not new.activo) then
    -- Serializa: dos admins no pueden degradarse mutuamente a la vez.
    perform pg_advisory_xact_lock(hashtext('perfil_usuario:admins'));
    if not exists (
      select 1 from public.perfil_usuario p where p.rol = 'admin' and p.activo and p.id <> old.id
    ) then
      raise exception using
        errcode = '42501',
        message = 'Debe quedar al menos un Administrador activo.',
        hint = 'PERMISO_DENEGADO';
    end if;
  end if;

  return new;
end;
$$;

create trigger perfil_usuario_proteger_alta
  before insert on public.perfil_usuario
  for each row execute function app.tg_perfil_usuario_proteger();

-- -----------------------------------------------------------------------------
-- 2. DELETE de perfil_usuario: solo desde public.eliminar_usuario. La marca de
--    transacción no basta: además se exige ejecutar como dueño de las tablas
--    (dentro de la RPC SECURITY DEFINER). Mantiene el nombre del trigger.
-- -----------------------------------------------------------------------------
create function app.tg_perfil_usuario_sin_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE'
     and current_setting('app.eliminando_usuario', true) = 'si'
     and current_user = (select pg_get_userbyid(c.relowner) from pg_catalog.pg_class c where c.oid = tg_relid) then
    return null;
  end if;
  raise exception using
    errcode = '42501',
    message = 'No se permite eliminar registros. Anule el registro indicando el motivo.',
    hint = 'BORRADO_NO_PERMITIDO',
    detail = format('%s en %I.%I', tg_op, tg_table_schema, tg_table_name);
end;
$$;

drop trigger perfil_usuario_sin_delete on public.perfil_usuario;
create trigger perfil_usuario_sin_delete
  before delete on public.perfil_usuario
  for each statement execute function app.tg_perfil_usuario_sin_delete();

-- -----------------------------------------------------------------------------
-- 3. Historial de una cuenta: se revisa TODA columna uuid de public y app (con
--    o sin FK), así las tablas futuras quedan cubiertas sin tocar esta función.
-- -----------------------------------------------------------------------------
create function app.historial_de_usuario(p_id uuid)
returns text[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_col       record;
  v_hay       boolean;
  v_historial text[] := '{}';
  v_etiqueta  text;
begin
  for v_col in
    select n.nspname as esquema, c.relname as tabla, a.attname as columna
    from pg_catalog.pg_attribute a
    join pg_catalog.pg_class c on c.oid = a.attrelid
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname in ('public', 'app')
      and c.relkind in ('r', 'p')
      and a.atttypid = 'pg_catalog.uuid'::pg_catalog.regtype
      and a.attnum > 0
      and not a.attisdropped
      and not (n.nspname = 'public' and c.relname = 'perfil_usuario' and a.attname = 'id')
    order by n.nspname, c.relname, a.attname
  loop
    execute format('select exists (select 1 from %I.%I where %I = $1)',
                   v_col.esquema, v_col.tabla, v_col.columna)
      into v_hay using p_id;
    continue when not v_hay;

    v_etiqueta := case
      when v_col.tabla = 'audit_log' then 'cambios registrados en la auditoría'
      when v_col.tabla in ('pin_usuario', 'dispositivo_usuario', 'evento_cambio_usuario')
        then 'inicios de sesión'
      when v_col.tabla in ('acceso_expediente', 'descarga_resultado') then 'consultas de expedientes'
      when v_col.tabla ~ '(caja|pago|recibo|devolucion|egreso|ingreso)' then 'caja y dinero'
      when v_col.tabla ~ '(resultado|estudio|informe|critico)' then 'resultados'
      when v_col.tabla ~ '(orden|turno|descuento)' then 'órdenes'
      when v_col.tabla = 'paciente' then 'pacientes'
      else 'otros registros'
    end;
    if not v_etiqueta = any (v_historial) then
      v_historial := v_historial || v_etiqueta;
    end if;
  end loop;
  return v_historial;
end;
$$;
revoke all on function app.historial_de_usuario(uuid) from public, anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 4. Eliminar una cuenta sin historial.
-- -----------------------------------------------------------------------------
create function public.eliminar_usuario(p_id uuid, p_solo_revisar boolean default false)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_yo        uuid := auth.uid();
  v_rol_yo    text;
  v_rol       text;
  v_historial text[];
begin
  -- Mismo candado que el trigger: el rol del llamante se lee ya serializado.
  perform pg_advisory_xact_lock(hashtext('perfil_usuario:admins'));

  v_rol_yo := app.rol_actual();
  if v_rol_yo is null or v_rol_yo not in ('admin', 'dueno') then
    raise exception using errcode = '42501', hint = 'PERMISO_DENEGADO',
      message = 'No tiene permisos para realizar esta operación.';
  end if;
  if p_id = v_yo then
    raise exception using errcode = '42501', hint = 'PERMISO_DENEGADO',
      message = 'No puede eliminar su propia cuenta.';
  end if;

  -- El candado en auth.users frena altas concurrentes que referencien la cuenta.
  perform 1 from auth.users u where u.id = p_id for update;
  select p.rol into v_rol from public.perfil_usuario p where p.id = p_id for update;
  if not found then
    raise exception using errcode = 'P0002', hint = 'NO_ENCONTRADO',
      message = 'No se encontró el usuario.';
  end if;
  if v_rol = 'admin' and v_rol_yo <> 'admin' then
    raise exception using errcode = '42501', hint = 'PERMISO_DENEGADO',
      message = 'Solo un Administrador puede eliminar cuentas de Administrador.';
  end if;
  -- Quien elimina es un admin activo distinto, o la cuenta no es admin: siempre
  -- queda al menos un Administrador activo.

  v_historial := app.historial_de_usuario(p_id);
  if p_solo_revisar or cardinality(v_historial) > 0 then
    return jsonb_build_object('eliminado', false, 'historial', to_jsonb(v_historial));
  end if;

  perform set_config('app.eliminando_usuario', 'si', true);
  delete from public.perfil_usuario where id = p_id;
  perform set_config('app.eliminando_usuario', '', true);
  delete from auth.users where id = p_id;

  return jsonb_build_object('eliminado', true, 'historial', '[]'::jsonb);
end;
$$;
comment on function public.eliminar_usuario(uuid, boolean) is 'Admin o dueño (el dueño no sobre cuentas admin). Elimina perfil y usuario de Auth solo si la cuenta no tiene historial; si lo tiene devuelve {eliminado:false, historial:[...]}. Con p_solo_revisar no borra.';
revoke all on function public.eliminar_usuario(uuid, boolean) from public, anon;
grant execute on function public.eliminar_usuario(uuid, boolean) to authenticated;

-- -----------------------------------------------------------------------------
-- 5. Correos de las cuentas (están en auth.users), para editarlos.
-- -----------------------------------------------------------------------------
create function public.correos_usuarios()
returns table (id uuid, correo text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app.es_admin() then
    raise exception using errcode = '42501', hint = 'PERMISO_DENEGADO',
      message = 'No tiene permisos para realizar esta operación.';
  end if;
  return query
    select u.id, u.email::text
    from auth.users u
    join public.perfil_usuario p on p.id = u.id;
end;
$$;
comment on function public.correos_usuarios() is 'Admin o dueño. Correo de inicio de sesión de cada cuenta con perfil.';
revoke all on function public.correos_usuarios() from public, anon;
grant execute on function public.correos_usuarios() to authenticated;

create function public.correo_en_uso(p_correo text, p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from auth.users u where lower(u.email) = lower(p_correo) and u.id <> p_id)
$$;
comment on function public.correo_en_uso(text, uuid) is 'Solo service role (Edge Function admin-usuarios). true si otra cuenta ya usa el correo.';
revoke all on function public.correo_en_uso(text, uuid) from public, anon, authenticated;
grant execute on function public.correo_en_uso(text, uuid) to service_role;

-- -----------------------------------------------------------------------------
-- 6. Al cambiar la contraseña de otra persona: cerrar sus sesiones y anular el
--    cambio rápido por PIN en los equipos donde había entrado.
-- -----------------------------------------------------------------------------
create function public.revocar_sesiones_usuario(p_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  delete from auth.sessions where user_id = p_id;
  update app.dispositivo_usuario set expira_at = now() where usuario_id = p_id and expira_at > now();
end;
$$;
comment on function public.revocar_sesiones_usuario(uuid) is 'Solo service role (Edge Function admin-usuarios). Cierra las sesiones y vence los equipos de cambio rápido de la cuenta.';
revoke all on function public.revocar_sesiones_usuario(uuid) from public, anon, authenticated;
grant execute on function public.revocar_sesiones_usuario(uuid) to service_role;
