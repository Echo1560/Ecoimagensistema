-- =============================================================================
-- TITA-239 — Turnos del día y cola por área (Recepción, Dueño y Admin).
--   * public.turno_dia: una fila por turno de HOY (app.hoy(), Ecuador) con
--     paciente, servicios del área y un estado DERIVADO de los estudios de esa
--     orden en esa área. No hay estado nuevo en turno: el avance sigue saliendo
--     de estudio.estado.
--   * Prioridad del estado (decisión del Director, TITA-239):
--       ANULADO      todos los estudios del área están ANULADO
--       POR_PAGAR    orden.estado_pago = 'PENDIENTE' (P-10)
--       EN_ATENCION  algún estudio EN_PROCESO o POR_VALIDAR
--       EN_ESPERA    todos los vivos PENDIENTE
--       ENTREGADO    todos los vivos ENTREGADO
--       LISTO        todos los vivos COMPLETADO o ENTREGADO (al menos uno COMPLETADO)
--       EN_ATENCION  resto: mezcla de PENDIENTE con COMPLETADO/ENTREGADO (el
--                    área ya empezó con esa orden y le falta algo).
--   * security_invoker: se aplica la RLS de quien consulta. turno, orden y
--     estudio ya admiten a admin y recepción, y al dueño por app.tiene_rol()
--     (TITA-234: el dueño cumple toda lista con 'admin'); el técnico solo ve
--     su área. Por eso no hace falta cambiar políticas.
-- Reversión: supabase/rollbacks/20261220060000_turno_dia.down.sql
-- =============================================================================

create view public.turno_dia
with (security_invoker = true)
as
select
  t.id,
  t.codigo                 as turno,
  t.numero,
  t.area,
  t.fecha,
  t.created_at             as hora,
  t.orden_id,
  o.codigo                 as orden_codigo,
  o.estado_pago,
  o.paciente_id,
  p.nombres                as paciente_nombres,
  p.apellidos              as paciente_apellidos,
  p.identificacion         as paciente_identificacion,
  x.servicios,
  x.estudios,
  x.estudios_anulados,
  case
    when x.estudios = x.estudios_anulados              then 'ANULADO'
    when o.estado_pago = 'PENDIENTE'                    then 'POR_PAGAR'
    when x.en_proceso > 0                               then 'EN_ATENCION'
    when x.pendientes = x.estudios - x.estudios_anulados then 'EN_ESPERA'
    when x.entregados = x.estudios - x.estudios_anulados then 'ENTREGADO'
    when x.pendientes = 0                               then 'LISTO'
    else 'EN_ATENCION'
  end                      as estado
from public.turno t
join public.orden o on o.id = t.orden_id
join public.paciente_basico p on p.id = o.paciente_id
cross join lateral (
  select
    array_agg(s.nombre order by e.id)                                   as servicios,
    count(*)::int                                                       as estudios,
    count(*) filter (where e.estado = 'ANULADO')::int                   as estudios_anulados,
    count(*) filter (where e.estado = 'PENDIENTE')::int                 as pendientes,
    count(*) filter (where e.estado in ('EN_PROCESO', 'POR_VALIDAR'))::int as en_proceso,
    count(*) filter (where e.estado = 'ENTREGADO')::int                 as entregados
  from public.estudio e
  join public.servicio s on s.id = e.servicio_id
  where e.orden_id = t.orden_id and e.area = t.area
) x
where t.fecha = app.hoy()
  and x.estudios > 0;

comment on view public.turno_dia is 'Turnos de hoy (app.hoy()) de todas las áreas, atendidos o no, con paciente, servicios del área y estado derivado (ANULADO | POR_PAGAR | EN_ATENCION | EN_ESPERA | LISTO | ENTREGADO). security_invoker: admin, dueño y recepción ven todos; el técnico, los de su área. Ordene por area, numero para la cola.';
comment on column public.turno_dia.turno is 'Código impreso del turno (LAB-001).';
comment on column public.turno_dia.hora is 'Momento en que se entregó el turno (creación de la orden).';
comment on column public.turno_dia.servicios is 'Nombres de los servicios de la orden en esta área (incluye los anulados), en el orden en que se agregaron.';
comment on column public.turno_dia.estudios is 'Cantidad de estudios de la orden en esta área.';
comment on column public.turno_dia.estudios_anulados is 'Cuántos de esos estudios están ANULADO.';
comment on column public.turno_dia.estado is 'ANULADO (todo el área anulada) > POR_PAGAR (orden PENDIENTE) > EN_ATENCION (algo EN_PROCESO/POR_VALIDAR, o mezcla de pendientes y terminados) > EN_ESPERA (todo PENDIENTE) > ENTREGADO (todo ENTREGADO) > LISTO (todo COMPLETADO/ENTREGADO). Los ANULADO sueltos no cuentan.';

revoke all on public.turno_dia from public, anon, authenticated;
grant select on public.turno_dia to authenticated;
