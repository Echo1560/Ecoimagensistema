-- Reversión manual de 20261202220000_adjunto_orden.sql.
-- Uso (solo desarrollo): psql "$DB_URL" -f supabase/rollbacks/20261202220000_adjunto_orden.down.sql
-- y luego borrar la fila de supabase_migrations.schema_migrations con version = '20261202220000'.
-- El bucket `adjuntos-orden` se conserva (Storage no permite borrarlo por SQL): bórrelo
-- desde la API de Storage si hace falta.
begin;

drop trigger if exists orden_validar_adjunto on public.orden;
drop function if exists app.tg_orden_validar_adjunto();
drop policy if exists adjuntos_orden_select on storage.objects;
drop policy if exists adjuntos_orden_insert on storage.objects;
drop function if exists app.adjunto_orden_ruta_valida(text);
commit;
