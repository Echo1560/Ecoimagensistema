-- Reversión de supabase/migrations/20261221120000_resultados_previos.sql (TITA-244).
-- Uso: psql "$DB_URL" -f supabase/rollbacks/20261221120000_resultados_previos.down.sql
-- y luego borrar la fila de supabase_migrations.schema_migrations con version = '20261221120000'.
-- Solo lectura: no hay datos que conservar.
begin;
drop function public.tendencia_lab_paciente(bigint, int);
drop function public.resultados_previos(bigint, int);
drop function app.valores_validados_lab(bigint);
commit;
