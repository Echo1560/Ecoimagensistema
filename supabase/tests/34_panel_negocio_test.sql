-- pgTAP — TITA-235: panel del negocio (public.panel_negocio). Cubre los roles
-- (admin y dueño sí; recepción, técnico y anon no), la validación del rango,
-- el periodo anterior equivalente y el CUADRE: ingresos, egresos y utilidad
-- = estado_resultados; ingresos por área y por forma de pago suman
-- ingresos.total al centavo (reparto por mayor resto).
-- Los movimientos se mueven a mayo de 2020 para no mezclarse con el seed.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(50);

-- ---------------------------------------------------------------------------
-- Estructura y permisos
-- ---------------------------------------------------------------------------
select is(
  (select prosecdef and provolatile = 'v' from pg_proc where oid = 'public.panel_negocio(date, date)'::regprocedure),
  true, 'panel_negocio es SECURITY DEFINER y VOLATILE'
);
select ok(
  not has_function_privilege('anon', 'public.panel_negocio(date,date)', 'execute')
  and has_function_privilege('authenticated', 'public.panel_negocio(date,date)', 'execute'),
  'panel_negocio: solo authenticated'
);
select is_empty(
  $$ select f, r from unnest(array['app.periodo_anterior(date,date)', 'app.panel_cifras(date,date)',
                                   'app.panel_variacion(numeric,numeric)', 'app.panel_movimientos(date,date)']) f,
                     unnest(array['public', 'anon', 'authenticated']) r
     where has_function_privilege(r, f, 'execute') $$,
  'los helpers del panel no se pueden ejecutar desde la API'
);

-- Periodo anterior equivalente.
select is((select row(a.desde, a.hasta)::text from app.periodo_anterior(date '2020-05-10', date '2020-05-10') a),
  '(2020-05-09,2020-05-09)', 'hoy → ayer');
select is((select row(a.desde, a.hasta)::text from app.periodo_anterior(date '2020-05-04', date '2020-05-10') a),
  '(2020-04-27,2020-05-03)', 'semana → semana anterior');
select is((select row(a.desde, a.hasta)::text from app.periodo_anterior(date '2020-03-01', date '2020-03-31') a),
  '(2020-02-01,2020-02-29)', 'mes completo → mes anterior completo (fin de mes)');
select is((select row(a.desde, a.hasta)::text from app.periodo_anterior(date '2020-05-01', date '2020-05-10') a),
  '(2020-04-01,2020-04-10)', 'mes en curso → mismos días del mes anterior');
select is((select row(a.desde, a.hasta)::text from app.periodo_anterior(date '2020-01-01', date '2020-12-31') a),
  '(2019-01-01,2019-12-31)', 'año → año anterior');

-- ---------------------------------------------------------------------------
-- Datos de prueba (ficticios)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-d235-000000000001', 'admin.t235@ejemplo.test'),
  ('00000000-0000-4000-d235-000000000002', 'dueno.t235@ejemplo.test'),
  ('00000000-0000-4000-d235-000000000003', 'recepcion.t235@ejemplo.test'),
  ('00000000-0000-4000-d235-000000000004', 'tecnico.t235@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area) values
  ('00000000-0000-4000-d235-000000000001', 'Admin T235 Prueba', 'admin', null),
  ('00000000-0000-4000-d235-000000000002', 'Dueño T235 Prueba', 'dueno', null),
  ('00000000-0000-4000-d235-000000000003', 'Recepción T235 Prueba', 'recepcion', null),
  ('00000000-0000-4000-d235-000000000004', 'Técnico T235 Prueba', 'tecnico', 'ECO');
insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono, direccion) values
  ('PASAPORTE', 'T235TEST01', 'Rosa', 'Recurrente Ficticia', 'F', date '1980-01-01', '0990000235', 'Calle Ficticia 235'),
  ('PASAPORTE', 'T235TEST02', 'Nelson', 'Nuevo Ficticio', 'M', date '1990-01-01', '0990001235', 'Calle Ficticia 236');
