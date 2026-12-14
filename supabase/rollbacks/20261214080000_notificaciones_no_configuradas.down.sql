-- Reversión manual de 20261214080000_notificaciones_no_configuradas.sql (solo desarrollo).
-- Uso: psql "$DB_URL" -f supabase/rollbacks/20261214080000_notificaciones_no_configuradas.down.sql
-- y luego borrar la fila de supabase_migrations.schema_migrations con version = '20261214080000'.
-- Restaura app.despachar_notificaciones: vuelva a aplicar su definición de
-- 20261214070000_enlace_resultado.sql (sección "Despachador").
begin;

-- Las aparcadas vuelven a PENDIENTE (el despachador anterior las reintenta).
update public.notificacion set estado = 'PENDIENTE', proximo_intento_at = now()
where estado = 'NO_CONFIGURADA';

drop function app.reanudar_notificaciones_no_configuradas();
drop function app.codigo_respuesta(text);

alter table public.notificacion drop constraint notificacion_estado_valido;
alter table public.notificacion add constraint notificacion_estado_valido
  check (estado in ('PENDIENTE', 'ENVIANDO', 'ENVIADA', 'FALLIDA', 'CANCELADA'));

commit;
