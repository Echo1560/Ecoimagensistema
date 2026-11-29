-- Reversión manual de 20261128190000_catalogo_servicios.sql.
-- Uso (solo desarrollo): psql "$DB_URL" -f supabase/rollbacks/20261128190000_catalogo_servicios.down.sql
-- y luego borrar la fila de supabase_migrations.schema_migrations con version = '20261128190000'.
-- Ojo: se pierde el catálogo (y los cambios de precio hechos por el admin).
-- Las filas de public.servicio que quedan en audit_log no se borran (es inmutable).
begin;

drop table if exists public.servicio;
drop function if exists app.tg_exigir_admin();

commit;
