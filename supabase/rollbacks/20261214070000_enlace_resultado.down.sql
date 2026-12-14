-- Reversión manual de 20261214070000_enlace_resultado.sql (solo desarrollo).
-- Uso: psql "$DB_URL" -f supabase/rollbacks/20261214070000_enlace_resultado.down.sql
-- y luego borrar la fila de supabase_migrations.schema_migrations con version = '20261214070000'.
-- Restaura app.despachar_notificaciones sin enlace: vuelva a aplicar su definición
-- de 20261214060000_notificaciones.sql (sección "Despachador").
begin;

drop function public.descargar_resultado(text, date, bigint, bigint);
drop function public.abrir_enlace_resultado(text, date);
drop function public.estado_enlace_resultado(text);
drop function public.crear_enlace_resultado(bigint);
drop function app.informe_lab_vigente(bigint);
drop function app.respuesta_enlace_no_valido(text, timestamptz, integer);
drop function app.validar_enlace_resultado(text, date);
drop function app.enlace_para_notificacion(bigint);
drop function app.orden_tiene_resultados(bigint);
drop function app.hash_token_enlace(text);

drop table public.descarga_resultado;
drop table public.enlace_resultado;

delete from vault.secrets where name = 'enlaces_resultado_clave';

commit;
