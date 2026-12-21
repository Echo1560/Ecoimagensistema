-- pgTAP — TITA-242: médicos solicitantes como catálogo, fusión de duplicados y
-- reporte por médico (admin y dueño). Movimientos en julio de 2020 para no
-- mezclarse con el seed ni con 34/35 (mayo y junio de 2020).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(46);

-- ---------------------------------------------------------------------------
-- Estructura y permisos
-- ---------------------------------------------------------------------------
select has_table('public', 'medico', 'existe public.medico');
select has_column('public', 'orden', 'medico_id', 'orden.medico_id existe');
select has_column('public', 'orden', 'medico_solicitante', 'orden.medico_solicitante se conserva');
select fk_ok('public', 'orden', 'medico_id', 'public', 'medico', 'id', 'orden.medico_id → medico.id');
select has_index('public', 'orden', 'orden_medico_id_idx', 'índice de orden por médico');
select is((select relrowsecurity from pg_class where oid = 'public.medico'::regclass), true, 'medico tiene RLS');
select is(
  has_table_privilege('authenticated', 'public.medico', 'insert')
  or has_table_privilege('authenticated', 'public.medico', 'update')
  or has_table_privilege('authenticated', 'public.medico', 'delete'),
  false, 'authenticated solo lee medico (se escribe con RPC)');
select is(has_table_privilege('anon', 'public.medico', 'select'), false, 'anon no lee medico');
select has_function('public', 'crear_orden', array['bigint', 'bigint[]', 'text', 'text', 'text', 'uuid', 'bigint'],
  'crear_orden acepta p_medico_id');
select hasnt_function('public', 'crear_orden', array['bigint', 'bigint[]', 'text', 'text', 'text', 'uuid'],
  'no quedan dos crear_orden');
select is_empty(
  $$ select p.oid::regprocedure from pg_proc p
     where p.oid in ('public.crear_medico(text,text,text,text)'::regprocedure,
                     'public.actualizar_medico(bigint,text,text,text,text,boolean)'::regprocedure,
                     'public.fusionar_medicos(bigint,bigint,text)'::regprocedure,
                     'public.reporte_medicos(date,date)'::regprocedure)
       and (not p.prosecdef or p.proconfig is distinct from array['search_path=""']) $$,
  'las RPC de médicos son SECURITY DEFINER con search_path vacío');
select is(
  (select count(*) from pg_trigger
   where tgrelid = 'public.medico'::regclass and tgname in ('medico_auditar', 'medico_sin_delete', 'medico_sin_truncate')),
  3::bigint, 'medico se audita y no se borra');

-- Normalización
select is(app.clave_medico('Dr. Pérez'), 'perez', 'clave: quita título, punto y tilde');
select is(app.clave_medico('Dr Perez'), app.clave_medico('Dr. Pérez'), '«Dr Perez» = «Dr. Pérez»');
select is(app.clave_medico('  DRA.  María-José   Núñez '), 'maria jose nunez', 'clave: Dra., guiones y espacios');
select is(app.clave_medico('Dr.'), null, 'solo el título no es un nombre');

-- La migración no deja órdenes con texto de médico sin vincular.
select is_empty(
  $$ select id from public.orden where medico_id is null and app.clave_medico(medico_solicitante) is not null $$,
  'toda orden con médico en texto está vinculada al catálogo');

-- ---------------------------------------------------------------------------
-- Datos de prueba (ficticios)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-d242-000000000001', 'admin.t242@ejemplo.test'),
  ('00000000-0000-4000-d242-000000000002', 'dueno.t242@ejemplo.test'),
  ('00000000-0000-4000-d242-000000000003', 'recepcion.t242@ejemplo.test'),
  ('00000000-0000-4000-d242-000000000004', 'tecnico.t242@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area) values
  ('00000000-0000-4000-d242-000000000001', 'Admin T242 Prueba', 'admin', null),
  ('00000000-0000-4000-d242-000000000002', 'Dueño T242 Prueba', 'dueno', null),
  ('00000000-0000-4000-d242-000000000003', 'Recepción T242 Prueba', 'recepcion', null),
  ('00000000-0000-4000-d242-000000000004', 'Técnico T242 Prueba', 'tecnico', 'LAB');
insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono, direccion) values
  ('PASAPORTE', 'T242TEST01', 'Mario', 'Médico Ficticio', 'M', date '1980-01-01', '0990000242', 'Calle Ficticia 242');