insert into public.servicio (codigo, nombre, area, precio, tiempo_entrega, horas_estimadas) values
  ('TEST-T235-ECO', 'Ecografía de prueba T235', 'ECO', 30.00, 'RUTINA', 24),
  ('TEST-T235-LAB', 'Laboratorio de prueba T235', 'LAB', 10.00, 'RUTINA', 24),
  ('TEST-T235-RX',  'Rayos X de prueba T235', 'RX', 20.00, 'RUTINA', 24),
  ('TEST-T235-DEN', 'Dental de prueba T235', 'DEN', 15.00, 'RUTINA', 24);

create temp table t_p (n text primary key, r jsonb) on commit drop;
grant select, insert on t_p to authenticated;
create function pg_temp.orden(p_n text) returns bigint language sql
as $$ select (r ->> 'orden_id')::bigint from t_p where n = p_n $$;
grant execute on function pg_temp.orden(text) to authenticated;
create function pg_temp.srv(p_c text) returns bigint language sql
as $$ select id from public.servicio where codigo = p_c $$;
grant execute on function pg_temp.srv(text) to authenticated;
create function pg_temp.pac(p_i text) returns bigint language sql
as $$ select id from public.paciente where identificacion = p_i $$;
grant execute on function pg_temp.pac(text) to authenticated;
create function pg_temp.como(p_uid text) returns void language sql
as $$ select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p_uid), true) $$;

-- El dueño cobra:
--   A (paciente 1): ECO 30 + LAB 10 + RX 20 = 60; mixto EFECTIVO 35 + TRANSF. 25
--     (el reparto por área necesita redondeo: 35 → 17,50/5,83/11,67).
--   B (paciente 2): DEN 15 con descuento 6 → 9 en efectivo.
--   C (paciente 2): LAB 10 en efectivo, luego anulada → devolución 10.
--   D (paciente 1): ECO 30 en efectivo, el día anterior (periodo de comparación).
set local role authenticated;
select pg_temp.como('00000000-0000-4000-d235-000000000002');
insert into t_p values ('caja', public.abrir_caja(10.00));
insert into t_p values ('aut', public.autorizar_descuento(6.00, 'Paciente frecuente (prueba)', '00000000-0000-4000-d235-000000000002'));
insert into t_p values ('A', public.crear_orden(pg_temp.pac('T235TEST01'),
  array[pg_temp.srv('TEST-T235-ECO'), pg_temp.srv('TEST-T235-LAB'), pg_temp.srv('TEST-T235-RX')]));
insert into t_p values ('B', public.crear_orden(pg_temp.pac('T235TEST02'), array[pg_temp.srv('TEST-T235-DEN')],
  'VENTANILLA', null, null, (select (r ->> 'autorizacion')::uuid from t_p where n = 'aut')));
insert into t_p values ('C', public.crear_orden(pg_temp.pac('T235TEST02'), array[pg_temp.srv('TEST-T235-LAB')]));
insert into t_p values ('D', public.crear_orden(pg_temp.pac('T235TEST01'), array[pg_temp.srv('TEST-T235-ECO')]));
select public.registrar_pagos(pg_temp.orden('A'),
  '[{"metodo":"EFECTIVO","monto":"35.00"},{"metodo":"TRANSFERENCIA","monto":"25.00","referencia":"BCO-T235-1"}]');
select public.registrar_pagos(pg_temp.orden('B'), '[{"metodo":"EFECTIVO","monto":"9.00"}]');
select public.registrar_pagos(pg_temp.orden('C'), '[{"metodo":"EFECTIVO","monto":"10.00"}]');
select public.registrar_pagos(pg_temp.orden('D'), '[{"metodo":"EFECTIVO","monto":"30.00"}]');
select public.anular_orden(pg_temp.orden('C'), 'Paciente no asistió (prueba)');
reset role;

