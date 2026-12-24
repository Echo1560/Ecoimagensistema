-- Reversión manual de 20261220120000_exportacion_reporte.sql (solo desarrollo).
-- Uso: psql "$DB_URL" -f supabase/rollbacks/20261220120000_exportacion_reporte.down.sql
-- y luego borrar la fila de supabase_migrations.schema_migrations con version = '20261220120000'.
begin;

drop function public.registrar_exportacion(text, date, date, text);
drop table public.exportacion_reporte;

commit;
