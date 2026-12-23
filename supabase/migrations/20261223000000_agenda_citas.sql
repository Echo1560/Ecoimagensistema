-- =============================================================================
-- TITA-254 — Agenda de citas para Ecografía y Rayos X.
--   * agenda_horario : días/horas y duración del cupo por área (ECO, RX).
--   * agenda_bloqueo : feriados y bloqueos (día completo o rango de horas;
--                      area NULL = todas las áreas).
--   * cita           : cita agendada (paciente existente o registro rápido
--                      con nombre y teléfono), estados AGENDADA, CONFIRMADA,
--                      LLEGO, NO_ASISTIO, CANCELADA.
--   * Un cupo (área, fecha, hora) admite una sola cita activa: índice único
--     parcial (concurrencia). Forzar un cupo doble o fuera de horario exige
--     motivo y deja la cita marcada `forzada` (queda fuera del índice).
--   * Todo se escribe por RPC SECURITY DEFINER; las tablas son solo lectura.
--   * crear_orden_de_cita: «Llegó → Crear orden» en UNA transacción; vincula
--     cita y orden (orden_id único: una orden no se crea dos veces desde la
--     misma cita; el cobro sigue siendo el de la orden).
--   * turno_dia gana la columna con_cita.
-- Reversión: supabase/rollbacks/20261223000000_agenda_citas.down.sql
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Horario por área
-- ---------------------------------------------------------------------------
create table public.agenda_horario (
  id           bigint generated always as identity primary key,
  area         text not null references public.area (codigo) on update cascade on delete restrict
               constraint agenda_horario_area_valida check (area in ('ECO', 'RX')),
  dia_semana   smallint not null
               constraint agenda_horario_dia_valido check (dia_semana between 1 and 7),
  hora_inicio  time not null,
  hora_fin     time not null,
  duracion_min smallint not null
               constraint agenda_horario_duracion_valida check (duracion_min between 5 and 240),
  activo       boolean not null default true,
  created_at   timestamptz not null default now(),
  created_by   uuid default auth.uid(),
  updated_at   timestamptz not null default now(),
  constraint agenda_horario_rango_valido check (hora_fin > hora_inicio),
  constraint agenda_horario_cabe_cupo check (
    extract(epoch from (hora_fin - hora_inicio)) / 60 >= duracion_min
  )
);
comment on table public.agenda_horario is 'Horario de atención con cita por área y día de la semana (1 = lunes … 7 = domingo, ISO). Los cupos se generan cada duracion_min dentro de [hora_inicio, hora_fin). Solo admin/dueño lo cambian (RPC guardar_horario_agenda).';
create index agenda_horario_area_dia_idx on public.agenda_horario (area, dia_semana) where activo;
create trigger agenda_horario_updated_at before update on public.agenda_horario
  for each row execute function app.tg_set_updated_at();

-- ---------------------------------------------------------------------------
-- Feriados y bloqueos
-- ---------------------------------------------------------------------------
create table public.agenda_bloqueo (
  id          bigint generated always as identity primary key,
  area        text references public.area (codigo) on update cascade on delete restrict
              constraint agenda_bloqueo_area_valida check (area is null or area in ('ECO', 'RX')),
  fecha       date not null,
  hora_inicio time,
  hora_fin    time,
  motivo      text not null constraint agenda_bloqueo_motivo_presente check (btrim(motivo) <> ''),
  activo      boolean not null default true,
  created_at  timestamptz not null default now(),
  created_by  uuid default auth.uid(),
  updated_at  timestamptz not null default now(),
  constraint agenda_bloqueo_horas_juntas check (
    (hora_inicio is null and hora_fin is null)
    or (hora_inicio is not null and hora_fin is not null and hora_fin > hora_inicio)
  )
);
comment on table public.agenda_bloqueo is 'Feriados y bloqueos de agenda. area NULL = todas las áreas; sin horas = todo el día. Se desactiva (activo = false), no se borra.';
create index agenda_bloqueo_fecha_idx on public.agenda_bloqueo (fecha) where activo;
create trigger agenda_bloqueo_updated_at before update on public.agenda_bloqueo
  for each row execute function app.tg_set_updated_at();