-- Llevar todo a mayo de 2020 (hora Ecuador).
update public.orden set fecha = date '2020-05-10', created_at = timestamptz '2020-05-10 09:00:00-05'
 where id in (pg_temp.orden('A'), pg_temp.orden('B'), pg_temp.orden('C'));
update public.orden set fecha = date '2020-05-09', created_at = timestamptz '2020-05-09 09:00:00-05'
 where id = pg_temp.orden('D');
update public.orden set anulado_at = timestamptz '2020-05-10 11:00:00-05' where id = pg_temp.orden('C');
update public.pago set created_at = timestamptz '2020-05-10 10:00:00-05'
 where orden_id in (pg_temp.orden('A'), pg_temp.orden('B'), pg_temp.orden('C'));
update public.pago set created_at = timestamptz '2020-05-09 10:00:00-05' where orden_id = pg_temp.orden('D');
update public.devolucion set created_at = timestamptz '2020-05-10 11:00:00-05' where orden_id = pg_temp.orden('C');
-- Cierre (con arqueo en 0: faltante) después de mover los pagos, y una caja
-- abierta ahora (del admin).
set local role authenticated;
select public.cerrar_caja((select (r ->> 'sesion_id')::bigint from t_p where n = 'caja'), '[]', 'Cierre de prueba T235');
select pg_temp.como('00000000-0000-4000-d235-000000000001');
select public.abrir_caja(0.00);
reset role;
-- cierre_caja es histórico (sin UPDATE); solo en esta transacción de prueba
-- se desactiva el bloqueo para fechar el cierre (el ALTER se deshace con el rollback).
alter table public.cierre_caja disable trigger cierre_caja_sin_update;
update public.cierre_caja set created_at = timestamptz '2020-05-10 18:00:00-05'
 where sesion_id = (select (r ->> 'sesion_id')::bigint from t_p where n = 'caja');
alter table public.cierre_caja enable trigger cierre_caja_sin_update;

insert into public.egreso (categoria, concepto, monto, forma_pago, fecha_pago) values
  ('GASTOS_FIJOS',  'Luz T235 (ficticia)',     20.00, 'TRANSFERENCIA', date '2020-05-10'),
  ('MANTENIMIENTO', 'Arreglo T235 (ficticio)',  7.00, 'TRANSFERENCIA', date '2020-05-09');
insert into public.ingreso_extraordinario (concepto, monto, forma_pago, referencia, fecha) values
  ('Venta de reciclaje T235 (ficticia)', 5.00, 'TRANSFERENCIA', 'BCO-T235-2', date '2020-05-10');

-- ---------------------------------------------------------------------------
-- Roles y validación
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.como('00000000-0000-4000-d235-000000000003');
select throws_ok($$ select public.panel_negocio(date '2020-05-10', date '2020-05-10') $$,
  '42501', null, 'recepción no ve el panel del negocio');
select pg_temp.como('00000000-0000-4000-d235-000000000004');
select throws_ok($$ select public.panel_negocio(date '2020-05-10', date '2020-05-10') $$,
  '42501', null, 'un técnico no ve el panel del negocio');
select pg_temp.como('00000000-0000-4000-d235-000000000001');
select lives_ok($$ select public.panel_negocio(date '2020-05-10', date '2020-05-10') $$, 'el admin ve el panel');
select pg_temp.como('00000000-0000-4000-d235-000000000002');
select throws_ok($$ select public.panel_negocio(date '2020-05-11', date '2020-05-10') $$,
  '22023', 'La fecha desde no puede ser posterior a la fecha hasta.', 'rango invertido → DATO_INVALIDO');
select throws_ok($$ select public.panel_negocio(date '2017-01-01', date '2020-05-10') $$,
  '22023', 'El periodo puede abarcar hasta dos años.', 'más de dos años → DATO_INVALIDO');

