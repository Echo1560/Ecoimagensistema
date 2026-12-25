-- pgTAP — TITA-250: resumen diario automático para el dueño.
-- Cubre permisos y RLS, suscripción en «Mi cuenta», generación al cerrar la
-- ÚLTIMA caja de la jornada, sin duplicados al reabrir/cerrar sin cambios,
-- nueva versión si cambian las cifras, respaldo programado, CUADRE con el
-- Panel del negocio y la cola (sin Vault queda PENDIENTE; con Vault sale al
-- correo de la cuenta).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(59);

select is_empty(
  $$ select c.relname from pg_class c
     where c.oid in ('public.resumen_diario'::regclass, 'public.config_resumen_diario'::regclass,
                     'public.suscripcion_resumen_diario'::regclass)
       and not c.relrowsecurity $$,
  'las tablas nuevas tienen RLS');
select is_empty(
  $$ select f, r from unnest(array['app.resumen_diario_datos(date)', 'app.generar_resumen_diario(date,text)',
                                   'app.resumen_diario_programado()', 'app.tg_resumen_al_cerrar_caja()']) f,
                     unnest(array['public', 'anon', 'authenticated']) r
     where has_function_privilege(r, f, 'execute') $$,
  'los helpers del resumen no se pueden ejecutar desde la API');
select is_empty(
  $$ select f from unnest(array['public.mi_resumen_diario()', 'public.suscribir_resumen_diario(boolean)',
                                'public.configurar_hora_resumen_diario(time)', 'public.resumen_diario(date)',
                                'public.generar_resumen_diario(date)']) f
     where has_function_privilege('anon', f, 'execute')
        or not has_function_privilege('authenticated', f, 'execute')
        or not (select prosecdef and provolatile = 'v' from pg_proc where oid = f::regprocedure) $$,
  'las RPC: solo authenticated, SECURITY DEFINER y VOLATILE');
select ok(not has_table_privilege('authenticated', 'public.resumen_diario', 'insert')
          and not has_table_privilege('authenticated', 'public.suscripcion_resumen_diario', 'update')
          and not has_table_privilege('authenticated', 'public.config_resumen_diario', 'update'),
  'nadie escribe las tablas del resumen con su sesión');
select is((select hora from public.config_resumen_diario), time '21:00', 'hora del respaldo por defecto: 21:00');
select is((select count(*)::int from cron.job where jobname = 'resumen-diario' and command = 'select app.resumen_diario_programado()'),
  1, 'pg_cron programa el respaldo');

insert into auth.users (id, email) values
  ('00000000-0000-4000-d250-000000000001', 'admin.t250@ejemplo.test'),
  ('00000000-0000-4000-d250-000000000002', 'dueno.t250@ejemplo.test'),
  ('00000000-0000-4000-d250-000000000003', 'recepcion.t250@ejemplo.test'),
  ('00000000-0000-4000-d250-000000000004', 'tecnico.t250@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area) values
  ('00000000-0000-4000-d250-000000000001', 'Admin T250 Prueba', 'admin', null),
  ('00000000-0000-4000-d250-000000000002', 'Dueño T250 Prueba', 'dueno', null),
  ('00000000-0000-4000-d250-000000000003', 'Recepción T250 Prueba', 'recepcion', null),
  ('00000000-0000-4000-d250-000000000004', 'Técnico T250 Prueba', 'tecnico', 'ECO');
insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono, direccion) values
  ('PASAPORTE', 'T250TEST01', 'Rosa', 'Resumen Ficticia', 'F', date '1980-01-01', '0990000250', 'Calle Ficticia 250'),
  ('PASAPORTE', 'T250TEST02', 'Nelson', 'Resumen Ficticio', 'M', date '1990-01-01', '0990001250', 'Calle Ficticia 251');
insert into public.servicio (codigo, nombre, area, precio, tiempo_entrega, horas_estimadas) values
  ('TEST-T250-ECO', 'Ecografía de prueba T250', 'ECO', 30.00, 'RUTINA', 24),
  ('TEST-T250-LAB', 'Laboratorio de prueba T250', 'LAB', 10.00, 'RUTINA', 24),
  ('TEST-T250-RX',  'Rayos X de prueba T250', 'RX', 20.00, 'RUTINA', 24),
  ('TEST-T250-DEN', 'Dental de prueba T250', 'DEN', 15.00, 'RUTINA', 24);

