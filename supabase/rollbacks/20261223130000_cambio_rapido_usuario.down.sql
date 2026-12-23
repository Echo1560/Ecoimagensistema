-- Reversión de supabase/migrations/20261223130000_cambio_rapido_usuario.sql (TITA-246).
-- Uso: psql "$DB_URL" -f supabase/rollbacks/20261223130000_cambio_rapido_usuario.down.sql
-- y luego borrar la fila de supabase_migrations.schema_migrations con version = '20261223130000'.
-- Se pierden los PIN, los navegadores registrados y el registro de cambios de usuario.
-- Las tablas bloquean DELETE/TRUNCATE, pero DROP TABLE no pasa por esos triggers.
begin;

drop function if exists public.olvidar_dispositivo(text);
drop function if exists public.verificar_pin_cambio(uuid, text, text);
drop function if exists public.usuarios_cambio_rapido(text);
drop function if exists public.eventos_cambio_usuario(timestamptz, int);
drop function if exists public.estado_pin();
drop function if exists public.quitar_pin();
drop function if exists public.definir_pin(text);
drop function if exists public.registrar_dispositivo(text);
drop function if exists app.hash_dispositivo(text);
drop function if exists app.exigir_sesion_con_contrasena();
drop function if exists app.inicio_con_contrasena();

drop table if exists app.evento_cambio_usuario;
drop table if exists app.dispositivo_usuario;
drop table if exists app.pin_usuario;

commit;