create temp table t_r on commit drop as
  select public.panel_negocio(date '2020-05-10', date '2020-05-10') as r,
         public.estado_resultados(date '2020-05-10', date '2020-05-10') as er;
reset role;
set local role authenticated;
select pg_temp.como('00000000-0000-4000-d235-000000000002');

-- ---------------------------------------------------------------------------
-- Cuadre con el estado de resultados
-- ---------------------------------------------------------------------------
select is((select (r -> 'cifras' -> 'ingresos' ->> 'actual')::numeric from t_r), 74.00,
  'ingresos = 79 cobros − 10 devolución + 5 extraordinario');
select is((select (r -> 'cifras' -> 'ingresos' ->> 'actual')::numeric = (er -> 'ingresos' ->> 'total')::numeric
               and (r -> 'cifras' -> 'egresos' ->> 'actual')::numeric = (er -> 'egresos' ->> 'total')::numeric
               and (r -> 'cifras' -> 'utilidad' ->> 'actual')::numeric = (er ->> 'utilidad_neta')::numeric from t_r),
  true, 'ingresos, egresos y utilidad = estado_resultados del mismo periodo');
select is((select (r -> 'cifras' -> 'utilidad' ->> 'actual')::numeric from t_r), 54.00, 'utilidad = 74 − 20');
select is((select r -> 'estado_resultados' = er from t_r), true, 'incluye el estado de resultados tal cual');

-- Ingresos por área: ECO 30, LAB 10 (+10 −10 de C), RX 20, DEN 9, OTROS 5.
select is(
  (select jsonb_object_agg(a ->> 'area', (a ->> 'monto')::numeric) from t_r, jsonb_array_elements(r -> 'ingresos_por_area') a),
  '{"ECO": 30.00, "LAB": 10.00, "RX": 20.00, "DEN": 9.00, "OTROS": 5.00}'::jsonb,
  'ingresos por área (pagos mixtos repartidos por precio, devolución restada, extraordinario en OTROS)');
select is(
  (select sum((a ->> 'monto')::numeric) from t_r, jsonb_array_elements(r -> 'ingresos_por_area') a),
  74.00, 'la suma por área cuadra con ingresos al centavo');
select is(
  (select array_agg(a ->> 'area' order by o) from t_r, jsonb_array_elements(r -> 'ingresos_por_area') with ordinality x(a, o)),
  array['LAB', 'ECO', 'RX', 'DEN', 'OTROS'], 'áreas en orden fijo y siempre presentes');
select is(
  (select (a ->> 'porcentaje')::numeric from t_r, jsonb_array_elements(r -> 'ingresos_por_area') a where a ->> 'area' = 'ECO'),
  40.5, 'porcentaje del área calculado en el servidor (30/74)');

-- Reparto por mayor resto: cada movimiento suma exactamente su monto.
reset role;
select is_empty(
  $$ select m.clave from app.panel_movimientos(date '2020-05-10', date '2020-05-10') m
     group by m.clave
     having sum(m.monto) <> coalesce(
       (select p.monto from public.pago p where 'P' || p.id = m.clave),
       (select -d.monto from public.devolucion d where 'D' || d.id = m.clave),
       (select i.monto from public.ingreso_extraordinario i where 'X' || i.id = m.clave)) $$,
  'cada pago, devolución y extraordinario se reparte sin perder ni ganar centavos');
select is(
  (select array_agg(m.monto order by m.area) from app.panel_movimientos(date '2020-05-10', date '2020-05-10') m
   join public.pago p on 'P' || p.id = m.clave where p.metodo = 'EFECTIVO' and p.orden_id = pg_temp.orden('A')),
  array[17.50, 5.83, 11.67]::numeric[], 'pago de 35 sobre 30/10/20 → 17,50 / 5,83 / 11,67 (el centavo al mayor resto)');
set local role authenticated;
select pg_temp.como('00000000-0000-4000-d235-000000000002');