create temp table t_p (n text primary key, r jsonb) on commit drop;
grant select, insert on t_p to authenticated;
create function pg_temp.orden(p_n text) returns bigint language sql
as $$ select (r ->> 'orden_id')::bigint from t_p where n = p_n $$;
grant execute on function pg_temp.orden(text) to authenticated;
create function pg_temp.sesion(p_n text) returns bigint language sql
as $$ select (r ->> 'sesion_id')::bigint from t_p where n = p_n $$;
grant execute on function pg_temp.sesion(text) to authenticated;
create function pg_temp.srv(p_c text) returns bigint language sql
as $$ select id from public.servicio where codigo = p_c $$;
grant execute on function pg_temp.srv(text) to authenticated;
create function pg_temp.pac(p_i text) returns bigint language sql
as $$ select id from public.paciente where identificacion = p_i $$;
grant execute on function pg_temp.pac(text) to authenticated;
create function pg_temp.como(p_uid text) returns void language sql
as $$ select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated","amr":[{"method":"password","timestamp":1}]}', p_uid), true) $$;
create function pg_temp.avisos(p_fecha date, p_estado text) returns int language sql
as $$ select count(*)::int from public.notificacion
      where tipo = 'RESUMEN_DIARIO' and resumen_fecha = p_fecha and estado = p_estado $$;

-- Roles y «Mi cuenta»
set local role authenticated;
select pg_temp.como('00000000-0000-4000-d250-000000000003');
select throws_ok($$ select public.resumen_diario() $$, '42501', null, 'recepción no ve el resumen');
select throws_ok($$ select public.suscribir_resumen_diario(true) $$, '42501', null, 'recepción no se suscribe');
select throws_ok($$ select public.generar_resumen_diario() $$, '42501', null, 'recepción no genera el resumen');
select pg_temp.como('00000000-0000-4000-d250-000000000004');
select throws_ok($$ select public.mi_resumen_diario() $$, '42501', null, 'un técnico no tiene resumen');

select pg_temp.como('00000000-0000-4000-d250-000000000002');
select is(public.mi_resumen_diario(),
  '{"suscrito": false, "correo": "dueno.t250@ejemplo.test", "hora": "21:00"}'::jsonb,
  'sin suscripción: no recibe el correo');
select is(public.suscribir_resumen_diario(true) ->> 'suscrito', 'true', 'el dueño se suscribe');
select throws_ok($$ select public.suscribir_resumen_diario(null) $$, '22023', null, 'suscripción sin valor → DATO_INVALIDO');
select is(public.configurar_hora_resumen_diario(time '20:30:45') ->> 'hora', '20:30', 'el dueño cambia la hora (al minuto)');
select pg_temp.como('00000000-0000-4000-d250-000000000001');
select is(public.suscribir_resumen_diario(true) ->> 'suscrito', 'true', 'el admin se suscribe');
select is((select count(*)::int from public.suscripcion_resumen_diario), 1, 'cada uno ve solo su suscripción');

-- Movimientos del 10/05/2020: A ECO30+LAB10+RX20 (efectivo 35 + transf. 25),
-- B DEN 15 efectivo, C LAB 10 pagada y anulada (devolución), egreso 20,
-- extraordinario 5 transferencia → ingresos 60+15+10−10+5 = 80.
select pg_temp.como('00000000-0000-4000-d250-000000000002');
insert into t_p values ('caja_dueno', public.abrir_caja(10.00));
insert into t_p values ('A', public.crear_orden(pg_temp.pac('T250TEST01'),
  array[pg_temp.srv('TEST-T250-ECO'), pg_temp.srv('TEST-T250-LAB'), pg_temp.srv('TEST-T250-RX')]));
insert into t_p values ('B', public.crear_orden(pg_temp.pac('T250TEST02'), array[pg_temp.srv('TEST-T250-DEN')]));
insert into t_p values ('C', public.crear_orden(pg_temp.pac('T250TEST02'), array[pg_temp.srv('TEST-T250-LAB')]));
select public.registrar_pagos(pg_temp.orden('A'),
  '[{"metodo":"EFECTIVO","monto":"35.00"},{"metodo":"TRANSFERENCIA","monto":"25.00","referencia":"BCO-T250-1"}]');
