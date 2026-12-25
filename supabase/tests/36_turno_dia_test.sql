-- pgTAP — TITA-239: vista public.turno_dia (turnos de hoy y cola por área).
-- Estado derivado de los estudios de la orden en el área, RLS por rol
-- (admin, dueño y recepción todo; técnico su área) y solo turnos de hoy.
-- Los datos se insertan directo como postgres (sin RPC) para fijar cada
-- combinación de estados sin pasar por caja ni por las transiciones.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(29);

-- ---------------------------------------------------------------------------
-- Estructura y privilegios
-- ---------------------------------------------------------------------------
select has_view('public', 'turno_dia', 'existe la vista public.turno_dia');
select ok(
  (select 'security_invoker=true' = any (c.reloptions) from pg_class c
   where c.oid = 'public.turno_dia'::regclass),
  'turno_dia es security_invoker (aplica la RLS de quien consulta)'
);
select ok(
  not has_table_privilege('anon', 'public.turno_dia', 'select')
  and has_table_privilege('authenticated', 'public.turno_dia', 'select')
  and not has_table_privilege('authenticated', 'public.turno_dia', 'insert'),
  'turno_dia: solo lectura y solo para authenticated'
);

-- ---------------------------------------------------------------------------
-- Datos
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-e239-000000000001', 'admin.t239@ejemplo.test'),
  ('00000000-0000-4000-e239-000000000002', 'dueno.t239@ejemplo.test'),
  ('00000000-0000-4000-e239-000000000003', 'recepcion.t239@ejemplo.test'),
  ('00000000-0000-4000-e239-000000000004', 'tecnico.t239@ejemplo.test'),
  ('00000000-0000-4000-e239-000000000005', 'sinperfil.t239@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area, registro_profesional) values
  ('00000000-0000-4000-e239-000000000001', 'Admin T239 Prueba', 'admin', null, null),
  ('00000000-0000-4000-e239-000000000002', 'Dueño T239 Prueba', 'dueno', null, null),
  ('00000000-0000-4000-e239-000000000003', 'Recepción T239 Prueba', 'recepcion', null, null),
  ('00000000-0000-4000-e239-000000000004', 'Técnico T239 Prueba', 'tecnico', 'LAB', 'PRUEBA-LAB-239');

insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono, direccion) values
  ('PASAPORTE', 'T239TEST01', 'Tania', 'Turno Ficticia', 'F', date '1990-02-02', '0990000239', 'Calle Ficticia 239');
insert into public.servicio (codigo, nombre, area, precio, tiempo_entrega, horas_estimadas) values
  ('TEST-T239-LAB1', 'Laboratorio T239 uno', 'LAB', 10.00, 'RUTINA', 24),
  ('TEST-T239-LAB2', 'Laboratorio T239 dos', 'LAB', 12.00, 'RUTINA', 24),
  ('TEST-T239-ECO',  'Ecografía T239',      'ECO', 30.00, 'RUTINA', 24);

-- caso → orden de prueba
create temp table t_caso (caso text primary key, orden_id bigint not null) on commit drop;
grant select on t_caso to authenticated;

-- Crea una orden con estudios en los estados dados y un turno por área.
-- p_estudios: [["LAB1","PENDIENTE"], ["ECO","EN_PROCESO"], ...]
create function pg_temp.orden(p_caso text, p_pago text, p_estudios jsonb, p_fecha date default app.hoy())
returns bigint language plpgsql as $$
declare
  v_id   bigint;
  v_n    int := (select count(*) from t_caso) + 1;
  v_area text;