-- ---------------------------------------------------------------------------
-- Cita
-- ---------------------------------------------------------------------------
create table public.cita (
  id                 bigint generated always as identity primary key,
  area               text not null references public.area (codigo) on update cascade on delete restrict
                     constraint cita_area_valida check (area in ('ECO', 'RX')),
  fecha              date not null,
  hora               time not null,
  duracion_min       smallint not null constraint cita_duracion_valida check (duracion_min between 5 and 240),
  servicio_id        bigint not null references public.servicio (id) on delete restrict,
  paciente_id        bigint references public.paciente (id) on delete restrict,
  nombre_rapido      text,
  telefono_rapido    text,
  nota               text,
  estado             text not null default 'AGENDADA'
                     constraint cita_estado_valido check (estado in ('AGENDADA', 'CONFIRMADA', 'LLEGO', 'NO_ASISTIO', 'CANCELADA')),
  forzada            boolean not null default false,
  motivo_forzado     text,
  motivo_cancelacion text,
  orden_id           bigint unique references public.orden (id) on delete restrict,
  created_at         timestamptz not null default now(),
  created_by         uuid default auth.uid(),
  updated_at         timestamptz not null default now(),
  constraint cita_contacto_presente check (
    paciente_id is not null
    or (nullif(btrim(nombre_rapido), '') is not null and nullif(btrim(telefono_rapido), '') is not null)
  ),
  constraint cita_forzada_con_motivo check (not forzada or nullif(btrim(motivo_forzado), '') is not null)
);
comment on table public.cita is 'Cita de Ecografía/Rayos X. Con paciente_id (existente) o registro rápido (nombre_rapido + telefono_rapido, obligatorios). orden_id queda lleno cuando se creó la orden desde la cita (crear_orden_de_cita).';
comment on column public.cita.forzada is 'true si se agendó sobre un cupo ocupado, bloqueado o fuera de horario; exige motivo_forzado y no cuenta en el índice de cupo único.';
create index cita_area_fecha_idx on public.cita (area, fecha);
create index cita_paciente_idx on public.cita (paciente_id) where paciente_id is not null;
create index cita_servicio_idx on public.cita (servicio_id);
-- Un cupo, una cita activa (la garantía de concurrencia vive en la base).
create unique index cita_cupo_unico_idx on public.cita (area, fecha, hora)
  where not forzada and estado in ('AGENDADA', 'CONFIRMADA', 'LLEGO');
create trigger cita_updated_at before update on public.cita
  for each row execute function app.tg_set_updated_at();

-- ---------------------------------------------------------------------------
-- RLS: lectura por rol; escritura solo por RPC
-- ---------------------------------------------------------------------------
alter table public.agenda_horario enable row level security;
alter table public.agenda_bloqueo enable row level security;
alter table public.cita enable row level security;

create policy agenda_horario_select on public.agenda_horario
  for select to authenticated using ((select app.rol_actual()) is not null);
create policy agenda_bloqueo_select on public.agenda_bloqueo
  for select to authenticated using ((select app.rol_actual()) is not null);
create policy cita_select on public.cita
  for select to authenticated
  using (
    (select app.rol_actual()) in ('admin', 'dueno', 'recepcion')
    or ((select app.rol_actual()) = 'tecnico' and area = (select app.area_actual()))
  );

revoke all on public.agenda_horario, public.agenda_bloqueo, public.cita from public, anon, authenticated;
grant select on public.agenda_horario, public.agenda_bloqueo, public.cita to authenticated;
revoke all on sequence public.agenda_horario_id_seq, public.agenda_bloqueo_id_seq, public.cita_id_seq from public, anon, authenticated;

select app.habilitar_auditoria('public.cita');
select app.habilitar_auditoria('public.agenda_horario');
select app.habilitar_auditoria('public.agenda_bloqueo');

