-- Reversión manual de 20261220080000_perfil_examen.sql (solo desarrollo).
-- Uso: psql "$DB_URL" -f supabase/rollbacks/20261220080000_perfil_examen.down.sql
-- y luego borrar la fila de supabase_migrations.schema_migrations con version = '20261220080000'.
-- Las tablas bloquean DELETE/TRUNCATE por trigger, pero DROP TABLE sí procede.
begin;

drop function public.expandir_perfil_examen(bigint);
drop function public.guardar_perfil_examen(bigint, text, bigint[], boolean);
drop table public.perfil_examen_servicio;
drop table public.perfil_examen;

commit;
