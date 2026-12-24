-- Reversión de supabase/migrations/20261222010000_resumen_diario.sql (TITA-250).
-- Solo desarrollo. Borra las notificaciones RESUMEN_DIARIO (el bloqueo de
-- DELETE se desactiva dentro de esta transacción) y deja la cola como estaba.
begin;
select cron.unschedule('resumen-diario');

drop function if exists public.generar_resumen_diario(date);
drop function if exists public.resumen_diario(date);
drop function if exists public.configurar_hora_resumen_diario(time);
drop function if exists public.suscribir_resumen_diario(boolean);
drop function if exists public.mi_resumen_diario();
drop trigger if exists sesion_caja_resumen_diario on public.sesion_caja;
drop function if exists app.tg_resumen_al_cerrar_caja();
drop function if exists app.resumen_diario_programado();
drop function if exists app.generar_resumen_diario(date, text);
drop function if exists app.resumen_diario_datos(date);

alter table public.notificacion disable trigger notificacion_sin_delete;
delete from public.notificacion where tipo = 'RESUMEN_DIARIO';
alter table public.notificacion enable trigger notificacion_sin_delete;

alter policy notificacion_select_admin_recepcion on public.notificacion
  using ((select app.tiene_rol('admin', 'recepcion')));
drop index if exists public.notificacion_resumen_unico_idx;
drop index if exists public.notificacion_resumen_fecha_idx;
drop index if exists public.notificacion_usuario_id_idx;
alter table public.notificacion drop constraint notificacion_destino_segun_tipo;
alter table public.notificacion drop constraint notificacion_tipo_valido;
alter table public.notificacion add constraint notificacion_tipo_valido check (tipo in ('TURNO', 'RESULTADO'));
alter table public.notificacion
  drop column resumen_version,
  drop column resumen_fecha,
  drop column usuario_id,
  alter column orden_id set not null,
  alter column paciente_id set not null;

drop table public.suscripcion_resumen_diario;
drop table public.config_resumen_diario;
drop table public.resumen_diario;
commit;
-- Después: volver a aplicar app.contenido_notificacion (20261214060000) y
-- app.despachar_notificaciones (20261214080000), que funcionan sin las columnas nuevas.