-- ---------------------------------------------------------------------------
-- Cupos de un día (security invoker: aplica la RLS de quien consulta)
-- ---------------------------------------------------------------------------
create function public.cupos_agenda(p_area text, p_fecha date)
returns table (hora time, duracion_min int, citas int, bloqueado boolean, motivo_bloqueo text)
language sql
stable
security invoker
set search_path = ''
as $$
  select s.hora,
         s.duracion_min,
         (select count(*)::int from public.cita c
           where c.area = p_area and c.fecha = p_fecha and c.hora = s.hora
             and c.estado in ('AGENDADA', 'CONFIRMADA', 'LLEGO')),
         b.motivo is not null,
         b.motivo
  from (
    select distinct on (x.hora) x.hora, x.duracion_min
    from (
      select (h.hora_inicio + (g.n * h.duracion_min) * interval '1 minute')::time as hora,
             h.duracion_min::int as duracion_min
      from public.agenda_horario h
      cross join lateral generate_series(
        0, (floor(extract(epoch from (h.hora_fin - h.hora_inicio)) / 60 / h.duracion_min))::int - 1
      ) as g(n)
      where h.area = p_area and h.activo and h.dia_semana = extract(isodow from p_fecha)::int
    ) x
    order by x.hora
  ) s
  left join lateral (
    select bl.motivo
    from public.agenda_bloqueo bl
    where bl.activo and bl.fecha = p_fecha
      and (bl.area is null or bl.area = p_area)
      and (bl.hora_inicio is null or (s.hora >= bl.hora_inicio and s.hora < bl.hora_fin))
    order by bl.id
    limit 1
  ) b on true
  order by s.hora;
$$;
comment on function public.cupos_agenda(text, date) is 'Cupos del día para un área: hora, duración, citas activas en el cupo y si está bloqueado (feriado/bloqueo) con su motivo.';

