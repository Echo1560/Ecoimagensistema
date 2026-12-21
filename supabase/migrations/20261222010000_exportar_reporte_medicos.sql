-- TITA-257: exportar a Excel el reporte por médico (seguimiento de TITA-242).
-- Amplía la bitácora de exportaciones (TITA-248) con el reporte 'MEDICOS', que exige
-- el mismo rol que la pantalla (reporte_medicos: admin y dueño).
-- Reversión: supabase/rollbacks/20261222010000_exportar_reporte_medicos.down.sql

alter table public.exportacion_reporte
  drop constraint exportacion_reporte_reporte_valido,
  add constraint exportacion_reporte_reporte_valido
    check (reporte in ('CAJA', 'EGRESOS', 'ESTADO_RESULTADOS', 'KARDEX', 'PANEL', 'MEDICOS'));

create or replace function public.registrar_exportacion(
  p_reporte text,
  p_desde   date default null,
  p_hasta   date default null,
  p_detalle text default null
)
returns bigint
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id bigint;
begin
  case p_reporte
    when 'CAJA' then perform app.exigir_rol('admin', 'recepcion');
    when 'EGRESOS' then perform app.exigir_rol('admin', 'recepcion');
    when 'ESTADO_RESULTADOS' then perform app.exigir_rol('admin');
    when 'PANEL' then perform app.exigir_rol('admin');
    when 'MEDICOS' then perform app.exigir_rol('admin', 'dueno');
    when 'KARDEX' then perform app.exigir_rol('admin', 'tecnico');
    else
      raise exception using
        errcode = '22023',
        message = 'El reporte indicado no es válido.',
        hint = 'DATOS_INVALIDOS';
  end case;

  if p_desde is not null and p_hasta is not null and p_desde > p_hasta then
    raise exception using
      errcode = '22023',
      message = 'La fecha inicial no puede ser posterior a la final.',
      hint = 'DATOS_INVALIDOS';
  end if;

  insert into public.exportacion_reporte (reporte, desde, hasta, detalle, usuario_id)
  values (p_reporte, p_desde, p_hasta, left(nullif(btrim(p_detalle), ''), 200), auth.uid())
  returning id into v_id;

  return v_id;
end;
$$;
comment on function public.registrar_exportacion(text, date, date, text) is 'Registra en la bitácora que el usuario exportó un reporte a Excel (CAJA, EGRESOS, ESTADO_RESULTADOS, KARDEX, PANEL, MEDICOS). Exige el mismo rol que la pantalla del reporte. Devuelve el id.';
