-- pgTAP — TITA-254: agenda de citas (horario, bloqueos, citas, RPC y RLS).
-- La concurrencia real (sesiones simultáneas) va en agenda_concurrencia.sh;
-- aquí se prueba el índice único de cupo que la sostiene.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(44);

-- ---------------------------------------------------------------------------
-- Estructura y privilegios
-- ---------------------------------------------------------------------------
select has_table('public', 'cita', 'existe public.cita');
select has_table('public', 'agenda_horario', 'existe public.agenda_horario');
select has_table('public', 'agenda_bloqueo', 'existe public.agenda_bloqueo');
select ok(
  (select bool_and(c.relrowsecurity) from pg_class c
   where c.oid in ('public.cita'::regclass, 'public.agenda_horario'::regclass, 'public.agenda_bloqueo'::regclass)),
  'las tres tablas tienen RLS'
);
select ok(
  not has_table_privilege('authenticated', 'public.cita', 'insert')
  and not has_table_privilege('authenticated', 'public.cita', 'update')
  and not has_table_privilege('authenticated', 'public.cita', 'delete')
  and not has_table_privilege('anon', 'public.cita', 'select'),
  'cita: authenticated solo lee; anon nada (se escribe por RPC)'
);

-- ---------------------------------------------------------------------------
-- Datos
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-e254-000000000001', 'admin.t254@ejemplo.test'),
  ('00000000-0000-4000-e254-000000000002', 'dueno.t254@ejemplo.test'),
  ('00000000-0000-4000-e254-000000000003', 'recepcion.t254@ejemplo.test'),
  ('00000000-0000-4000-e254-000000000004', 'tecnico.eco.t254@ejemplo.test'),
  ('00000000-0000-4000-e254-000000000005', 'tecnico.rx.t254@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area, registro_profesional) values
  ('00000000-0000-4000-e254-000000000001', 'Admin T254 Prueba', 'admin', null, null),
  ('00000000-0000-4000-e254-000000000002', 'Dueño T254 Prueba', 'dueno', null, null),
  ('00000000-0000-4000-e254-000000000003', 'Recepción T254 Prueba', 'recepcion', null, null),
  ('00000000-0000-4000-e254-000000000004', 'Técnico ECO T254', 'tecnico', 'ECO', 'PRUEBA-ECO-254'),
  ('00000000-0000-4000-e254-000000000005', 'Técnico RX T254', 'tecnico', 'RX', 'PRUEBA-RX-254');

insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono, direccion) values
  ('PASAPORTE', 'T254TEST01', 'Ana', 'Agenda Ficticia', 'F', date '1991-03-03', '0990000254', 'Calle Ficticia 254');
insert into public.servicio (codigo, nombre, area, precio, tiempo_entrega, horas_estimadas) values
  ('TEST-T254-ECO', 'Ecografía T254', 'ECO', 30.00, 'RUTINA', 24),
  ('TEST-T254-RX',  'Rayos X T254',   'RX',  15.00, 'RUTINA', 24),
  ('TEST-T254-LAB', 'Laboratorio T254', 'LAB', 10.00, 'RUTINA', 24);

-- Fechas de prueba: lunes de la semana próxima y el siguiente.
create temp table t_f on commit drop as
select (app.hoy() + 7 + ((8 - extract(isodow from app.hoy() + 7)::int) % 7)) as lunes,
       (app.hoy() + 14 + ((8 - extract(isodow from app.hoy() + 14)::int) % 7)) as lunes2;
grant select on t_f to authenticated;
create temp table t_id (k text primary key, v bigint not null) on commit drop;
grant select, insert on t_id to authenticated;

create function pg_temp.como(p_uid text) returns void language sql
as $$ select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p_uid), true) $$;
grant execute on function pg_temp.como(text) to authenticated;

