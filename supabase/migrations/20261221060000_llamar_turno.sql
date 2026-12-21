-- =============================================================================
-- TITA-252 — Llamar turno, pantalla de sala y «No se presentó».
--   * turno: llamado_at / llamado_por (último llamado), llamados (contador),
--     no_se_presento_at / no_se_presento_por (reversible).
--   * turno_llamado: historial, una fila por cada llamado (se puede llamar
--     varias veces). Solo se escribe por RPC.
--   * RPC: llamar_turno, marcar_no_se_presento, deshacer_no_se_presento
--     (admin, dueño vía 'admin', recepción; el técnico solo su área) y
--     sala_llamados() para la TV (solo código, área y hora: sin datos del
--     paciente).
--   * turno_dia expone llamado_at, llamados y no_se_presento_at (al final, para
--     poder reemplazar la vista sin tocar el resto).
-- Reversión: supabase/rollbacks/20261221060000_llamar_turno.down.sql
-- =============================================================================

alter table public.turno
  add column llamado_at          timestamptz,
  add column llamado_por         uuid references auth.users (id) on delete restrict,
  add column llamados            integer not null default 0
             constraint turno_llamados_no_negativo check (llamados >= 0),
  add column no_se_presento_at   timestamptz,
  add column no_se_presento_por  uuid references auth.users (id) on delete restrict;
comment on column public.turno.llamado_at is 'Momento del último llamado del turno (null = nunca llamado).';
comment on column public.turno.llamado_por is 'Usuario que hizo el último llamado.';
comment on column public.turno.llamados is 'Cuántas veces se llamó el turno (historial en turno_llamado).';
comment on column public.turno.no_se_presento_at is 'Marca «No se presentó»: saca el turno de la cola. null = vigente. Reversible.';
comment on column public.turno.no_se_presento_por is 'Usuario que marcó «No se presentó».';

create table public.turno_llamado (
  id         bigint generated always as identity primary key,
  turno_id   bigint not null references public.turno (id) on delete restrict,
  area       text not null references public.area (codigo) on update cascade on delete restrict,
  llamado_at timestamptz not null default now(),
  llamado_por uuid not null references auth.users (id) on delete restrict
);
comment on table public.turno_llamado is 'Historial de llamados de turnos (uno por cada vez que se llama).';
create index turno_llamado_turno_idx on public.turno_llamado (turno_id);
create index turno_llamado_at_idx on public.turno_llamado (llamado_at desc);

revoke all on public.turno_llamado from anon, authenticated;
grant select on public.turno_llamado to authenticated;
-- Los privilegios por defecto de Supabase dan UPDATE (setval) sobre secuencias nuevas.
revoke all on sequence public.turno_llamado_id_seq from anon, authenticated;
grant usage on sequence public.turno_llamado_id_seq to authenticated;
alter table public.turno_llamado enable row level security;
create policy turno_llamado_select on public.turno_llamado
  for select to authenticated
  using ((select app.tiene_rol('admin', 'recepcion')) or area = (select app.area_actual()));
select app.habilitar_auditoria('public.turno_llamado');

-- ---------------------------------------------------------------------------
-- Comprobación común: turno de hoy y permiso sobre su área.
-- ---------------------------------------------------------------------------
create function app.turno_gestionable(p_turno_id bigint)
returns public.turno
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_t public.turno;
begin
  perform app.exigir_rol('admin', 'recepcion', 'tecnico');
  select * into v_t from public.turno where id = p_turno_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'El turno no existe.', hint = 'TURNO_NO_ENCONTRADO';
  end if;
  if app.rol_actual() = 'tecnico' and v_t.area is distinct from app.area_actual() then
    raise exception using errcode = '42501',
      message = 'No tiene permisos para realizar esta operación.', hint = 'PERMISO_DENEGADO';
  end if;
  if v_t.fecha <> app.hoy() then
    raise exception using errcode = '22023',
      message = 'Solo se pueden gestionar los turnos de hoy.', hint = 'TURNO_NO_ES_DE_HOY';
  end if;
  return v_t;
end;
$$;
revoke execute on function app.turno_gestionable(bigint) from public, anon;

create function public.llamar_turno(p_turno_id bigint)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_t   public.turno;
  v_now timestamptz := clock_timestamp();
