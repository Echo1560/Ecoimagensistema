-- pgTAP — TITA-237: el reparto de ingresos por área del panel del negocio
-- excluye los estudios ANULADO. Si todos los estudios de la orden están
-- anulados, el monto va a sus áreas originales (no se pierde). En todos los
-- casos la suma por área = estado_resultados.ingresos.total.
-- Los movimientos se mueven a junio de 2020 para no mezclarse con el seed ni
-- con 34_panel_negocio_test (mayo de 2020).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(9);

-- Estructura y permisos (siguen como en TITA-235).
select is(
  (select prosecdef from pg_proc where oid = 'app.panel_movimientos(date, date)'::regprocedure),
  false, 'panel_movimientos sigue siendo interna (no SECURITY DEFINER)'
);
select is(
  (select proconfig from pg_proc where oid = 'app.panel_movimientos(date, date)'::regprocedure),
  array['search_path=""'], 'panel_movimientos mantiene search_path vacío'
);
select is_empty(
  $$ select r from unnest(array['public', 'anon', 'authenticated']) r
     where has_function_privilege(r, 'app.panel_movimientos(date,date)', 'execute') $$,
  'panel_movimientos no se puede ejecutar desde la API'
);

-- ---------------------------------------------------------------------------
-- Datos de prueba (ficticios)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-d237-000000000002', 'dueno.t237@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area) values
  ('00000000-0000-4000-d237-000000000002', 'Dueño T237 Prueba', 'dueno', null);
insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono, direccion) values
  ('PASAPORTE', 'T237TEST01', 'Ana', 'Anulada Ficticia', 'F', date '1985-01-01', '0990000237', 'Calle Ficticia 237');
insert into public.servicio (codigo, nombre, area, precio, tiempo_entrega, horas_estimadas) values
  ('TEST-T237-ECO', 'Ecografía de prueba T237', 'ECO', 30.00, 'RUTINA', 24),
  ('TEST-T237-LAB', 'Laboratorio de prueba T237', 'LAB', 10.00, 'RUTINA', 24),
  ('TEST-T237-RX',  'Rayos X de prueba T237', 'RX', 20.00, 'RUTINA', 24),
  ('TEST-T237-DEN', 'Dental de prueba T237', 'DEN', 15.00, 'RUTINA', 24);

create temp table t_p (n text primary key, r jsonb) on commit drop;
grant select, insert on t_p to authenticated;
create function pg_temp.orden(p_n text) returns bigint language sql
as $$ select (r ->> 'orden_id')::bigint from t_p where n = p_n $$;
grant execute on function pg_temp.orden(text) to authenticated;
create function pg_temp.srv(p_c text) returns bigint language sql
as $$ select id from public.servicio where codigo = p_c $$;
grant execute on function pg_temp.srv(text) to authenticated;

-- El dueño cobra:
--   E: ECO 30 + LAB 10 = 40 en efectivo; luego se anula el estudio de LAB.
--   F: RX 20 en efectivo; luego se anula la orden → devolución 20.
--   G: DEN 15 en efectivo; luego se anula su único estudio (sin devolución).
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-d237-000000000002","role":"authenticated"}', true);
select public.abrir_caja(0.00);
insert into t_p values ('E', public.crear_orden((select id from public.paciente where identificacion = 'T237TEST01'),
  array[pg_temp.srv('TEST-T237-ECO'), pg_temp.srv('TEST-T237-LAB')]));
insert into t_p values ('F', public.crear_orden((select id from public.paciente where identificacion = 'T237TEST01'),
  array[pg_temp.srv('TEST-T237-RX')]));
insert into t_p values ('G', public.crear_orden((select id from public.paciente where identificacion = 'T237TEST01'),
  array[pg_temp.srv('TEST-T237-DEN')]));
select public.registrar_pagos(pg_temp.orden('E'), '[{"metodo":"EFECTIVO","monto":"40.00"}]');
select public.registrar_pagos(pg_temp.orden('F'), '[{"metodo":"EFECTIVO","monto":"20.00"}]');
select public.registrar_pagos(pg_temp.orden('G'), '[{"metodo":"EFECTIVO","monto":"15.00"}]');
select public.anular_orden(pg_temp.orden('F'), 'Paciente no asistió (prueba T237)');
reset role;

update public.estudio set estado = 'ANULADO'
 where orden_id = pg_temp.orden('E') and area = 'LAB';
update public.estudio set estado = 'ANULADO' where orden_id = pg_temp.orden('G');

-- Llevar todo al 15 de junio de 2020 (hora Ecuador).
update public.orden set fecha = date '2020-06-15', created_at = timestamptz '2020-06-15 09:00:00-05'
 where id in (pg_temp.orden('E'), pg_temp.orden('F'), pg_temp.orden('G'));
update public.pago set created_at = timestamptz '2020-06-15 10:00:00-05'
 where orden_id in (pg_temp.orden('E'), pg_temp.orden('F'), pg_temp.orden('G'));
update public.devolucion set created_at = timestamptz '2020-06-15 11:00:00-05' where orden_id = pg_temp.orden('F');

-- ---------------------------------------------------------------------------
-- Reparto
-- ---------------------------------------------------------------------------
select is(
  (select array_agg(m.area || '=' || m.monto order by m.area) from app.panel_movimientos(date '2020-06-15', date '2020-06-15') m
   join public.pago p on 'P' || p.id = m.clave where p.orden_id = pg_temp.orden('E')),
  array['ECO=40.00'],
  'orden con dos áreas y un estudio anulado: el pago va entero al área vigente');
select is(
  (select array_agg(m.area || '=' || m.monto order by m.clave) from app.panel_movimientos(date '2020-06-15', date '2020-06-15') m
   where m.clave in (select 'P' || id from public.pago where orden_id = pg_temp.orden('F'))
      or m.clave in (select 'D' || id from public.devolucion where orden_id = pg_temp.orden('F'))),
  array['RX=-20.00', 'RX=20.00'],
  'orden anulada (todos sus estudios anulados): pago y devolución van a su área original');
select is(
  (select array_agg(m.area || '=' || m.monto) from app.panel_movimientos(date '2020-06-15', date '2020-06-15') m
   join public.pago p on 'P' || p.id = m.clave where p.orden_id = pg_temp.orden('G')),
  array['DEN=15.00'],
  'pago de una orden con todos sus estudios anulados: el monto no se pierde');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-d237-000000000002","role":"authenticated"}', true);
create temp table t_r on commit drop as
  select public.panel_negocio(date '2020-06-15', date '2020-06-15') as r,
         public.estado_resultados(date '2020-06-15', date '2020-06-15') as er;

-- ECO 40 (todo E), LAB 0 (su estudio está anulado), RX 0 (+20 −20), DEN 15.
select is(
  (select jsonb_object_agg(a ->> 'area', (a ->> 'monto')::numeric) from t_r, jsonb_array_elements(r -> 'ingresos_por_area') a),
  '{"LAB": 0.00, "ECO": 40.00, "RX": 0.00, "DEN": 15.00, "OTROS": 0.00}'::jsonb,
  'ingresos por área: el estudio anulado no se lleva parte del pago');
select is(
  (select (er -> 'ingresos' ->> 'total')::numeric from t_r), 55.00,
  'estado de resultados: 75 cobrados − 20 devueltos');
select is(
  (select sum((a ->> 'monto')::numeric) = (er -> 'ingresos' ->> 'total')::numeric
   from t_r, jsonb_array_elements(r -> 'ingresos_por_area') a group by er),
  true, 'la suma por área sigue igual a los ingresos de estado_resultados');

select * from finish();
rollback;
