-- Reversión manual de 20261207040000_estados_resultados_lab.sql (solo desarrollo).
-- Borra parámetros, rangos, resultados y firmas de validación.
begin;
drop view if exists public.estudio_atrasado;
drop view if exists public.bandeja_estudio;
drop function if exists public.resultados_estudio(bigint);
drop function if exists public.guardar_resultados(bigint, jsonb);
drop function if exists public.validar_estudio(bigint);
drop function if exists public.cambiar_estado(bigint, text);
drop function if exists app.bloquear_estudio(bigint);
drop function if exists app.exigir_area_estudio(bigint);
drop table if exists public.resultado_lab;
drop function if exists app.tg_resultado_lab_calcular();
drop function if exists app.paciente_de_estudio(bigint);
drop function if exists app.rango_aplicable(bigint, text, int);
drop table if exists public.rango_referencia;
drop function if exists app.tg_rango_referencia_validar();
drop table if exists public.parametro_lab;
drop function if exists app.tg_parametro_lab_validar();
drop trigger if exists estudio_transicion on public.estudio;
drop function if exists app.tg_estudio_transicion();
alter table public.estudio
  drop constraint if exists estudio_validacion_segun_estado,
  drop constraint if exists estudio_validacion_completa,
  drop column if exists iniciado_at,
  drop column if exists iniciado_por,
  drop column if exists validado_at,
  drop column if exists validado_por,
  drop column if exists validado_nombre,
  drop column if exists validado_registro,
  drop column if exists entregado_at,
  drop column if exists entregado_por;
comment on column public.estudio.estado is 'PENDIENTE | EN_PROCESO | POR_VALIDAR | COMPLETADO | ENTREGADO | ANULADO. Las transiciones se implementan en M3-01.';
commit;