-- Formas de pago: EFECTIVO 54 − 10 = 44; TRANSFERENCIA 25 + 5 = 30.
select is(
  (select jsonb_object_agg(f ->> 'metodo', (f ->> 'neto')::numeric) from t_r, jsonb_array_elements(r -> 'formas_pago') f),
  '{"EFECTIVO": 44.00, "TRANSFERENCIA": 30.00}'::jsonb, 'neto por forma de pago');
select is(
  (select f - 'porcentaje' from t_r, jsonb_array_elements(r -> 'formas_pago') f where f ->> 'metodo' = 'EFECTIVO'),
  '{"metodo": "EFECTIVO", "cobros": 54.00, "cantidad_cobros": 3, "devoluciones": 10.00, "extraordinarios": 0.00, "neto": 44.00}'::jsonb,
  'efectivo: cobros, cantidad, devoluciones y extraordinarios');

-- Egresos por categoría.
select is(
  (select jsonb_object_agg(e ->> 'categoria', (e ->> 'monto')::numeric) from t_r, jsonb_array_elements(r -> 'egresos_por_categoria') e),
  '{"GASTOS_FIJOS": 20.00, "INSUMOS_REACTIVOS": 0.00, "MANTENIMIENTO": 0.00, "CAJA_CHICA": 0.00}'::jsonb,
  'egresos por categoría (las cuatro siempre)');

-- ---------------------------------------------------------------------------
-- Cifras de operación y comparación
-- ---------------------------------------------------------------------------
select is((select (r -> 'cifras' -> 'estudios' ->> 'actual')::int from t_r), 4,
  'estudios atendidos: A (3) + B (1); la anulada no cuenta');
select is((select (r -> 'cifras' -> 'ordenes' ->> 'actual')::int from t_r), 2, 'órdenes pagadas: A y B');
select is((select (r -> 'cifras' -> 'ticket_promedio' ->> 'actual')::numeric from t_r), 34.50,
  'ticket promedio = (60 + 9) / 2');
select is((select r -> 'anterior' from t_r), '{"desde": "2020-05-09", "hasta": "2020-05-09"}'::jsonb,
  'periodo anterior = el día anterior');
select is((select r -> 'cifras' -> 'ingresos' from t_r),
  '{"actual": 74.00, "anterior": 30.00, "diferencia": 44.00, "porcentaje": 146.7}'::jsonb,
  'ingresos vs. el día anterior: diferencia y porcentaje');
select is((select (r -> 'cifras' -> 'egresos' ->> 'anterior')::numeric from t_r), 7.00, 'egresos del día anterior');
select is((select (r -> 'cifras' -> 'ticket_promedio' ->> 'anterior')::numeric from t_r), 30.00, 'ticket del día anterior');

-- Tendencia.
select is((select r -> 'tendencia' from t_r),
  '{"granularidad": "dia", "puntos": [{"fecha": "2020-05-10", "hasta": "2020-05-10", "ingresos": 74.00, "estudios": 4}]}'::jsonb,
  'tendencia diaria');
create temp table t_anio on commit drop as
  select public.panel_negocio(date '2020-01-01', date '2020-12-31') as r,
         public.estado_resultados(date '2020-01-01', date '2020-12-31') as er;
select is((select r -> 'tendencia' ->> 'granularidad' from t_anio), 'mes', 'un año se agrupa por mes');
select is((select jsonb_array_length(r -> 'tendencia' -> 'puntos') from t_anio), 12, 'doce puntos mensuales');
select is(
  (select sum((p ->> 'ingresos')::numeric) = (er -> 'ingresos' ->> 'total')::numeric
   from t_anio, jsonb_array_elements(r -> 'tendencia' -> 'puntos') p group by er),
  true, 'la tendencia anual suma los ingresos del estado de resultados');
select is(
  (select p - 'hasta' from t_anio, jsonb_array_elements(r -> 'tendencia' -> 'puntos') p where p ->> 'fecha' = '2020-05-01'),
  '{"fecha": "2020-05-01", "ingresos": 104.00, "estudios": 5}'::jsonb, 'mayo de 2020 junta los dos días');