create function pg_temp.s(p text) returns bigint language sql as $$ select id from public.servicio where codigo = 'TEST-T254-' || p $$;
grant execute on function pg_temp.s(text) to authenticated;
create function pg_temp.pac() returns bigint language sql as $$ select id from public.paciente where identificacion = 'T254TEST01' $$;
grant execute on function pg_temp.pac() to authenticated;

-- Índice único de cupo (como postgres, sin RPC)
insert into public.cita (area, fecha, hora, duracion_min, servicio_id, nombre_rapido, telefono_rapido)
values ('ECO', date '2099-01-01', time '08:00', 30, (select id from public.servicio where codigo = 'TEST-T254-ECO'), 'Prueba', '0990000001');
select throws_ok(
  $$ insert into public.cita (area, fecha, hora, duracion_min, servicio_id, nombre_rapido, telefono_rapido)
     values ('ECO', date '2099-01-01', time '08:00', 30, (select id from public.servicio where codigo = 'TEST-T254-ECO'), 'Otra', '0990000002') $$,
  '23505', null, 'el índice único impide dos citas activas en el mismo cupo'
);
select throws_ok(
  $$ insert into public.cita (area, fecha, hora, duracion_min, servicio_id)
     values ('ECO', date '2099-01-02', time '08:00', 30, (select id from public.servicio where codigo = 'TEST-T254-ECO')) $$,
  '23514', null, 'sin paciente, el registro rápido exige nombre y teléfono'
);

-- ---------------------------------------------------------------------------
-- Horario y bloqueos
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.como('00000000-0000-4000-e254-000000000003');
select throws_ok(
  $$ select public.guardar_horario_agenda(null, 'ECO', 1, time '08:00', time '10:00', 30) $$,
  '42501', null, 'recepción no puede configurar el horario'
);

select pg_temp.como('00000000-0000-4000-e254-000000000001');
insert into t_id select 'h_eco', public.guardar_horario_agenda(null, 'ECO', 1, time '08:00', time '10:00', 30);
select pg_temp.como('00000000-0000-4000-e254-000000000002');
insert into t_id select 'h_rx', public.guardar_horario_agenda(null, 'RX', 1, time '08:00', time '09:00', 20);
select ok((select count(*) = 2 from t_id), 'admin y dueño configuran horarios');
select throws_ok(
  $$ select public.guardar_horario_agenda(null, 'ECO', 1, time '09:00', time '11:00', 30) $$,
  '23P01', null, 'un horario que se cruza con otro activo del mismo día y área se rechaza'
);
select throws_ok(
  $$ select public.guardar_horario_agenda(null, 'LAB', 1, time '09:00', time '11:00', 30) $$,
  '22023', null, 'la agenda solo admite ECO y RX'
);

select pg_temp.como('00000000-0000-4000-e254-000000000001');
-- Feriado en lunes2 (todas las áreas) y bloqueo de 09:00-09:30 ECO el lunes.
insert into t_id select 'b_fer', public.guardar_bloqueo_agenda(null, null, (select lunes2 from t_f), null, null, 'Feriado de prueba');
insert into t_id select 'b_eco', public.guardar_bloqueo_agenda(null, 'ECO', (select lunes from t_f), time '09:00', time '09:30', 'Mantenimiento del equipo');
select throws_ok(
  $$ select public.guardar_bloqueo_agenda(null, 'ECO', (select lunes from t_f), null, null, '  ') $$,
  '22023', null, 'un bloqueo sin motivo se rechaza'
);
select pg_temp.como('00000000-0000-4000-e254-000000000003');
select is(
  (select array_agg(c.hora::text order by c.hora) from public.cupos_agenda('ECO', (select lunes from t_f)) c),
  array['08:00:00', '08:30:00', '09:00:00', '09:30:00'],
  'cupos_agenda genera 4 cupos de 30 min entre 08:00 y 10:00'
);
select is(
  (select bool_or(c.bloqueado) from public.cupos_agenda('ECO', (select lunes from t_f)) c where c.hora = time '09:00'),
  true, 'el cupo de 09:00 sale bloqueado por el bloqueo de ECO'
);
select is(
  (select count(*)::int from public.cupos_agenda('RX', (select lunes from t_f)) c),
  3, 'RX: 3 cupos de 20 min entre 08:00 y 09:00'
);

