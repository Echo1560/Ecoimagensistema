-- =============================================================================
-- TITA-197 — Seguimientos de la revisión de seguridad de TITA-194 (PR #36).
--
-- 1. Purga de autorizaciones de descuento (app.autorizacion_descuento) vencidas
--    o ya usadas. Son tokens de 10 minutos: pasado ese tiempo, o una vez usados,
--    no sirven para nada. La orden conserva el descuento, su motivo y el Admin
--    que lo autorizó, y public.audit_log conserva el historial completo del
--    token (INSERT, UPDATE al usarse y DELETE al purgarse, con la fila "antes").
--    - El bloqueo de DELETE por sentencia (autorizacion_descuento_sin_delete) se
--      cambia por uno POR FILA que solo deja borrar filas vencidas o usadas: un
--      token vigente no se puede borrar, venga de donde venga el DELETE.
--      TRUNCATE sigue bloqueado.
--    - app.purgar_autorizaciones_descuento() borra esas filas; pg_cron la ejecuta
--      cada hora (tarea purgar-autorizaciones-descuento, minuto 47). Cada hora y
--      no una vez al día porque el PC del centro puede estar apagado de noche.
-- 2. pg_net: quitar a anon y authenticated (y a PUBLIC) el EXECUTE sobre
--    net.http_*, para que solo lo use el rol que ejecuta pg_cron (postgres).
--    LIMITACIÓN de Supabase: esos permisos los concede supabase_admin (dueño de
--    las funciones) desde el event trigger issue_pg_net_access, y el rol
--    postgres, que es el que aplica las migraciones en local, en CI y en la nube,
--    no es superusuario ni miembro de supabase_admin: su REVOKE no tiene efecto
--    ("no privileges could be revoked"). Por eso el REVOKE se hace solo si el rol
--    que migra puede hacerlo (superusuario o dueño, p. ej. un Supabase
--    autoalojado migrado como supabase_admin); si no, deja un NOTICE. Lo que
--    impide de verdad que anon/authenticated lleguen a net.http_* es que solo
--    ejecutan SQL a través de PostgREST/GraphQL, que solo exponen los esquemas
--    public y graphql_public, y ninguna función de esos esquemas que puedan
--    ejecutar llama a net.*. El test pgTAP 15 vigila esa regla.
--    Ver docs/adjuntos-huerfanos.md.
--
-- Reversión: supabase/rollbacks/20261205050000_purga_autorizaciones_pg_net.down.sql
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Purga de autorizaciones de descuento
-- -----------------------------------------------------------------------------
create function app.autorizacion_descuento_purgable(p_usada_at timestamptz, p_expira_at timestamptz)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_usada_at is not null or p_expira_at <= now();
$$;
comment on function app.autorizacion_descuento_purgable(timestamptz, timestamptz) is 'true si la autorización de descuento ya se usó o ya venció (se puede purgar).';
revoke execute on function app.autorizacion_descuento_purgable(timestamptz, timestamptz) from public, anon, authenticated;

create function app.tg_autorizacion_descuento_solo_purga()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not app.autorizacion_descuento_purgable(old.usada_at, old.expira_at) then
    raise exception using
      errcode = '42501',
      message = 'No se puede eliminar una autorización de descuento vigente.',
      hint = 'BORRADO_NO_PERMITIDO',
      detail = format('autorizacion_descuento id=%s', old.id);
  end if;
  return old;
end;
$$;
comment on function app.tg_autorizacion_descuento_solo_purga() is 'Trigger BEFORE DELETE FOR EACH ROW de app.autorizacion_descuento: solo deja borrar autorizaciones vencidas o usadas (la purga).';
revoke execute on function app.tg_autorizacion_descuento_solo_purga() from public, anon, authenticated;

drop trigger autorizacion_descuento_sin_delete on app.autorizacion_descuento;
create trigger autorizacion_descuento_solo_purga
  before delete on app.autorizacion_descuento
  for each row
  execute function app.tg_autorizacion_descuento_solo_purga();

create index autorizacion_descuento_expira_at_idx on app.autorizacion_descuento (expira_at);

create function app.purgar_autorizaciones_descuento()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_borradas integer;
begin
  -- Mismo criterio que el trigger. Las filas que crear_orden tiene bloqueadas
  -- (FOR UPDATE) esperan a que termine: si la usó, se borra ya usada; si no, el
  -- token sigue vencido. Un token vigente nunca entra en la purga.
  delete from app.autorizacion_descuento a
  where a.usada_at is not null or a.expira_at <= now();
  get diagnostics v_borradas = row_count;
  return v_borradas;
end;
$$;
comment on function app.purgar_autorizaciones_descuento() is 'Borra las autorizaciones de descuento vencidas o usadas y devuelve cuántas. El historial queda en public.audit_log (acción DELETE con la fila completa). La llama pg_cron cada hora (purgar-autorizaciones-descuento).';
revoke execute on function app.purgar_autorizaciones_descuento() from public, anon, authenticated;

select cron.schedule('purgar-autorizaciones-descuento', '47 * * * *', 'select app.purgar_autorizaciones_descuento()');

-- -----------------------------------------------------------------------------
-- 2. pg_net: sin EXECUTE para PUBLIC, anon ni authenticated (si se puede)
-- -----------------------------------------------------------------------------
do $$
declare
  v_fn       regprocedure;
  v_puede    boolean;
  v_omitidas text[] := '{}';
begin
  for v_fn in
    select p.oid::regprocedure
    from pg_catalog.pg_proc p
    where p.pronamespace = 'net'::regnamespace and p.proname like 'http\_%'
    order by 1
  loop
    select r.rolsuper or pg_catalog.pg_has_role(current_user, p.proowner, 'USAGE')
      into v_puede
    from pg_catalog.pg_proc p, pg_catalog.pg_roles r
    where p.oid = v_fn and r.rolname = current_user;

    if v_puede then
      execute format('revoke execute on function %s from public, anon, authenticated', v_fn);
    else
      v_omitidas := v_omitidas || v_fn::text;
    end if;
  end loop;

  if cardinality(v_omitidas) > 0 then
    raise notice 'pg_net: % no puede quitar EXECUTE a anon/authenticated en % (lo concede supabase_admin). Ver la cabecera de la migración 20261205050000.',
      current_user, array_to_string(v_omitidas, ', ');
  end if;
end;
$$;
