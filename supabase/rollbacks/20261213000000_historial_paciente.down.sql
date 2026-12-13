-- Reversión manual de 20261213000000_historial_paciente.sql.
-- Uso (solo desarrollo): psql "$DB_URL" -f supabase/rollbacks/20261213000000_historial_paciente.down.sql
-- y luego borrar la fila de supabase_migrations.schema_migrations con version = '20261213000000'.
begin;
drop function if exists public.historial_paciente(bigint, text, date, date);
commit;