-- ---------------------------------------------------------------------------
-- Agendar
-- ---------------------------------------------------------------------------
insert into t_id select 'c1', public.agendar_cita('ECO', (select lunes from t_f), time '08:00', pg_temp.s('ECO'), pg_temp.pac(), null, null, 'Primera vez');
select ok((select v from t_id where k = 'c1') is not null, 'recepción agenda con un paciente existente');

select throws_ok(
  $$ select public.agendar_cita('ECO', (select lunes from t_f), time '08:00', pg_temp.s('ECO'), pg_temp.pac()) $$,
  '23505', null, 'cupo doble sin forzar se rechaza'
);
select throws_ok(
  $$ select public.agendar_cita('ECO', (select lunes from t_f), time '08:00', pg_temp.s('ECO'), pg_temp.pac(), null, null, null, true) $$,
  '22023', null, 'forzar sin motivo se rechaza'
);
insert into t_id select 'c_forz', public.agendar_cita('ECO', (select lunes from t_f), time '08:00', pg_temp.s('ECO'), null, 'Pedro Rápido', '0991112233', null, true, 'Urgencia médica');
select ok(
  (select forzada and motivo_forzado = 'Urgencia médica' from public.cita where id = (select v from t_id where k = 'c_forz')),
  'forzar con motivo permite el cupo doble y lo marca forzada'
);
select throws_ok(
  $$ select public.agendar_cita('ECO', (select lunes from t_f), time '08:15', pg_temp.s('ECO'), pg_temp.pac()) $$,
  '22023', null, 'una hora fuera de la rejilla del horario se rechaza'
);
select throws_ok(
  $$ select public.agendar_cita('ECO', (select lunes from t_f), time '09:00', pg_temp.s('ECO'), pg_temp.pac()) $$,
  '23P01', null, 'un cupo bloqueado se rechaza'
);
select throws_ok(
  $$ select public.agendar_cita('ECO', (select lunes2 from t_f), time '08:00', pg_temp.s('ECO'), pg_temp.pac()) $$,
  '23P01', null, 'un feriado (bloqueo de todas las áreas) rechaza el cupo'
);
select throws_ok(
  $$ select public.agendar_cita('ECO', (select lunes from t_f), time '08:30', pg_temp.s('ECO'), null, 'Solo Nombre', null) $$,
  '22023', null, 'registro rápido sin teléfono se rechaza'
);
select throws_ok(
  $$ select public.agendar_cita('ECO', app.hoy() - 1, time '08:00', pg_temp.s('ECO'), pg_temp.pac()) $$,
  '22023', null, 'no se agenda en fechas pasadas'
);
select throws_ok(
  $$ select public.agendar_cita('ECO', (select lunes from t_f), time '08:30', pg_temp.s('RX'), pg_temp.pac()) $$,
  '22023', null, 'el servicio debe ser del área de la cita'
);
insert into t_id select 'c2', public.agendar_cita('ECO', (select lunes from t_f), time '08:30', pg_temp.s('ECO'), null, '  Rosa   Rápida ', '0994445566', 'Sin cédula a mano');
select is(
  (select nombre_rapido from public.cita where id = (select v from t_id where k = 'c2')),
  'Rosa Rápida', 'el registro rápido normaliza los espacios del nombre'
);
select is(
  (select c.citas from public.cupos_agenda('ECO', (select lunes from t_f)) c where c.hora = time '08:00'),
  2, 'cupos_agenda cuenta la cita normal y la forzada del cupo de 08:00'
);

