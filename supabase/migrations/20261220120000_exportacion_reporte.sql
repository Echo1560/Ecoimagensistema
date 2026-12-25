-- TITA-248 (recomendación #10): exportar reportes a Excel.
-- El archivo se genera en el navegador con lo que el usuario ya puede ver (mismas
-- RLS). Esta migración solo agrega la bitácora de exportaciones: quién exportó qué
-- reporte y de qué rango. Solo-agregar; solo el admin la lee.
-- Reversión: supabase/rollbacks/20261220120000_exportacion_reporte.down.sql

create table public.exportacion_reporte (
  id         bigint generated always as identity primary key,
  reporte    text not null
             constraint exportacion_reporte_reporte_valido
             check (reporte in ('CAJA', 'EGRESOS', 'ESTADO_RESULTADOS', 'KARDEX', 'PANEL')),
  desde      date,
  hasta      date,
  detalle    text
             constraint exportacion_reporte_detalle_largo check (length(detalle) <= 200),
  usuario_id uuid not null references auth.users (id) on delete restrict,
  fecha      timestamptz not null default now(),
  constraint exportacion_reporte_rango_coherente check (desde is null or hasta is null or desde <= hasta)
);
comment on table public.exportacion_reporte is 'Bitácora inmutable de exportaciones a Excel: usuario, reporte, rango de fechas y detalle (p. ej. el insumo del kardex). Solo la lee el admin.';

create index exportacion_reporte_fecha_idx on public.exportacion_reporte (fecha desc);
create index exportacion_reporte_usuario_id_idx on public.exportacion_reporte (usuario_id, fecha desc);

alter table public.exportacion_reporte enable row level security;
-- La secuencia de la PK nace con los privilegios por defecto de Supabase: authenticated
-- no debe poder hacer setval (ver TITA-218 y 32_privilegios_anon_test.sql).
revoke all on sequence public.exportacion_reporte_id_seq from anon, authenticated;
grant usage on sequence public.exportacion_reporte_id_seq to authenticated;
revoke all on public.exportacion_reporte from anon, authenticated;
revoke insert, update, delete, truncate on public.exportacion_reporte from service_role;
grant select on public.exportacion_reporte to authenticated;
create policy exportacion_reporte_select_admin on public.exportacion_reporte
  for select to authenticated
  using ((select app.es_admin()));
create trigger exportacion_reporte_sin_update
  before update on public.exportacion_reporte
  for each statement execute function app.tg_bloquear_modificacion();
select app.habilitar_auditoria('public.exportacion_reporte');

-- Registra una exportación. Cada reporte exige los mismos roles que la pantalla
-- (el dueño entra donde se pide 'admin' o 'tecnico', ver docs/convenciones-bd.md §5).
create function public.registrar_exportacion(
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
comment on function public.registrar_exportacion(text, date, date, text) is 'Registra en la bitácora que el usuario exportó un reporte a Excel (CAJA, EGRESOS, ESTADO_RESULTADOS, KARDEX, PANEL). Exige el mismo rol que la pantalla del reporte. Devuelve el id.';

revoke execute on function public.registrar_exportacion(text, date, date, text) from public, anon;
grant execute on function public.registrar_exportacion(text, date, date, text) to authenticated;