begin
  perform app.exigir_rol('admin', 'recepcion', 'tecnico');
  v_t := app.turno_gestionable(p_turno_id);
  if v_t.no_se_presento_at is not null then
    raise exception using errcode = '22023',
      message = 'El turno está marcado como «No se presentó». Deshaga la marca para llamarlo.',
      hint = 'TURNO_AUSENTE';
  end if;
  insert into public.turno_llamado (turno_id, area, llamado_at, llamado_por)
  values (v_t.id, v_t.area, v_now, auth.uid());
  update public.turno
     set llamado_at = v_now, llamado_por = auth.uid(), llamados = llamados + 1
   where id = v_t.id;
  return jsonb_build_object('turno_id', v_t.id, 'codigo', v_t.codigo, 'area', v_t.area,
                            'llamado_at', v_now, 'llamados', v_t.llamados + 1);
end;
$$;
comment on function public.llamar_turno(bigint) is 'Llama un turno de hoy hacia su área (se puede repetir; queda historial). Roles: admin, recepción; técnico solo su área.';

create function public.marcar_no_se_presento(p_turno_id bigint)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_t public.turno;
begin
  perform app.exigir_rol('admin', 'recepcion', 'tecnico');
  v_t := app.turno_gestionable(p_turno_id);
  if v_t.no_se_presento_at is null then
    update public.turno set no_se_presento_at = now(), no_se_presento_por = auth.uid()
     where id = v_t.id;
  end if;
  return jsonb_build_object('turno_id', v_t.id, 'codigo', v_t.codigo, 'no_se_presento', true);
end;
$$;
comment on function public.marcar_no_se_presento(bigint) is 'Marca «No se presentó»: saca el turno de la cola. Reversible con deshacer_no_se_presento. Auditado.';

create function public.deshacer_no_se_presento(p_turno_id bigint)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_t public.turno;
begin
  perform app.exigir_rol('admin', 'recepcion', 'tecnico');
  v_t := app.turno_gestionable(p_turno_id);
  update public.turno set no_se_presento_at = null, no_se_presento_por = null
   where id = v_t.id;
  return jsonb_build_object('turno_id', v_t.id, 'codigo', v_t.codigo, 'no_se_presento', false);
end;
$$;
comment on function public.deshacer_no_se_presento(bigint) is 'Quita la marca «No se presentó» y devuelve el turno a la cola. Auditado.';

-- ---------------------------------------------------------------------------
-- Pantalla de sala: solo código, área y hora. Nunca datos del paciente.
-- Últimos 5 turnos llamados hoy (el más reciente primero), sin ausentes.
-- ---------------------------------------------------------------------------
create function public.sala_llamados()
returns table (codigo text, area text, llamado_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform app.exigir_rol('admin', 'recepcion');
  return query
    select t.codigo, t.area, t.llamado_at
      from public.turno t
     where t.fecha = app.hoy()
       and t.llamado_at is not null
       and t.no_se_presento_at is null
     order by t.llamado_at desc
     limit 5;
end;
$$;
comment on function public.sala_llamados() is 'Pantalla de sala (/sala): últimos 5 turnos llamados hoy {codigo, area, llamado_at}. Sin datos del paciente. Roles: admin, recepción.';

revoke execute on function public.llamar_turno(bigint), public.marcar_no_se_presento(bigint),
  public.deshacer_no_se_presento(bigint), public.sala_llamados() from public, anon;
grant execute on function public.llamar_turno(bigint), public.marcar_no_se_presento(bigint),
  public.deshacer_no_se_presento(bigint), public.sala_llamados() to authenticated;

-- ---------------------------------------------------------------------------
-- turno_dia: columnas nuevas al final.
-- ---------------------------------------------------------------------------
create or replace view public.turno_dia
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
  end                      as estado,
  t.llamado_at,
  t.llamados,
  t.no_se_presento_at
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

comment on column public.turno_dia.llamado_at is 'Último llamado del turno (null = nunca llamado).';
comment on column public.turno_dia.llamados is 'Cuántas veces se llamó.';
comment on column public.turno_dia.no_se_presento_at is 'Marca «No se presentó» (null = vigente).';