select public.registrar_pagos(pg_temp.orden('B'), '[{"metodo":"EFECTIVO","monto":"15.00"}]');
select public.registrar_pagos(pg_temp.orden('C'), '[{"metodo":"EFECTIVO","monto":"10.00"}]');
select public.anular_orden(pg_temp.orden('C'), 'Paciente no asistió (prueba)');
select pg_temp.como('00000000-0000-4000-d250-000000000001');
insert into t_p values ('caja_admin', public.abrir_caja(0.00));
reset role;

update public.orden set fecha = date '2020-05-10', created_at = timestamptz '2020-05-10 09:00:00-05'
 where id in (pg_temp.orden('A'), pg_temp.orden('B'), pg_temp.orden('C'));
update public.orden set anulado_at = timestamptz '2020-05-10 11:00:00-05' where id = pg_temp.orden('C');
update public.pago set created_at = timestamptz '2020-05-10 10:00:00-05'
 where orden_id in (pg_temp.orden('A'), pg_temp.orden('B'), pg_temp.orden('C'));
update public.devolucion set created_at = timestamptz '2020-05-10 11:00:00-05' where orden_id = pg_temp.orden('C');
insert into public.egreso (categoria, concepto, monto, forma_pago, fecha_pago) values
  ('GASTOS_FIJOS', 'Luz T250 (ficticia)', 20.00, 'TRANSFERENCIA', date '2020-05-10');
insert into public.ingreso_extraordinario (concepto, monto, forma_pago, referencia, fecha) values
  ('Venta de reciclaje T250 (ficticia)', 5.00, 'TRANSFERENCIA', 'BCO-T250-2', date '2020-05-10');

create temp table t_hoy on commit drop as select app.hoy() as d;
grant select on t_hoy to authenticated;

-- Generación al cerrar la ÚLTIMA caja de la jornada
set local role authenticated;
select pg_temp.como('00000000-0000-4000-d250-000000000002');
select public.cerrar_caja(pg_temp.sesion('caja_dueno'), '[]', 'Cierre de prueba T250');
reset role;
select is((select count(*)::int from public.resumen_diario where fecha = (select d from t_hoy)), 0,
  'con otra caja abierta todavía no se genera el resumen');

set local role authenticated;
select pg_temp.como('00000000-0000-4000-d250-000000000001');
select public.cerrar_caja(pg_temp.sesion('caja_admin'), '[]', 'Cierre de prueba T250');
reset role;
select is((select row(version, origen)::text from public.resumen_diario where fecha = (select d from t_hoy)),
  '(1,CIERRE_CAJA)', 'al cerrar la última caja se genera el resumen del día');
select is(pg_temp.avisos((select d from t_hoy), 'PENDIENTE'), 2, 'se encola un correo para cada suscrito (admin y dueño)');
select is((select array_agg(destinatario order by destinatario) from public.notificacion
           where tipo = 'RESUMEN_DIARIO' and resumen_fecha = (select d from t_hoy)),
  array['admin.t250@ejemplo.test', 'dueno.t250@ejemplo.test'], 'al correo de la cuenta de cada uno');

-- Reabrir y cerrar sin cambios: no se duplica.
set local role authenticated;
select pg_temp.como('00000000-0000-4000-d250-000000000001');
select public.reabrir_caja(pg_temp.sesion('caja_admin'), 'Revisión de prueba T250');
select public.cerrar_caja(pg_temp.sesion('caja_admin'), '[]', 'Cierre de prueba T250 (2)');
reset role;
select is((select version from public.resumen_diario where fecha = (select d from t_hoy)), 1,
  'reabrir y cerrar sin cambios no crea otra versión');
select is((select count(*)::int from public.notificacion where tipo = 'RESUMEN_DIARIO' and resumen_fecha = (select d from t_hoy)),
  2, 'ni otro correo');

-- Reabrir, registrar un egreso de hoy y cerrar: se regenera.
set local role authenticated;
select public.reabrir_caja(pg_temp.sesion('caja_admin'), 'Corrección de prueba T250');
reset role;
insert into public.egreso (categoria, concepto, monto, forma_pago, fecha_pago) values
  ('GASTOS_FIJOS', 'Agua T250 (ficticia)', 3.50, 'TRANSFERENCIA', (select d from t_hoy));
