-- Reversión manual de 20261205120000_archivo_estudio.sql.
-- Uso (solo desarrollo): psql "$DB_URL" -f supabase/rollbacks/20261205120000_archivo_estudio.down.sql
-- y luego borrar la fila de supabase_migrations.schema_migrations con version = '20261205120000'.
-- El bucket `estudios` y sus archivos se conservan (Storage no permite borrarlos por SQL):
-- bórrelos desde la API de Storage si hace falta. La tabla archivo_estudio tiene
-- bloqueo de DELETE/TRUNCATE, por eso se elimina con DROP TABLE.
begin;

grant insert, update, delete, truncate on public.audit_log, public.acceso_expediente to service_role;

drop function if exists public.acceder_archivo_estudio(bigint);
drop function if exists public.registrar_archivo_estudio(bigint, text, text);

drop trigger if exists estudios_proteger_reemplazo on storage.objects;
drop function if exists app.tg_estudios_proteger_reemplazo();
drop trigger if exists estudios_proteger_borrado on storage.objects;
drop function if exists app.tg_estudios_proteger_borrado();
drop table if exists public.archivo_estudio;

drop trigger if exists estudios_validar_objeto on storage.objects;
drop function if exists app.tg_estudios_validar_objeto();
drop policy if exists estudios_insert on storage.objects;

drop function if exists app.puede_ver_archivo_estudio(bigint);
drop function if exists app.puede_subir_archivo_estudio(bigint);
drop function if exists app.archivo_estudio_mime_coincide(text, text);
drop function if exists app.archivo_estudio_id_de_ruta(text);
drop function if exists app.archivo_estudio_ruta_valida(text);
commit;
