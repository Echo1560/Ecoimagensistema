-- Reversión manual de 20261205050000_purga_autorizaciones_pg_net.sql.
-- Uso (solo desarrollo): psql "$DB_URL" -f supabase/rollbacks/20261205050000_purga_autorizaciones_pg_net.down.sql
-- y luego borrar la fila de supabase_migrations.schema_migrations con version = '20261205050000'.
-- Quita la tarea de purga y vuelve a bloquear todo DELETE en
-- app.autorizacion_descuento. Las filas ya purgadas no vuelven (su historial
-- está en public.audit_log). Los permisos de pg_net no se tocan: si la migración
-- los quitó, el event trigger de Supabase los vuelve a dar al recrear pg_net.
begin;

select cron.unschedule('purgar-autorizaciones-descuento')
where exists (select 1 from cron.job where jobname = 'purgar-autorizaciones-descuento');

drop function if exists app.purgar_autorizaciones_descuento();
drop index if exists app.autorizacion_descuento_expira_at_idx;

drop trigger if exists autorizacion_descuento_solo_purga on app.autorizacion_descuento;
create trigger autorizacion_descuento_sin_delete
  before delete on app.autorizacion_descuento
  for each statement execute function app.tg_bloquear_borrado();

drop function if exists app.tg_autorizacion_descuento_solo_purga();
drop function if exists app.autorizacion_descuento_purgable(timestamptz, timestamptz);
commit;
