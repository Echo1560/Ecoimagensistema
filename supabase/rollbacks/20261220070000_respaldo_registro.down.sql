-- Reversión de supabase/migrations/20261220070000_respaldo_registro.sql (TITA-251).
-- Uso: psql "$DB_URL" -f supabase/rollbacks/20261220070000_respaldo_registro.down.sql
-- y luego borrar la fila de supabase_migrations.schema_migrations con version = '20261220070000'.
-- Se pierde el historial de corridas de respaldo (el log de texto sigue en respaldos/respaldo.log).
begin;
drop function if exists public.estado_respaldo();
drop table if exists app.instalacion_respaldo;
drop table if exists public.respaldo_ejecucion;
drop owned by respaldo_registro;
drop role if exists respaldo_registro;
commit;