-- Top de servicios.
select is((select r -> 'top_servicios' -> 'por_monto' -> 0 ->> 'codigo' from t_r), 'TEST-T235-ECO',
  'servicio con más monto: la ecografía');
select is((select jsonb_array_length(r -> 'top_servicios' -> 'por_cantidad') from t_r), 4,
  'top por cantidad: los cuatro servicios atendidos (sin la orden anulada)');
select is(
  (select (s ->> 'cantidad')::int from t_r, jsonb_array_elements(r -> 'top_servicios' -> 'por_monto') s
   where s ->> 'codigo' = 'TEST-T235-LAB'), 1, 'laboratorio: solo el de la orden vigente');

-- Control.
select is((select r -> 'control' -> 'descuentos' from t_r), '{"monto": 6.00, "cantidad": 1}'::jsonb, 'descuentos dados');
select is((select r -> 'control' -> 'anulaciones' from t_r), '{"monto": 10.00, "cantidad": 1}'::jsonb, 'órdenes anuladas');
select is((select r -> 'control' -> 'devoluciones' from t_r), '{"monto": 10.00, "cantidad": 1}'::jsonb, 'devoluciones');
select is(
  (select (r -> 'control' -> 'arqueos' ->> 'cierres')::int = 1
      and (r -> 'control' -> 'arqueos' ->> 'con_diferencia')::int = 1
      and (r -> 'control' -> 'arqueos' ->> 'faltante')::numeric = c.efectivo_esperado
      and (r -> 'control' -> 'arqueos' -> 'detalle' -> 0 ->> 'cajero') = 'Dueño T235 Prueba'
   from t_r, public.cierre_caja c
   where c.sesion_id = (select (r ->> 'sesion_id')::bigint from t_p where n = 'caja')),
  true, 'arqueo: un cierre con faltante (se contó 0) y el cajero en el detalle');
select ok(
  (select exists (select 1 from t_r, jsonb_array_elements(r -> 'control' -> 'cajas_abiertas') c
                  where c ->> 'cajero' = 'Admin T235 Prueba' and c ->> 'estado' = 'ABIERTA')),
  'cajas abiertas ahora: la del admin');

-- Pacientes.
select is((select r -> 'pacientes' from t_r), '{"atendidos": 2, "nuevos": 1, "recurrentes": 1}'::jsonb,
  'pacientes: uno nuevo y uno recurrente');

-- Operación.
select is(
  (select e - 'nombre' - 'atrasados' from t_r, jsonb_array_elements(r -> 'operacion' -> 'estudios_por_area') e
   where e ->> 'area' = 'RX'),
  (select jsonb_build_object('area', 'RX',
            'pendientes', count(*) filter (where estado = 'PENDIENTE'),
            'en_proceso', count(*) filter (where estado = 'EN_PROCESO'),
            'por_validar', count(*) filter (where estado = 'POR_VALIDAR'),
            'listos_entrega', count(*) filter (where estado = 'COMPLETADO'))
   from public.estudio where area = 'RX'),
  'estudios por estado en el área (situación actual)');
select is(
  (select array_agg(k order by k) from t_r, jsonb_object_keys(r -> 'operacion' -> 'inventario') k),
  array['bajo_minimo', 'faltantes', 'lotes_por_vencer', 'lotes_vencidos', 'reposicion_pedida', 'reposicion_pendiente'],
  'alertas de inventario');
select is(
  (select array_agg(k order by k) from t_r, jsonb_object_keys(r) k),
  array['anterior', 'cifras', 'control', 'desde', 'egresos_por_categoria', 'estado_resultados', 'formas_pago',
        'generado_at', 'hasta', 'ingresos_por_area', 'operacion', 'pacientes', 'tendencia', 'top_servicios'],
  'el panel trae todas las secciones');

select * from finish();
rollback;