begin
  insert into public.orden (codigo, paciente_id, fecha, origen, subtotal, estado_pago,
                            anulado_at, motivo_anulacion)
  values ('ORD-9239' || lpad(v_n::text, 2, '0'),
          (select id from public.paciente where identificacion = 'T239TEST01'),
          p_fecha, 'VENTANILLA', 0, p_pago,
          case when p_pago = 'ANULADO' then now() end,
          case when p_pago = 'ANULADO' then 'Anulación de prueba' end)
  returning id into v_id;

  insert into public.estudio (orden_id, servicio_id, area, precio_unitario, estado, tiempo_entrega,
                              fecha_compromiso, validado_at, validado_por, validado_nombre, validado_registro)
  select v_id, s.id, s.area, s.precio, x ->> 1, 'RUTINA', now() + interval '1 day',
         case when x ->> 1 in ('COMPLETADO', 'ENTREGADO') then now() end,
         case when x ->> 1 in ('COMPLETADO', 'ENTREGADO') then '00000000-0000-4000-e239-000000000004'::uuid end,
         case when x ->> 1 in ('COMPLETADO', 'ENTREGADO') then 'Técnico T239 Prueba' end,
         case when x ->> 1 in ('COMPLETADO', 'ENTREGADO') then 'PRUEBA-LAB-239' end
  from jsonb_array_elements(p_estudios) with ordinality as e (x, pos)
  join public.servicio s on s.codigo = 'TEST-T239-' || (x ->> 0)
  order by e.pos;

  for v_area in select distinct e.area from public.estudio e where e.orden_id = v_id order by 1 loop
    insert into public.turno (orden_id, area, fecha, numero, codigo)
    values (v_id, v_area, p_fecha, 900 + v_n, v_area || '-' || (900 + v_n));
  end loop;

  insert into t_caso values (p_caso, v_id);
  return v_id;
end;
$$;

select pg_temp.orden('anulada',       'ANULADO',   '[["LAB1","ANULADO"],["LAB2","ANULADO"]]');
select pg_temp.orden('por_pagar',     'PENDIENTE', '[["LAB1","PENDIENTE"]]');
select pg_temp.orden('en_proceso',    'PAGADO',    '[["LAB1","EN_PROCESO"],["LAB2","PENDIENTE"]]');
select pg_temp.orden('por_validar',   'PAGADO',    '[["LAB1","POR_VALIDAR"],["LAB2","COMPLETADO"]]');
select pg_temp.orden('espera_parcial','PAGADO',    '[["LAB1","PENDIENTE"],["LAB2","ANULADO"]]');
select pg_temp.orden('listo',         'PAGADO',    '[["LAB1","COMPLETADO"],["LAB2","ENTREGADO"]]');
select pg_temp.orden('entregado',     'PAGADO',    '[["LAB1","ENTREGADO"],["LAB2","ANULADO"]]');
select pg_temp.orden('mezcla',        'PAGADO',    '[["LAB1","PENDIENTE"],["LAB2","COMPLETADO"]]');
-- Área anulada dentro de una orden viva y sin pagar: LAB anulado, ECO por pagar.
select pg_temp.orden('dos_areas',     'PENDIENTE', '[["LAB1","ANULADO"],["ECO","PENDIENTE"]]');
select pg_temp.orden('ayer',          'PAGADO',    '[["LAB1","PENDIENTE"]]', app.hoy() - 1);

create function pg_temp.estado(p_caso text, p_area text default 'LAB') returns text language sql as $$
  select d.estado from public.turno_dia d
  where d.orden_id = (select orden_id from t_caso where caso = p_caso) and d.area = p_area
$$;
grant execute on function pg_temp.estado(text, text) to authenticated;

create function pg_temp.mios() returns bigint language sql as $$
  select count(*) from public.turno_dia d where d.orden_id in (select orden_id from t_caso)
$$;
grant execute on function pg_temp.mios() to authenticated;

create function pg_temp.como(p_uid text) returns void language sql
as $$ select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated","amr":[{"method":"password","timestamp":1}]}', p_uid), true) $$;

-- ---------------------------------------------------------------------------
-- Estado derivado (como recepción)
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.como('00000000-0000-4000-e239-000000000003');

