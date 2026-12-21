-- Reversión de supabase/migrations/20261220060000_turno_dia.sql (TITA-239).
-- Uso: psql "$DB_URL" -f supabase/rollbacks/20261220060000_turno_dia.down.sql
-- y luego borrar la fila de supabase_migrations.schema_migrations con version = '20261220060000'.
-- Solo lectura: no hay datos que conservar.
begin;

drop view public.turno_dia;

commit;
