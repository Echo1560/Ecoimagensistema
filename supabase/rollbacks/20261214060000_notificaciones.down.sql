-- Reversión manual de 20261214060000_notificaciones.sql (solo desarrollo).
-- Uso: psql "$DB_URL" -f supabase/rollbacks/20261214060000_notificaciones.down.sql
-- y luego borrar la fila de supabase_migrations.schema_migrations con version = '20261214060000'.
-- Los secretos de Vault (notificaciones_url, notificaciones_secreto) no se tocan.
begin;

select cron.unschedule('enviar-notificaciones')
where exists (select 1 from cron.job where jobname = 'enviar-notificaciones');

drop function app.despachar_notificaciones(integer);
drop function app.reprogramar_notificacion(bigint, text);
drop function app.mensaje_respuesta(text);
drop function app.contenido_notificacion(bigint);

drop trigger estudio_notificar_resultado on public.estudio;
drop function app.tg_notificacion_resultado();
drop trigger orden_notificar_turno on public.orden;
drop function app.tg_notificacion_turno();

-- notificacion_sin_truncate / notificacion_sin_delete bloquean el borrado de
-- filas, no el DROP TABLE.
drop table public.notificacion;

commit;