insert into public.servicio (codigo, nombre, area, precio, tiempo_entrega, horas_estimadas) values
  ('TEST-T242-ECO', 'Ecografía de prueba T242', 'ECO', 30.00, 'RUTINA', 24),
  ('TEST-T242-LAB', 'Laboratorio de prueba T242', 'LAB', 10.00, 'RUTINA', 24),
  ('TEST-T242-RX',  'Rayos X de prueba T242', 'RX', 20.00, 'RUTINA', 24),
  ('TEST-T242-DEN', 'Dental de prueba T242', 'DEN', 15.00, 'RUTINA', 24);

create temp table t_v (n text primary key, r jsonb) on commit drop;
grant select, insert on t_v to authenticated;
create function pg_temp.v(p_n text) returns jsonb language sql as $$ select r from t_v where n = p_n $$;
create function pg_temp.id(p_n text) returns bigint language sql
as $$ select coalesce((r ->> 'orden_id'), (r ->> 'id'))::bigint from t_v where n = p_n $$;
create function pg_temp.srv(p_c text) returns bigint language sql
as $$ select id from public.servicio where codigo = p_c $$;
create function pg_temp.pac() returns bigint language sql
as $$ select id from public.paciente where identificacion = 'T242TEST01' $$;
grant execute on function pg_temp.v(text), pg_temp.id(text), pg_temp.srv(text), pg_temp.pac() to authenticated;
create function pg_temp.como(p_n text) returns void language sql
as $$ select set_config('request.jwt.claims',
         json_build_object('sub', '00000000-0000-4000-d242-00000000000' || p_n, 'role', 'authenticated')::text, true) $$;
grant execute on function pg_temp.como(text) to authenticated;

-- ---------------------------------------------------------------------------
-- Recepción: crea médicos y órdenes
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.como('3');
insert into t_v values ('perez', public.crear_medico('Dr. Pérez Ficticio', 'Medicina general', null, 'Clínica Ficticia'));
insert into t_v values ('perez2', public.crear_medico('dr  perez   ficticio'));
select is((pg_temp.v('perez') ->> 'creado')::boolean, true, 'recepción crea un médico (un solo paso)');
select is(pg_temp.id('perez2'), pg_temp.id('perez'), 'mismo nombre con otra grafía: devuelve el existente');
select is((pg_temp.v('perez2') ->> 'creado')::boolean, false, '… y avisa que no lo creó');
select throws_ok($$ select public.crear_medico('Dra.') $$, '22023', null, 'nombre vacío (solo título): DATO_INVALIDO');
insert into t_v values ('juan', public.crear_medico('Dr. Juan Pérez Ficticio'));

select public.abrir_caja(0.00);
-- A: Pérez (por id) ECO 30 + LAB 10. B y C: «Dra. Gómez T242» en texto (con
-- dos grafías) RX 20 y DEN 15. D: sin médico LAB 10, luego anulada.
-- E: Juan Pérez (duplicado) ECO 30.
insert into t_v values ('A', public.crear_orden(pg_temp.pac(), array[pg_temp.srv('TEST-T242-ECO'), pg_temp.srv('TEST-T242-LAB')],
  p_medico_id => pg_temp.id('perez')));
insert into t_v values ('B', public.crear_orden(pg_temp.pac(), array[pg_temp.srv('TEST-T242-RX')], 'EXTERNA', 'Dra. Gómez T242'));
insert into t_v values ('C', public.crear_orden(pg_temp.pac(), array[pg_temp.srv('TEST-T242-DEN')], 'EXTERNA', 'Dra Gomez t242'));
insert into t_v values ('D', public.crear_orden(pg_temp.pac(), array[pg_temp.srv('TEST-T242-LAB')]));
insert into t_v values ('E', public.crear_orden(pg_temp.pac(), array[pg_temp.srv('TEST-T242-ECO')],
  p_medico_id => pg_temp.id('juan')));