-- ---------------------------------------------------------------------------
-- Estados
-- ---------------------------------------------------------------------------
select is(public.cambiar_estado_cita((select v from t_id where k = 'c1'), 'CONFIRMADA'), 'CONFIRMADA', 'AGENDADA → CONFIRMADA');
select throws_ok(
  $$ select public.cambiar_estado_cita((select v from t_id where k = 'c1'), 'AGENDADA') $$,
  '22023', null, 'no se vuelve a AGENDADA'
);
select is(public.cambiar_estado_cita((select v from t_id where k = 'c_forz'), 'NO_ASISTIO', 'No llegó'), 'NO_ASISTIO', 'AGENDADA → NO_ASISTIO');
select throws_ok(
  $$ select public.cambiar_estado_cita((select v from t_id where k = 'c_forz'), 'LLEGO') $$,
  '55000', null, 'NO_ASISTIO es final'
);

-- ---------------------------------------------------------------------------
-- Llegó → Crear orden
-- ---------------------------------------------------------------------------
select throws_ok(
  $$ select public.crear_orden_de_cita((select v from t_id where k = 'c2')) $$,
  '22023', null, 'una cita de registro rápido necesita al paciente registrado para crear la orden'
);
insert into t_id select 'o1', (public.crear_orden_de_cita((select v from t_id where k = 'c1')) ->> 'orden_id')::bigint;
select ok(
  (select estado = 'LLEGO' and orden_id = (select v from t_id where k = 'o1') from public.cita where id = (select v from t_id where k = 'c1')),
  'crear_orden_de_cita deja la cita LLEGO y vinculada a la orden'
);
select throws_ok(
  $$ select public.crear_orden_de_cita((select v from t_id where k = 'c1')) $$,
  '23505', null, 'una cita ya convertida no crea una segunda orden'
);
select throws_ok(
  $$ select public.cambiar_estado_cita((select v from t_id where k = 'c1'), 'CANCELADA') $$,
  '55000', null, 'una cita con orden ya no cambia de estado'
);
select is(
  (select count(*)::int from public.orden o where o.id = (select v from t_id where k = 'o1')), 1, 'queda una sola orden para la cita'
);
select ok(
  (select d.con_cita from public.turno_dia d where d.orden_id = (select v from t_id where k = 'o1') and d.area = 'ECO'),
  'el turno de la orden sale «con cita» en turno_dia'
);
insert into t_id select 'o2', (public.crear_orden_de_cita((select v from t_id where k = 'c2'), pg_temp.pac()) ->> 'orden_id')::bigint;
select is(
  (select paciente_id from public.cita where id = (select v from t_id where k = 'c2')), pg_temp.pac(),
  'una cita rápida toma el paciente registrado al crear la orden'
);

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
select pg_temp.como('00000000-0000-4000-e254-000000000004');
select ok((select count(*) > 0 from public.cita where area = 'ECO' and fecha = (select lunes from t_f)), 'técnico de ECO ve las citas de ECO');
select throws_ok(
  $$ select public.agendar_cita('ECO', (select lunes from t_f), time '09:30', pg_temp.s('ECO'), pg_temp.pac()) $$,
  '42501', null, 'el técnico no agenda'
);
select pg_temp.como('00000000-0000-4000-e254-000000000005');
select is((select count(*)::int from public.cita where area = 'ECO'), 0, 'técnico de RX no ve citas de ECO');
select pg_temp.como('00000000-0000-4000-e254-000000000002');
select ok((select count(*) >= 3 from public.cita), 'el dueño ve todas las citas');
select throws_ok(
  $$ insert into public.cita (area, fecha, hora, duracion_min, servicio_id, nombre_rapido, telefono_rapido)
     values ('ECO', date '2099-02-02', time '08:00', 30, pg_temp.s('ECO'), 'X', '1') $$,
  '42501', null, 'no se escribe cita directo, solo por RPC'
);

reset role;
set local role anon;
select throws_ok($$ select count(*) from public.cita $$, '42501', null, 'anon no lee citas');
reset role;

select * from finish();
rollback;