set local role authenticated;
select public.cerrar_caja(pg_temp.sesion('caja_admin'), '[]', 'Cierre de prueba T250 (3)');
reset role;
select is((select row(version, (datos ->> 'egresos')::numeric)::text from public.resumen_diario where fecha = (select d from t_hoy)),
  '(2,3.50)', 'si cambian las cifras se regenera (versión 2)');
select is(pg_temp.avisos((select d from t_hoy), 'CANCELADA'), 2, 'los avisos pendientes de la versión 1 se cancelan');
select is((select count(*)::int from public.notificacion where tipo = 'RESUMEN_DIARIO' and resumen_fecha = (select d from t_hoy)
           and resumen_version = 2 and estado = 'PENDIENTE'), 2, 'y se encolan los de la versión 2');
select is((select count(*)::int from public.resumen_diario where fecha = (select d from t_hoy)), 1, 'un solo resumen por día');

-- Respaldo programado: una vez por jornada, desde la hora configurada.
update public.config_resumen_diario set hora = time '00:00';
select is(app.resumen_diario_programado() ->> 'cambio', 'false', 'el respaldo revisa el resumen de hoy (sin cambios, no reenvía)');
select ok((select programado_at is not null from public.resumen_diario where fecha = (select d from t_hoy)),
  'queda marcado como revisado');
select is(app.resumen_diario_programado(), null, 'el respaldo no vuelve a actuar ese día');
select is((select count(*)::int from public.notificacion where tipo = 'RESUMEN_DIARIO' and resumen_fecha = (select d from t_hoy)),
  4, 'sin correos nuevos');

-- Cuadre con el Panel del negocio (10/05/2020)
set local role authenticated;
select pg_temp.como('00000000-0000-4000-d250-000000000002');
select is(public.generar_resumen_diario(date '2020-05-10') - 'encoladas',
  '{"fecha": "2020-05-10", "version": 1, "cambio": true}'::jsonb, 'el dueño genera el resumen de un día a pedido');
select is(public.generar_resumen_diario(date '2020-05-10') ->> 'cambio', 'false', 'generarlo otra vez no lo duplica');
select throws_ok($$ select public.generar_resumen_diario((select d from t_hoy) + 1) $$, '22023', null,
  'fecha futura → DATO_INVALIDO');

create temp table t_r on commit drop as
  select public.resumen_diario(date '2020-05-10') as r,
         public.panel_negocio(date '2020-05-10', date '2020-05-10') as p;

select is((select r ->> 'guardado' from t_r), 'true', 'resumen_diario devuelve el guardado');
select is((select (r -> 'datos' ->> 'ingresos')::numeric from t_r), 80.00,
  'ingresos = 60 + 15 + 10 − 10 de devolución + 5 extraordinario');
select ok((select (r -> 'datos' ->> 'ingresos')::numeric = (p -> 'cifras' -> 'ingresos' ->> 'actual')::numeric
              and (r -> 'datos' ->> 'egresos')::numeric = (p -> 'cifras' -> 'egresos' ->> 'actual')::numeric
              and (r -> 'datos' ->> 'utilidad')::numeric = (p -> 'cifras' -> 'utilidad' ->> 'actual')::numeric
              and (r -> 'datos' ->> 'ordenes')::numeric = (p -> 'cifras' -> 'ordenes' ->> 'actual')::numeric
              and (r -> 'datos' ->> 'estudios')::numeric = (p -> 'cifras' -> 'estudios' ->> 'actual')::numeric
           from t_r),
  'ingresos, egresos, utilidad, órdenes y estudios = Panel del negocio del mismo día');
select is(
  (select jsonb_object_agg(f ->> 'metodo', (f ->> 'monto')::numeric) from t_r, jsonb_array_elements(r -> 'datos' -> 'formas_pago') f),
  (select jsonb_object_agg(f ->> 'metodo', (f ->> 'neto')::numeric) from t_r, jsonb_array_elements(p -> 'formas_pago') f),
  'ingresos por forma de pago = Panel');
select is(
  (select jsonb_object_agg(a ->> 'area', (a ->> 'ingresos')::numeric)
          || jsonb_build_object('OTROS', (select (r -> 'datos' ->> 'otros_ingresos')::numeric from t_r))
   from t_r, jsonb_array_elements(r -> 'datos' -> 'areas') a),
  (select jsonb_object_agg(a ->> 'area', (a ->> 'monto')::numeric) from t_r, jsonb_array_elements(p -> 'ingresos_por_area') a),
  'ingresos por área = Panel');
