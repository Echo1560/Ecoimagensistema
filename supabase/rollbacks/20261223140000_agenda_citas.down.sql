-- Reversión de supabase/migrations/20261223140000_agenda_citas.sql (TITA-254).
-- Uso: psql "$DB_URL" -f supabase/rollbacks/20261223140000_agenda_citas.down.sql
-- y luego borrar la fila de supabase_migrations.schema_migrations con version = '20261223140000'.
-- ATENCIÓN: borra las citas, horarios y bloqueos.
begin;

-- turno_dia sin con_cita (misma definición que 20261221060000)
drop view public.turno_dia;
create view public.turno_dia
with (security_invoker = true)
as
select
  t.id, t.codigo as turno, t.numero, t.area, t.fecha, t.created_at as hora, t.orden_id,
  o.codigo as orden_codigo, o.estado_pago, o.paciente_id,
  p.nombres as paciente_nombres, p.apellidos as paciente_apellidos, p.identificacion as paciente_identificacion,
  x.servicios, x.estudios, x.estudios_anulados,
  case
    when x.estudios = x.estudios_anulados              then 'ANULADO'
    when o.estado_pago = 'PENDIENTE'                    then 'POR_PAGAR'
    when x.en_proceso > 0                               then 'EN_ATENCION'
    when x.pendientes = x.estudios - x.estudios_anulados then 'EN_ESPERA'
    when x.entregados = x.estudios - x.estudios_anulados then 'ENTREGADO'
    when x.pendientes = 0                               then 'LISTO'
    else 'EN_ATENCION'
  end as estado,
  t.llamado_at, t.llamados, t.no_se_presento_at
from public.turno t
join public.orden o on o.id = t.orden_id
join public.paciente_basico p on p.id = o.paciente_id
cross join lateral (
  select
    array_agg(s.nombre order by e.id) as servicios,
    count(*)::int as estudios,
    count(*) filter (where e.estado = 'ANULADO')::int as estudios_anulados,
    count(*) filter (where e.estado = 'PENDIENTE')::int as pendientes,
    count(*) filter (where e.estado in ('EN_PROCESO', 'POR_VALIDAR'))::int as en_proceso,
    count(*) filter (where e.estado = 'ENTREGADO')::int as entregados
  from public.estudio e
  join public.servicio s on s.id = e.servicio_id
  where e.orden_id = t.orden_id and e.area = t.area
) x
where t.fecha = app.hoy() and x.estudios > 0;
revoke all on public.turno_dia from public, anon, authenticated;
grant select on public.turno_dia to authenticated;

drop function public.crear_orden_de_cita(bigint, bigint);
drop function public.cambiar_estado_cita(bigint, text, text);
drop function public.agendar_cita(text, date, time, bigint, bigint, text, text, text, boolean, text);
drop function public.guardar_bloqueo_agenda(bigint, text, date, time, time, text, boolean);
drop function public.guardar_horario_agenda(bigint, text, int, time, time, int, boolean);
drop function public.cupos_agenda(text, date);
drop table public.cita;
drop table public.agenda_bloqueo;
drop table public.agenda_horario;

commit;