select public.registrar_pagos(pg_temp.id('A'), '[{"metodo":"EFECTIVO","monto":"40.00"}]');
select public.registrar_pagos(pg_temp.id('B'), '[{"metodo":"EFECTIVO","monto":"20.00"}]');
select public.registrar_pagos(pg_temp.id('C'), '[{"metodo":"EFECTIVO","monto":"15.00"}]');
select public.registrar_pagos(pg_temp.id('D'), '[{"metodo":"EFECTIVO","monto":"10.00"}]');
select public.registrar_pagos(pg_temp.id('E'), '[{"metodo":"EFECTIVO","monto":"30.00"}]');
select public.anular_orden(pg_temp.id('D'), 'Paciente no asistió (prueba T242)');

select is(
  (select medico_solicitante || ' #' || (medico_id = pg_temp.id('perez')) from public.orden where id = pg_temp.id('A')),
  'Dr. Pérez Ficticio #true', 'orden con p_medico_id: guarda el id y el nombre del catálogo');
select is(
  (select count(distinct medico_id) from public.orden where id in (pg_temp.id('B'), pg_temp.id('C'))),
  1::bigint, 'texto libre con dos grafías: las dos órdenes quedan con el mismo médico');
select is(
  (select array_agg(medico_solicitante order by id) from public.orden where id in (pg_temp.id('B'), pg_temp.id('C'))),
  array['Dra. Gómez T242', 'Dra Gomez t242'], 'texto libre: se conserva el texto original');
select is((select medico_id from public.orden where id = pg_temp.id('D')), null, 'sin médico: medico_id NULL (P-08)');
select is(
  (select array_agg(nombres order by nombres) from public.buscar_medicos('PEREZ ficticio')),
  array['Dr. Juan Pérez Ficticio', 'Dr. Pérez Ficticio'], 'buscar_medicos: sin tildes ni mayúsculas');
select is(
  (select nombres from public.buscar_medicos('dr. pérez f') limit 1),
  'Dr. Pérez Ficticio', 'buscar_medicos: primero los que empiezan con el texto');
select throws_ok($$ select public.reporte_medicos(date '2020-07-15', date '2020-07-15') $$,
  '42501', null, 'recepción no ve el reporte por médico');
select throws_ok(
  format($$ select public.fusionar_medicos(%s, %s, 'x') $$, pg_temp.id('juan'), pg_temp.id('perez')),
  '42501', null, 'recepción no fusiona médicos');
select throws_ok(
  format($$ select public.actualizar_medico(%s, 'Otro') $$, pg_temp.id('juan')),
  '42501', null, 'recepción no edita médicos');

-- Técnico: no ve el catálogo ni el reporte.
select pg_temp.como('4');
select is((select count(*) from public.medico), 0::bigint, 'técnico: no ve médicos (RLS)');
select throws_ok($$ select public.reporte_medicos(date '2020-07-15', date '2020-07-15') $$,
  '42501', null, 'técnico no ve el reporte por médico');
reset role;

-- Todo al 15 de julio de 2020 (hora Ecuador).
update public.orden set fecha = date '2020-07-15', created_at = timestamptz '2020-07-15 09:00:00-05'
 where id in (pg_temp.id('A'), pg_temp.id('B'), pg_temp.id('C'), pg_temp.id('D'), pg_temp.id('E'));
update public.pago set created_at = timestamptz '2020-07-15 10:00:00-05'
 where orden_id in (pg_temp.id('A'), pg_temp.id('B'), pg_temp.id('C'), pg_temp.id('D'), pg_temp.id('E'));
update public.devolucion set created_at = timestamptz '2020-07-15 11:00:00-05' where orden_id = pg_temp.id('D');

-- ---------------------------------------------------------------------------
-- Reporte y fusión (dueño)
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.como('2');
create temp table t_antes on commit drop as
  select * from public.reporte_medicos(date '2020-07-15', date '2020-07-15');
select is(
  (select array_agg(nombres || ':' || ordenes || ':' || ingresos order by nombres) from t_antes),
  array['Dr. Juan Pérez Ficticio:1:30.00', 'Dr. Pérez Ficticio:1:40.00', 'Dra. Gómez T242:2:35.00', 'Sin médico:0:0.00'],
  'reporte antes de fusionar (la orden anulada no cuenta y su cobro se compensa)');
