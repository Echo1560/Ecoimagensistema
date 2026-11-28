-- Reversión manual de 20261128170000_exigir_rol_volatile.sql.
-- Uso (solo desarrollo): psql "$DB_URL" -f supabase/rollbacks/20261128170000_exigir_rol_volatile.down.sql
-- y luego borrar la fila de supabase_migrations.schema_migrations con version = '20261128170000'.
begin;

alter function app.exigir_rol(text[]) stable;

commit;