select is(
  (select jsonb_object_agg(a ->> 'area', jsonb_build_array((a ->> 'ordenes')::int, (a ->> 'estudios')::int))
   from t_r, jsonb_array_elements(r -> 'datos' -> 'areas') a),
  '{"LAB": [1, 1], "ECO": [1, 1], "RX": [1, 1], "DEN": [1, 1]}'::jsonb,
  'órdenes y estudios por área (la orden anulada no cuenta)');
select is(
  (select sum((a ->> 'estudios')::int) from t_r, jsonb_array_elements(r -> 'datos' -> 'areas') a),
  (select (p -> 'cifras' -> 'estudios' ->> 'actual')::bigint from t_r), 'la suma de estudios por área = estudios del Panel');
select is(
  (select array_agg(k order by k) from t_r, jsonb_object_keys(r -> 'datos' -> 'alertas') k),
  array['atrasados', 'atrasados_por_area', 'cajas_abiertas', 'criticos', 'criticos_sin_aviso', 'inventario'], 'trae las alertas del día');
select is((select (r -> 'datos' -> 'alertas' ->> 'criticos') || '/' || (r -> 'datos' -> 'alertas' ->> 'criticos_sin_aviso') from t_r),
  '0/0', 'un día sin críticos muestra 0 y 0');
select is((select (public.resumen_diario(date '2020-05-11')) ->> 'guardado'), 'false',
  'un día sin resumen se calcula al vuelo');
select is((select count(*)::int from public.resumen_diario where fecha = date '2020-05-11'), 0, 'y no se guarda');

-- RLS
select pg_temp.como('00000000-0000-4000-d250-000000000003');
select is((select count(*)::int from public.resumen_diario), 0, 'recepción no lee los resúmenes');
select is((select count(*)::int from public.notificacion where tipo = 'RESUMEN_DIARIO'), 0,
  'recepción no ve los avisos del resumen en la cola');
select pg_temp.como('00000000-0000-4000-d250-000000000001');
select ok((select count(*) from public.notificacion where tipo = 'RESUMEN_DIARIO') >= 6, 'el admin sí los ve');
select public.suscribir_resumen_diario(false);
reset role;
select is((select count(*)::int from public.notificacion where tipo = 'RESUMEN_DIARIO'
           and usuario_id = '00000000-0000-4000-d250-000000000001' and estado = 'PENDIENTE'), 0,
  'al darse de baja se cancelan sus avisos pendientes');

-- La cola
select is(app.despachar_notificaciones() ->> 'solicitadas', '0', 'sin Vault no se envía nada');
select is((select count(*)::int from public.notificacion where tipo = 'RESUMEN_DIARIO'
           and usuario_id = '00000000-0000-4000-d250-000000000002' and estado = 'PENDIENTE'), 2,
  'los avisos del dueño quedan PENDIENTE en la cola');

select vault.create_secret('http://kong:8000/functions/v1/enviar-notificaciones', 'notificaciones_url');
select vault.create_secret(repeat('s', 40), 'notificaciones_secreto');
select app.despachar_notificaciones(100);
select is(
  (select jsonb_build_object('estado', estado, 'destinatario', destinatario, 'usuario', payload ->> 'usuario',
                             'version', (payload ->> 'version')::int, 'ingresos', (payload ->> 'ingresos')::numeric)
   from public.notificacion where tipo = 'RESUMEN_DIARIO' and usuario_id = '00000000-0000-4000-d250-000000000002'
     and resumen_fecha = date '2020-05-10'),
  '{"estado": "ENVIANDO", "destinatario": "dueno.t250@ejemplo.test", "usuario": "Dueño T250 Prueba", "version": 1, "ingresos": 80.00}'::jsonb,
  'con Vault se envía al correo del dueño con el resumen vigente');

update public.notificacion set estado = 'PENDIENTE', solicitud_id = null
 where tipo = 'RESUMEN_DIARIO' and usuario_id = '00000000-0000-4000-d250-000000000002' and estado = 'ENVIANDO';
