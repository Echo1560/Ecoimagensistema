-- Reversión manual de 20261220140000_datos_centro.sql.
-- Uso (solo desarrollo): psql "$DB_URL" -f supabase/rollbacks/20261220140000_datos_centro.down.sql
-- y luego borrar la fila de supabase_migrations.schema_migrations con version = '20261220140000'.
-- El bucket `centro` y sus archivos se conservan (Storage no permite borrarlos por SQL):
-- bórrelos desde la API de Storage si hace falta. La tabla tiene bloqueo de
-- DELETE/TRUNCATE, por eso se elimina con DROP TABLE.
begin;

drop function if exists public.actualizar_datos_centro(text, text, text, text, text, text, text);
drop function if exists public.datos_centro();
drop table if exists public.datos_centro;

drop policy if exists centro_insert_admin on storage.objects;
drop trigger if exists centro_validar_objeto on storage.objects;
drop function if exists app.tg_centro_validar_objeto();
drop function if exists app.datos_centro_logo_ruta_valida(text, boolean);
commit;