select is(pg_temp.estado('anulada'),        'ANULADO',     'todos los estudios del área ANULADO → ANULADO');
select is(pg_temp.estado('por_pagar'),      'POR_PAGAR',   'orden PENDIENTE de pago → POR_PAGAR');
select is(pg_temp.estado('en_proceso'),     'EN_ATENCION', 'algún estudio EN_PROCESO → EN_ATENCION');
select is(pg_temp.estado('por_validar'),    'EN_ATENCION', 'algún estudio POR_VALIDAR → EN_ATENCION');
select is(pg_temp.estado('espera_parcial'), 'EN_ESPERA',   'vivos PENDIENTE (con un anulado suelto) → EN_ESPERA');
select is(pg_temp.estado('listo'),          'LISTO',       'COMPLETADO + ENTREGADO → LISTO');
select is(pg_temp.estado('entregado'),      'ENTREGADO',   'vivos ENTREGADO (con un anulado suelto) → ENTREGADO');
select is(pg_temp.estado('mezcla'),         'EN_ATENCION', 'mezcla de PENDIENTE y COMPLETADO → EN_ATENCION');
select is(pg_temp.estado('dos_areas', 'LAB'), 'ANULADO',   'área anulada pesa más que el pago pendiente');
select is(pg_temp.estado('dos_areas', 'ECO'), 'POR_PAGAR', 'la otra área de la misma orden sigue POR_PAGAR');

select is(
  (select d.servicios from public.turno_dia d
   where d.orden_id = (select orden_id from t_caso where caso = 'espera_parcial')),
  array['Laboratorio T239 uno', 'Laboratorio T239 dos'],
  'servicios: nombres del área en el orden en que se agregaron (incluye anulados)'
);
select is(
  (select row(d.estudios, d.estudios_anulados, d.turno, d.paciente_nombres, d.paciente_apellidos, d.estado_pago)::text
   from public.turno_dia d where d.orden_id = (select orden_id from t_caso where caso = 'espera_parcial')),
  row(2, 1, 'LAB-905', 'Tania', 'Turno Ficticia', 'PAGADO')::text,
  'trae turno, paciente, conteos y estado_pago'
);
select is(
  (select count(*) from public.turno_dia d where d.orden_id = (select orden_id from t_caso where caso = 'ayer')),
  0::bigint,
  'un turno de ayer no sale'
);
select ok(
  not exists (select 1 from public.turno_dia d where d.fecha <> app.hoy()),
  'todas las filas son de hoy'
);
select is(pg_temp.mios(), 10::bigint, 'recepción ve los 10 turnos de hoy (9 LAB + 1 ECO)');

-- ---------------------------------------------------------------------------
-- RLS por rol
-- ---------------------------------------------------------------------------
select pg_temp.como('00000000-0000-4000-e239-000000000001');
select is(pg_temp.mios(), 10::bigint, 'admin ve todos los turnos de hoy');

select pg_temp.como('00000000-0000-4000-e239-000000000002');
select is(pg_temp.mios(), 10::bigint, 'dueño ve todos los turnos de hoy');
select is(pg_temp.estado('dos_areas', 'ECO'), 'POR_PAGAR', 'dueño ve los de todas las áreas');
select is(pg_temp.estado('listo'), 'LISTO', 'dueño ve el mismo estado derivado');

select pg_temp.como('00000000-0000-4000-e239-000000000004');
select is(pg_temp.mios(), 9::bigint, 'técnico de LAB ve solo los 9 turnos de su área');
select is(pg_temp.estado('dos_areas', 'ECO'), null, 'técnico de LAB no ve el turno de ECO');
select is(pg_temp.estado('en_proceso'), 'EN_ATENCION', 'técnico de LAB ve el estado de los suyos');
select ok(
  (select bool_and(d.paciente_nombres is not null) from public.turno_dia d
   where d.orden_id in (select orden_id from t_caso)),
  'técnico ve el nombre del paciente (vía paciente_basico)'
);

select pg_temp.como('00000000-0000-4000-e239-000000000005');
select is(pg_temp.mios(), 0::bigint, 'usuario sin perfil no ve turnos');

reset role;
update public.perfil_usuario set activo = false where id = '00000000-0000-4000-e239-000000000003';
set local role authenticated;
select pg_temp.como('00000000-0000-4000-e239-000000000003');
select is(pg_temp.mios(), 0::bigint, 'recepción inactiva no ve turnos');

reset role;
set local role anon;
select throws_ok(
  $$ select count(*) from public.turno_dia $$,
  '42501', null, 'anon no puede leer turno_dia'
);
reset role;

select * from finish();
rollback;