update public.perfil_usuario set rol = 'recepcion' where id = '00000000-0000-4000-d250-000000000002';
select app.despachar_notificaciones(100);
select is((select count(*)::int from public.notificacion where tipo = 'RESUMEN_DIARIO'
           and usuario_id = '00000000-0000-4000-d250-000000000002' and estado = 'PENDIENTE'), 0,
  'los avisos de quien ya no es admin ni dueño se cancelan');

-- Valores críticos del día (TITA-259): hoy, con un estudio de laboratorio validado
insert into public.servicio (codigo, nombre, area, precio, tiempo_entrega, horas_estimadas) values
  ('TEST-T259-LAB', 'Química de prueba T259', 'LAB', 10.00, 'RUTINA', 4);
insert into public.parametro_lab (servicio_id, codigo, nombre, unidad, tipo, decimales, posicion, obligatorio)
select s.id, 'HGB', 'Hemoglobina', 'g/dL', 'NUMERICO', 1, 1, true from public.servicio s where s.codigo = 'TEST-T259-LAB';
insert into public.limite_critico (parametro_id, critico_bajo, critico_alto)
select p.id, 7.0, 20.0 from public.parametro_lab p join public.servicio s on s.id = p.servicio_id where s.codigo = 'TEST-T259-LAB';
create temp table t_k (id bigint, orden_id bigint) on commit drop;
grant select, insert, update on t_k to authenticated;
set local role authenticated;
select pg_temp.como('00000000-0000-4000-d250-000000000001');
select public.reabrir_caja(pg_temp.sesion('caja_admin'), 'Críticos de prueba T259');
insert into t_k select null, (public.crear_orden(pg_temp.pac('T250TEST01'), array[pg_temp.srv('TEST-T259-LAB')]) ->> 'orden_id')::bigint;
select public.registrar_pagos((select orden_id from t_k), '[{"metodo":"EFECTIVO","monto":"10.00"}]');
update t_k set id = (select e.id from public.estudio e where e.orden_id = t_k.orden_id);
reset role;
update public.perfil_usuario set area = 'LAB', registro_profesional = 'PRUEBA-LAB-259' where id = '00000000-0000-4000-d250-000000000004';
set local role authenticated;
select pg_temp.como('00000000-0000-4000-d250-000000000004');
select public.cambiar_estado((select id from t_k), 'EN_PROCESO');
select public.guardar_resultados((select id from t_k), '[{"codigo":"HGB","valor":"5.0"}]');
select public.cambiar_estado((select id from t_k), 'POR_VALIDAR');
select public.validar_estudio((select id from t_k), 'Dr. Médico Ficticio', 'TELEFONO');
reset role;
select pg_temp.como('00000000-0000-4000-d250-000000000001');
select is((select (app.resumen_diario_datos(app.hoy()) -> 'alertas' ->> 'criticos')::int), 1,
  'un estudio crítico validado hoy: criticos = 1');
select is((select (app.resumen_diario_datos(app.hoy()) -> 'alertas' ->> 'criticos_sin_aviso')::int), 0,
  'validado con aviso registrado: criticos_sin_aviso = 0');
set local session_replication_role = replica; -- la auditoría bloquea los DELETE
delete from public.notificacion_critico where estudio_id = (select id from t_k);
set local session_replication_role = origin;
select is((select (app.resumen_diario_datos(app.hoy()) -> 'alertas' ->> 'criticos_sin_aviso')::int), 1,
  'sin aviso registrado: criticos_sin_aviso = 1');
insert into public.notificacion_critico (estudio_id, correccion_id, notificado_a, medio, notificado_at, registrado_por)
values ((select id from t_k), null, 'Dr. Médico Ficticio', 'TELEFONO', now(), '00000000-0000-4000-d250-000000000001');
select is((select (app.resumen_diario_datos(app.hoy()) -> 'alertas' ->> 'criticos_sin_aviso')::int), 0,
  'al registrar el aviso pasa a 0');
select is((select (app.resumen_diario_datos(app.hoy() - 1) -> 'alertas' ->> 'criticos')::int), 0,
  'el día anterior sigue en 0');
select is((select count(*)::int from app.criticos_dia(app.hoy())), 1, 'criticos_dia cuenta estudios, no valores');
select is(has_function_privilege('authenticated', 'app.criticos_dia(date)', 'execute'), false,
  'criticos_dia no se ejecuta desde la API');

select * from finish();
rollback;
