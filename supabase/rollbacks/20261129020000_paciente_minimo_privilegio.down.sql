-- Reversión manual de 20261129020000_paciente_minimo_privilegio.sql.
-- Uso (solo desarrollo): psql "$DB_URL" -f supabase/rollbacks/20261129020000_paciente_minimo_privilegio.down.sql
-- y luego borrar la fila de supabase_migrations.schema_migrations con version = '20261129020000'.
begin;

-- 3. Los técnicos vuelven a leer la tabla completa.
drop view if exists public.paciente_basico;
drop policy if exists paciente_select_admin_recepcion on public.paciente;
create policy paciente_select on public.paciente
  for select to authenticated
  using ((select app.rol_actual()) is not null);

-- 2. tg_paciente_validar vuelve a SECURITY DEFINER.
revoke execute on function app.actor_actual() from authenticated, service_role;
alter function app.tg_paciente_validar() security definer;

-- 1. servicio vuelve a app.tg_exigir_admin().
create function app.tg_exigir_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and not app.es_admin() then
    raise exception using
      errcode = '42501',
      message = 'No tiene permisos para realizar esta operación.',
      hint = 'PERMISO_DENEGADO',
      detail = format('%s en %I.%I', tg_op, tg_table_schema, tg_table_name);
  end if;
  return null;
end;
$$;
revoke execute on function app.tg_exigir_admin() from public, anon, authenticated;
drop trigger servicio_solo_admin on public.servicio;
create trigger servicio_solo_admin
  before insert or update on public.servicio
  for each statement execute function app.tg_exigir_admin();

commit;