-- ---------------------------------------------------------------------------
-- Horario y bloqueos (admin y dueño)
-- ---------------------------------------------------------------------------
create function public.guardar_horario_agenda(
  p_id           bigint,
  p_area         text,
  p_dia_semana   int,
  p_hora_inicio  time,
  p_hora_fin     time,
  p_duracion_min int,
  p_activo       boolean default true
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
  perform app.exigir_rol('admin');

  if p_area is null or p_area not in ('ECO', 'RX') then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'La agenda solo existe para Ecografía (ECO) y Rayos X (RX).';
  end if;
  if p_dia_semana is null or p_dia_semana not between 1 and 7
     or p_hora_inicio is null or p_hora_fin is null or p_hora_fin <= p_hora_inicio
     or p_duracion_min is null or p_duracion_min not between 5 and 240
     or extract(epoch from (p_hora_fin - p_hora_inicio)) / 60 < p_duracion_min then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Revise el horario: día de 1 a 7, la hora de fin debe ser posterior a la de inicio y caber al menos un cupo (5 a 240 minutos).';
  end if;
  if coalesce(p_activo, true) and exists (
    select 1 from public.agenda_horario h
    where h.area = p_area and h.dia_semana = p_dia_semana and h.activo
      and h.id is distinct from p_id
      and h.hora_inicio < p_hora_fin and p_hora_inicio < h.hora_fin
  ) then
    raise exception using errcode = '23P01', hint = 'CONFLICTO',
      message = 'Ese horario se cruza con otro ya configurado para el mismo día y área.';
  end if;

  if p_id is null then
    insert into public.agenda_horario (area, dia_semana, hora_inicio, hora_fin, duracion_min, activo)
    values (p_area, p_dia_semana, p_hora_inicio, p_hora_fin, p_duracion_min, coalesce(p_activo, true))
    returning id into v_id;
  else
    update public.agenda_horario
       set area = p_area, dia_semana = p_dia_semana, hora_inicio = p_hora_inicio,
           hora_fin = p_hora_fin, duracion_min = p_duracion_min, activo = coalesce(p_activo, true)
     where id = p_id
    returning id into v_id;
    if v_id is null then
      raise exception using errcode = 'P0002', hint = 'NO_ENCONTRADO', message = 'No se encontró el horario.';
    end if;
  end if;
  return v_id;
end;
$$;
comment on function public.guardar_horario_agenda(bigint, text, int, time, time, int, boolean) is 'Crea (p_id null) o actualiza un horario de agenda. Solo admin o dueño. Rechaza horarios que se cruzan en el mismo día y área.';

create function public.guardar_bloqueo_agenda(
  p_id          bigint,
  p_area        text,
  p_fecha       date,
  p_hora_inicio time,
  p_hora_fin    time,
  p_motivo      text,
  p_activo      boolean default true
)
returns bigint
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id     bigint;
  v_motivo text := nullif(btrim(p_motivo), '');
begin
  perform app.exigir_rol('admin');

  if (p_area is not null and p_area not in ('ECO', 'RX')) or p_fecha is null or v_motivo is null
     or (p_hora_inicio is null) <> (p_hora_fin is null)
     or (p_hora_inicio is not null and p_hora_fin <= p_hora_inicio) then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Revise el bloqueo: indique fecha y motivo; si pone horas, deben ser inicio y fin en orden.';
  end if;

  if p_id is null then
    insert into public.agenda_bloqueo (area, fecha, hora_inicio, hora_fin, motivo, activo)
    values (p_area, p_fecha, p_hora_inicio, p_hora_fin, v_motivo, coalesce(p_activo, true))
    returning id into v_id;
  else
    update public.agenda_bloqueo
       set area = p_area, fecha = p_fecha, hora_inicio = p_hora_inicio, hora_fin = p_hora_fin,
           motivo = v_motivo, activo = coalesce(p_activo, true)
     where id = p_id
    returning id into v_id;
    if v_id is null then
      raise exception using errcode = 'P0002', hint = 'NO_ENCONTRADO', message = 'No se encontró el bloqueo.';
    end if;
  end if;
  return v_id;
end;
$$;
comment on function public.guardar_bloqueo_agenda(bigint, text, date, time, time, text, boolean) is 'Crea (p_id null) o actualiza un feriado/bloqueo. p_area null = todas las áreas; sin horas = todo el día. Solo admin o dueño.';

-- ---------------------------------------------------------------------------
-- Agendar
-- ---------------------------------------------------------------------------
create function public.agendar_cita(
  p_area        text,
  p_fecha       date,
  p_hora        time,
  p_servicio_id bigint,
  p_paciente_id bigint default null,
  p_nombre      text default null,
  p_telefono    text default null,
  p_nota        text default null,
  p_forzar      boolean default false,
  p_motivo      text default null
)
returns bigint
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_nombre   text := nullif(btrim(regexp_replace(p_nombre, '\s+', ' ', 'g')), '');
  v_telefono text := nullif(btrim(p_telefono), '');
  v_nota     text := nullif(btrim(p_nota), '');
  v_motivo   text := nullif(btrim(p_motivo), '');
  v_forzar   boolean := coalesce(p_forzar, false);
  v_dur      int;
  v_en_horario boolean;
  v_bloqueo  text;
  v_ocupado  boolean;
  v_irregular boolean;
  v_id       bigint;
begin
  perform app.exigir_rol('admin', 'recepcion');

  if p_area is null or p_area not in ('ECO', 'RX') then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'La agenda solo existe para Ecografía (ECO) y Rayos X (RX).';
  end if;
  if p_fecha is null or p_hora is null then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO', message = 'Indique la fecha y la hora de la cita.';
  end if;
  if p_fecha < app.hoy() then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO', message = 'No se pueden agendar citas en fechas pasadas.';
  end if;
  if not exists (select 1 from public.servicio s where s.id = p_servicio_id and s.area = p_area and s.activo) then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Elija un servicio activo del área de la cita.';
  end if;
  if p_paciente_id is not null then
    if not exists (select 1 from public.paciente p where p.id = p_paciente_id) then
      raise exception using errcode = 'P0002', hint = 'NO_ENCONTRADO', message = 'No se encontró el paciente.';
    end if;
  elsif v_nombre is null or v_telefono is null then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Para un registro rápido, el nombre y el teléfono son obligatorios.';
  end if;
  if v_forzar and v_motivo is null then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO', message = 'Para forzar un cupo indique el motivo.';
  end if;

  -- Horario que contiene el cupo (la hora debe caer exactamente en la rejilla).
  select h.duracion_min into v_dur
  from public.agenda_horario h
  where h.area = p_area and h.activo and h.dia_semana = extract(isodow from p_fecha)::int
    and p_hora >= h.hora_inicio and p_hora + (h.duracion_min * interval '1 minute') <= h.hora_fin
    and mod(extract(epoch from (p_hora - h.hora_inicio))::int, h.duracion_min * 60) = 0
  order by h.hora_inicio
  limit 1;
  v_en_horario := v_dur is not null;

  select bl.motivo into v_bloqueo
  from public.agenda_bloqueo bl
  where bl.activo and bl.fecha = p_fecha and (bl.area is null or bl.area = p_area)
    and (bl.hora_inicio is null or (p_hora >= bl.hora_inicio and p_hora < bl.hora_fin))
  order by bl.id limit 1;

  v_ocupado := exists (
    select 1 from public.cita c
    where c.area = p_area and c.fecha = p_fecha and c.hora = p_hora
      and c.estado in ('AGENDADA', 'CONFIRMADA', 'LLEGO')
  );

  if not v_forzar then
    if not v_en_horario then
      raise exception using errcode = '22023', hint = 'FUERA_DE_HORARIO',
        message = 'Esa hora no es un cupo del horario del área. Elija un cupo de la agenda o fuerce la cita con un motivo.';
    end if;
    if v_bloqueo is not null then
      raise exception using errcode = '23P01', hint = 'CUPO_BLOQUEADO',
        message = 'Ese cupo está bloqueado: ' || v_bloqueo || '.';
    end if;
    if v_ocupado then
      raise exception using errcode = '23505', hint = 'CUPO_OCUPADO',
        message = 'Ese cupo ya tiene una cita. Elija otro o fuerce la cita con un motivo.';
    end if;
  end if;

  v_irregular := v_forzar and (v_ocupado or not v_en_horario or v_bloqueo is not null);

  begin
    insert into public.cita (area, fecha, hora, duracion_min, servicio_id, paciente_id,
                             nombre_rapido, telefono_rapido, nota, forzada, motivo_forzado)
    values (p_area, p_fecha, p_hora, coalesce(v_dur, 15), p_servicio_id, p_paciente_id,
            case when p_paciente_id is null then v_nombre end,
            case when p_paciente_id is null then v_telefono end,
            v_nota,
            v_irregular,
            case when v_irregular then v_motivo end)
    returning id into v_id;
  exception when unique_violation then
    -- Otra sesión tomó el cupo entre la verificación y el insert.
    raise exception using errcode = '23505', hint = 'CUPO_OCUPADO',
      message = 'Ese cupo ya tiene una cita. Elija otro o fuerce la cita con un motivo.';
  end;
  return v_id;
end;
$$;
comment on function public.agendar_cita(text, date, time, bigint, bigint, text, text, text, boolean, text) is 'Agenda una cita (admin, dueño, recepción). Paciente existente (p_paciente_id) o registro rápido (nombre y teléfono). Rechaza cupo ocupado, bloqueado o fuera de horario salvo p_forzar con p_motivo. Devuelve el id de la cita.';

-- ---------------------------------------------------------------------------
-- Estados
-- ---------------------------------------------------------------------------
create function public.cambiar_estado_cita(
  p_cita_id bigint,
  p_estado  text,
  p_motivo  text default null
)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_cita   public.cita%rowtype;
  v_motivo text := nullif(btrim(p_motivo), '');
begin
  perform app.exigir_rol('admin', 'recepcion');

  select * into v_cita from public.cita where id = p_cita_id for update;
  if not found then
    raise exception using errcode = 'P0002', hint = 'NO_ENCONTRADO', message = 'No se encontró la cita.';
  end if;
  if p_estado is null or p_estado not in ('CONFIRMADA', 'LLEGO', 'NO_ASISTIO', 'CANCELADA') then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Estado no permitido. Use CONFIRMADA, LLEGO, NO_ASISTIO o CANCELADA.';
  end if;
  if v_cita.orden_id is not null then
    raise exception using errcode = '55000', hint = 'ESTADO_INVALIDO',
      message = 'La cita ya tiene una orden creada; el avance sigue en la orden.';
  end if;
  if not ((v_cita.estado = 'AGENDADA'   and p_estado in ('CONFIRMADA', 'LLEGO', 'NO_ASISTIO', 'CANCELADA'))
       or (v_cita.estado = 'CONFIRMADA' and p_estado in ('LLEGO', 'NO_ASISTIO', 'CANCELADA'))
       or (v_cita.estado = 'LLEGO'      and p_estado in ('NO_ASISTIO', 'CANCELADA'))) then
    raise exception using errcode = '55000', hint = 'ESTADO_INVALIDO',
      message = 'No se puede pasar la cita de ' || v_cita.estado || ' a ' || p_estado || '.';
  end if;

  update public.cita
     set estado = p_estado,
         motivo_cancelacion = case when p_estado in ('CANCELADA', 'NO_ASISTIO') then v_motivo else motivo_cancelacion end
   where id = p_cita_id;
  return p_estado;
end;
$$;
comment on function public.cambiar_estado_cita(bigint, text, text) is 'Cambia el estado de una cita (admin, dueño, recepción): AGENDADA → CONFIRMADA | LLEGO | NO_ASISTIO | CANCELADA; CONFIRMADA → LLEGO | NO_ASISTIO | CANCELADA; LLEGO → NO_ASISTIO | CANCELADA. No aplica si ya tiene orden.';

-- ---------------------------------------------------------------------------
-- Llegó → Crear orden (una transacción)
-- ---------------------------------------------------------------------------
create function public.crear_orden_de_cita(
  p_cita_id     bigint,
  p_paciente_id bigint default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_cita     public.cita%rowtype;
  v_paciente bigint;
  v_orden    jsonb;
begin
  perform app.exigir_rol('admin', 'recepcion');

  select * into v_cita from public.cita where id = p_cita_id for update;
  if not found then
    raise exception using errcode = 'P0002', hint = 'NO_ENCONTRADO', message = 'No se encontró la cita.';
  end if;
  if v_cita.orden_id is not null then
    raise exception using errcode = '23505', hint = 'YA_VINCULADA',
      message = 'Esta cita ya tiene una orden creada; no se crea otra.';
  end if;
  if v_cita.estado not in ('AGENDADA', 'CONFIRMADA', 'LLEGO') then
    raise exception using errcode = '55000', hint = 'ESTADO_INVALIDO',
      message = 'No se puede crear la orden de una cita ' || v_cita.estado || '.';
  end if;

  v_paciente := coalesce(v_cita.paciente_id, p_paciente_id);
  if v_paciente is null then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'La cita es de registro rápido: registre al paciente completo antes de crear la orden.';
  end if;

  v_orden := public.crear_orden(v_paciente, array[v_cita.servicio_id], 'VENTANILLA');

  update public.cita
     set paciente_id = v_paciente, estado = 'LLEGO', orden_id = (v_orden ->> 'orden_id')::bigint
   where id = p_cita_id;

  return v_orden || jsonb_build_object('cita_id', p_cita_id);
end;
$$;
comment on function public.crear_orden_de_cita(bigint, bigint) is 'Llegó → Crear orden: bajo bloqueo de la cita crea la orden con su servicio (crear_orden), marca la cita LLEGO y la vincula (orden_id único: no se duplica). Para registro rápido hay que pasar p_paciente_id del paciente ya registrado. El cobro sigue el flujo normal de la orden.';

revoke execute on function public.cupos_agenda(text, date) from public, anon;
revoke execute on function public.guardar_horario_agenda(bigint, text, int, time, time, int, boolean) from public, anon;
revoke execute on function public.guardar_bloqueo_agenda(bigint, text, date, time, time, text, boolean) from public, anon;
revoke execute on function public.agendar_cita(text, date, time, bigint, bigint, text, text, text, boolean, text) from public, anon;
revoke execute on function public.cambiar_estado_cita(bigint, text, text) from public, anon;
revoke execute on function public.crear_orden_de_cita(bigint, bigint) from public, anon;
grant execute on function public.cupos_agenda(text, date) to authenticated;
grant execute on function public.guardar_horario_agenda(bigint, text, int, time, time, int, boolean) to authenticated;
grant execute on function public.guardar_bloqueo_agenda(bigint, text, date, time, time, text, boolean) to authenticated;
grant execute on function public.agendar_cita(text, date, time, bigint, bigint, text, text, text, boolean, text) to authenticated;
grant execute on function public.cambiar_estado_cita(bigint, text, text) to authenticated;
grant execute on function public.crear_orden_de_cita(bigint, bigint) to authenticated;

-- ---------------------------------------------------------------------------
-- turno_dia: marca «con cita»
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
  t.no_se_presento_at,
  exists (select 1 from public.cita c where c.orden_id = t.orden_id and c.area = t.area) as con_cita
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

comment on column public.turno_dia.con_cita is 'true si la orden de este turno nació de una cita de la agenda (TITA-254).';