select is(
  (select estudios_eco || '/' || estudios_lab || '/' || ingresos_eco || '/' || ingresos_lab from t_antes where medico_id = pg_temp.id('perez')),
  '1/1/30.00/10.00', 'reporte: estudios e ingresos por área con el reparto del Panel');
reset role;
select is(
  (select sum(ingresos) from t_antes),
  (select sum(m.monto) from app.panel_movimientos(date '2020-07-15', date '2020-07-15') m where m.area is not null),
  'la suma del reporte = ingresos por área del Panel');
set local role authenticated;
select pg_temp.como('2');

select throws_ok(
  format($$ select public.fusionar_medicos(%s, %s, '  ') $$, pg_temp.id('juan'), pg_temp.id('perez')),
  '22023', null, 'fusionar exige motivo');
insert into t_v values ('fusion', public.fusionar_medicos(pg_temp.id('juan'), pg_temp.id('perez'), 'Duplicado: es el mismo médico'));
select is((pg_temp.v('fusion') ->> 'ordenes_reasignadas')::int, 1, 'la fusión reasigna la orden del duplicado');

create temp table t_despues on commit drop as
  select * from public.reporte_medicos(date '2020-07-15', date '2020-07-15');
select is(
  (select array_agg(nombres || ':' || ordenes || ':' || estudios || ':' || ingresos order by nombres) from t_despues),
  array['Dr. Pérez Ficticio:2:3:70.00', 'Dra. Gómez T242:2:2:35.00', 'Sin médico:0:0:0.00'],
  'tras fusionar, el reporte suma las órdenes e ingresos de ambos');
select is((select sum(ingresos) from t_despues), (select sum(ingresos) from t_antes), 'la fusión no cambia el total');
select is(
  (select medico_solicitante from public.orden where id = pg_temp.id('E')),
  'Dr. Juan Pérez Ficticio', 'la orden reasignada conserva su texto original');
select is(
  (select activo::text || ' ' || (fusionado_en_id = pg_temp.id('perez'))::text || ' ' || (fusionado_por = '00000000-0000-4000-d242-000000000002')::text
   from public.medico where id = pg_temp.id('juan')),
  'false true true', 'el duplicado queda inactivo, apuntando al destino y con quién lo fusionó');
select throws_ok(
  format($$ select public.fusionar_medicos(%s, %s, 'otra vez') $$, pg_temp.id('juan'), pg_temp.id('perez')),
  'P0001', null, 'no se fusiona dos veces el mismo duplicado');
select throws_ok(
  format($$ select public.actualizar_medico(%s, 'Dr. Pérez Ficticio') $$,
         (select medico_id from public.orden where id = pg_temp.id('B'))),
  '23505', null, 'renombrar a un nombre que ya existe: DUPLICADO (hay que fusionar)');
reset role;

select ok(
  (select count(*) from public.audit_log a
   where a.tabla = 'public.medico' and a.accion = 'UPDATE' and a.registro_id = pg_temp.id('juan')::text
     and a.usuario_id = '00000000-0000-4000-d242-000000000002') >= 1
  and (select count(*) from public.audit_log a
       where a.tabla = 'public.orden' and a.accion = 'UPDATE' and a.registro_id = pg_temp.id('E')::text
         and a.despues ->> 'medico_id' = pg_temp.id('perez')::text) = 1,
  'la fusión queda auditada (médico y orden)');

-- Admin también ve el reporte; una orden con el id fusionado va al vigente.
set local role authenticated;
select pg_temp.como('1');
select ok((select count(*) from public.reporte_medicos(date '2020-07-15', date '2020-07-15')) = 3, 'admin ve el reporte');
insert into t_v values ('F', public.crear_orden(pg_temp.pac(), array[pg_temp.srv('TEST-T242-LAB')], p_medico_id => pg_temp.id('juan')));
select is((select medico_id from public.orden where id = pg_temp.id('F')), pg_temp.id('perez'),
  'crear_orden con el id de un médico fusionado usa el vigente');
reset role;

select * from finish();
rollback;
