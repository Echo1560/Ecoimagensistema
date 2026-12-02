-- Reversión manual de 20261202210000_anulacion_devolucion.sql.
-- Uso (solo desarrollo): psql "$DB_URL" -f supabase/rollbacks/20261202210000_anulacion_devolucion.down.sql
-- y luego borrar la fila de supabase_migrations.schema_migrations con version = '20261202210000'.
-- Las órdenes, estudios y recibos que quedaron ANULADOS conservan ese estado.
begin;

drop function if exists public.ordenes_paciente(bigint, int);
drop function if exists public.anular_orden(bigint, text);
drop table if exists public.devolucion;

commit;
