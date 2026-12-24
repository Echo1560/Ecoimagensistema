-- pgTAP — M1-03: órdenes, estudios, turnos, contadores y RPC crear_orden.
-- La concurrencia real (10 sesiones a la vez) se prueba aparte, ver
-- docs/convenciones-bd.md §11; aquí todo corre en una transacción.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(57);

-- ---------------------------------------------------------------------------
-- Estructura
-- ---------------------------------------------------------------------------
select has_table('public', 'orden', 'existe orden');
select has_table('public', 'estudio', 'existe estudio');
select has_table('public', 'turno', 'existe turno');
select has_table('app', 'contador', 'existe app.contador (fuera de la API)');
select has_function('public', 'crear_orden', array['bigint', 'bigint[]', 'text', 'text', 'text', 'uuid', 'bigint'], 'existe la RPC crear_orden');
select is(
  (select prosecdef from pg_proc where oid = 'public.crear_orden(bigint, bigint[], text, text, text, uuid, bigint)'::regprocedure),
  true, 'crear_orden es SECURITY DEFINER'
);
select col_type_is('public', 'estudio', 'precio_unitario', 'numeric(12,2)', 'precio congelado en NUMERIC(12,2)');
select col_default_is('public', 'orden', 'estado_pago', 'PENDIENTE', 'estado_pago nace PENDIENTE');
select has_index('public', 'estudio', 'estudio_area_estado_idx', 'índice de lista de trabajo por área');
select is(
  (select string_agg(prefijo_turno, ',' order by codigo) from public.area),
  'DEN,ECO,LAB,RX', 'el prefijo de turno es el código del área'
);
select is(app.con_ceros(7, 3), '007', 'con_ceros rellena');
select is(app.con_ceros(1234, 3), '1234', 'con_ceros no recorta');

-- ---------------------------------------------------------------------------
-- Datos de prueba (ficticios)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-c000-000000000001', 'admin.ord@ejemplo.test'),
  ('00000000-0000-4000-c000-000000000002', 'recepcion.ord@ejemplo.test'),
  ('00000000-0000-4000-c000-000000000003', 'tecnico.lab.ord@ejemplo.test'),
  ('00000000-0000-4000-c000-000000000004', 'tecnico.rx.ord@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area) values
  ('00000000-0000-4000-c000-000000000001', 'Admin Órdenes Prueba', 'admin', null),
  ('00000000-0000-4000-c000-000000000002', 'Recepción Órdenes Prueba', 'recepcion', null),
  ('00000000-0000-4000-c000-000000000003', 'Técnico LAB Órdenes Prueba', 'tecnico', 'LAB'),
  ('00000000-0000-4000-c000-000000000004', 'Técnico RX Órdenes Prueba', 'tecnico', 'RX');
insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono, direccion) values
  ('PASAPORTE', 'ORDTEST01', 'Ana', 'Orden Ficticia', 'F', date '1990-01-01', '0990000001', 'Calle Ficticia 1'),
  ('PASAPORTE', 'ORDTEST02', 'Luis', 'Orden Ficticio', 'M', date '1985-05-05', '0990000002', 'Calle Ficticia 2');

insert into storage.objects (bucket_id, name, owner_id)
values ('adjuntos-orden', '00000000-0000-4000-c000-000000000002/6f1d2c3a-4b5e-4f60-8a7b-9c0d1e2f3a4b.pdf', '00000000-0000-4000-c000-000000000002');

create temp table t_ord (n int primary key, r jsonb) on commit drop;
grant select, insert on t_ord to authenticated;

-- ---------------------------------------------------------------------------
-- CA1: dos órdenes con LAB y ECO el mismo día → LAB-001/ECO-001 y LAB-002/ECO-002
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-c000-000000000002","role":"authenticated"}';

insert into t_ord values (1, public.crear_orden(
  (select id from public.paciente where identificacion = 'ORDTEST01'),
  array[(select id from public.servicio where codigo = 'LAB-BH'),
        (select id from public.servicio where codigo = 'ECO-ABD'),
        (select id from public.servicio where codigo = 'LAB-GLU')]
));
insert into t_ord values (2, public.crear_orden(
  (select id from public.paciente where identificacion = 'ORDTEST02'),
  array[(select id from public.servicio where codigo = 'ECO-REN'),
        (select id from public.servicio where codigo = 'LAB-CRE')],
  'externa', '  Dr.   Médico   Ficticio ', '00000000-0000-4000-c000-000000000002/6f1d2c3a-4b5e-4f60-8a7b-9c0d1e2f3a4b.pdf'
));

select results_eq(
  $$ select t.codigo from public.turno t where t.orden_id = (select (r ->> 'orden_id')::bigint from t_ord where n = 1) order by t.area $$,
  $$ values ('ECO-001'::text), ('LAB-001') $$,
  'CA1: la primera orden recibe ECO-001 y LAB-001'
);
select results_eq(
  $$ select t.codigo from public.turno t where t.orden_id = (select (r ->> 'orden_id')::bigint from t_ord where n = 2) order by t.area $$,
  $$ values ('ECO-002'::text), ('LAB-002') $$,
  'CA1: la segunda orden recibe ECO-002 y LAB-002'
);
select is(
  (select jsonb_path_query_array(r, '$.turnos[*].codigo') from t_ord where n = 1),
  '["ECO-001", "LAB-001"]'::jsonb,
  'crear_orden devuelve los turnos'
);
select is(
  (select count(*)::int from public.turno where orden_id = (select (r ->> 'orden_id')::bigint from t_ord where n = 1)),
  2, 'un solo turno por área aunque haya dos estudios de LAB'
);

-- Datos de la orden
select results_eq(
  $$ select o.estado_pago, o.subtotal, o.descuento, o.total, o.origen, o.fecha = app.hoy(), o.created_by
     from public.orden o where o.id = (select (r ->> 'orden_id')::bigint from t_ord where n = 1) $$,
  $$ values ('PENDIENTE'::text, 34.00::numeric, 0.00::numeric, 34.00::numeric, 'VENTANILLA'::text, true,
             '00000000-0000-4000-c000-000000000002'::uuid) $$,
  'la orden nace PENDIENTE, con subtotal = suma de precios, origen VENTANILLA y la recepcionista como autora'
);
select ok(
  (select r ->> 'codigo' ~ '^ORD-[0-9]{6}$' from t_ord where n = 1),
  'código de orden ORD-000001'
);
select is(
  (select (o2.codigo > o1.codigo) from public.orden o1, public.orden o2
   where o1.id = (select (r ->> 'orden_id')::bigint from t_ord where n = 1)
     and o2.id = (select (r ->> 'orden_id')::bigint from t_ord where n = 2)),
  true, 'los códigos de orden son correlativos'
);
select results_eq(
  $$ select o.origen, o.medico_solicitante, o.adjunto_orden from public.orden o
     where o.id = (select (r ->> 'orden_id')::bigint from t_ord where n = 2) $$,
  $$ values ('EXTERNA'::text, 'Dr. Médico Ficticio'::text, '00000000-0000-4000-c000-000000000002/6f1d2c3a-4b5e-4f60-8a7b-9c0d1e2f3a4b.pdf'::text) $$,
  'orden externa con médico solicitante (espacios normalizados) y adjunto'
);
select results_eq(
  $$ select s.codigo, e.area, e.precio_unitario, e.estado, e.tiempo_entrega,
            e.fecha_compromiso = e.created_at + make_interval(hours => s.horas_estimadas)
     from public.estudio e join public.servicio s on s.id = e.servicio_id
     where e.orden_id = (select (r ->> 'orden_id')::bigint from t_ord where n = 1) order by e.id $$,
  $$ values ('LAB-BH'::text, 'LAB'::text, 6.00::numeric, 'PENDIENTE'::text, 'RUTINA'::text, true),
            ('ECO-ABD', 'ECO', 25.00, 'PENDIENTE', 'RUTINA', true),
            ('LAB-GLU', 'LAB', 3.00, 'PENDIENTE', 'RUTINA', true) $$,
  'estudios con área, precio, estado PENDIENTE y fecha compromiso = creación + horas estimadas'
);

-- Una orden solo de RX no mueve los contadores de LAB/ECO.
insert into t_ord values (3, public.crear_orden(
  (select id from public.paciente where identificacion = 'ORDTEST01'),
  array[(select id from public.servicio where area = 'RX' and activo order by id limit 1)]
));
select is(
  (select jsonb_path_query_array(r, '$.turnos[*].codigo') from t_ord where n = 3),
  '["RX-001"]'::jsonb, 'cada área tiene su propio contador'
);

-- ---------------------------------------------------------------------------
-- CA3 (secuencial): 10 órdenes seguidas → LAB-003..LAB-012 sin huecos ni duplicados
-- ---------------------------------------------------------------------------
insert into t_ord
select 10 + g, public.crear_orden(
  (select id from public.paciente where identificacion = 'ORDTEST02'),
  array[(select id from public.servicio where codigo = 'LAB-URE')])
from generate_series(1, 10) g;

select results_eq(
  $$ select t.numero from public.turno t where t.area = 'LAB' and t.fecha = app.hoy() order by t.numero $$,
  $$ select generate_series(1, 12) $$,
  'CA3: los turnos de LAB del día van de 1 a 12 sin huecos ni duplicados'
);
select is(
  (select max(codigo) from public.turno where area = 'LAB' and fecha = app.hoy()),
  'LAB-012', 'formato LAB-012'
);

-- ---------------------------------------------------------------------------
-- Precio congelado: cambiar el catálogo no altera órdenes antiguas
-- ---------------------------------------------------------------------------
set local request.jwt.claims = '{"sub":"00000000-0000-4000-c000-000000000001","role":"authenticated"}';
update public.servicio set precio = 9.99 where codigo = 'LAB-BH';
select results_eq(
  $$ select e.precio_unitario, o.subtotal from public.estudio e join public.orden o on o.id = e.orden_id
     where e.orden_id = (select (r ->> 'orden_id')::bigint from t_ord where n = 1)
       and e.servicio_id = (select id from public.servicio where codigo = 'LAB-BH') $$,
  $$ values (6.00::numeric, 34.00::numeric) $$,
  'el precio del estudio y el subtotal no cambian al cambiar el catálogo'
);
update public.servicio set activo = false where codigo = 'LAB-TPT';

-- ---------------------------------------------------------------------------
-- Validaciones (como Recepción)
-- ---------------------------------------------------------------------------
set local request.jwt.claims = '{"sub":"00000000-0000-4000-c000-000000000002","role":"authenticated"}';

select throws_ok(
  $$ select public.crear_orden(999999999, array[(select id from public.servicio where codigo = 'LAB-BH')]) $$,
  'P0002', 'No se encontró el paciente. Búsquelo o regístrelo antes de crear la orden.',
  'paciente inexistente → NO_ENCONTRADO'
);
select throws_ok(
  $$ select public.crear_orden((select id from public.paciente where identificacion = 'ORDTEST01'), array[]::bigint[]) $$,
  '22023', 'Agregue al menos un servicio a la orden.',
  'orden sin servicios → DATO_INVALIDO'
);
select throws_ok(
  $$ select public.crear_orden((select id from public.paciente where identificacion = 'ORDTEST01'), null) $$,
  '22023', 'Agregue al menos un servicio a la orden.',
  'servicios NULL → DATO_INVALIDO'
);
select throws_ok(
  $$ select public.crear_orden((select id from public.paciente where identificacion = 'ORDTEST01'),
       array[(select id from public.servicio where codigo = 'LAB-BH'), (select id from public.servicio where codigo = 'LAB-BH')]) $$,
  '22023', 'Hay servicios repetidos en la orden. Agregue cada servicio una sola vez.',
  'servicio repetido → DATO_INVALIDO'
);
select throws_ok(
  $$ select public.crear_orden((select id from public.paciente where identificacion = 'ORDTEST01'),
       array[(select id from public.servicio where codigo = 'LAB-TPT')]) $$,
  'P0001', 'Uno o más servicios ya no están disponibles. Actualice la lista de servicios e intente de nuevo.',
  'servicio inactivo → SERVICIO_NO_DISPONIBLE'
);
select throws_ok(
  $$ select public.crear_orden((select id from public.paciente where identificacion = 'ORDTEST01'), array[-1::bigint]) $$,
  'P0001', 'Uno o más servicios ya no están disponibles. Actualice la lista de servicios e intente de nuevo.',
  'servicio inexistente → SERVICIO_NO_DISPONIBLE'
);
select throws_ok(
  $$ select public.crear_orden((select id from public.paciente where identificacion = 'ORDTEST01'),
       array[(select id from public.servicio where codigo = 'LAB-BH')], 'DOMICILIO') $$,
  '22023', 'El origen de la orden debe ser ventanilla o externa.',
  'origen desconocido → DATO_INVALIDO'
);
select is(
  (select count(*)::int from public.turno where area = 'LAB' and fecha = app.hoy()),
  12, 'las órdenes rechazadas no consumen turnos'
);
select is(
  (select max(numero) from public.turno where area = 'LAB' and fecha = app.hoy()),
  12, 'ni dejan huecos en el contador'
);

-- Nadie escribe directo: solo por RPC.
select throws_ok(
  $$ insert into public.orden (codigo, paciente_id, fecha, origen, subtotal)
     values ('ORD-999999', (select id from public.paciente where identificacion = 'ORDTEST01'), app.hoy(), 'VENTANILLA', 0) $$,
  '42501', null, 'recepción no inserta órdenes directamente'
);
select throws_ok(
  $$ update public.orden set estado_pago = 'PAGADO' $$,
  '42501', null, 'recepción no cambia el estado de pago directamente'
);
select throws_ok(
  $$ update public.turno set numero = 99 $$,
  '42501', null, 'nadie cambia un turno directamente'
);
select throws_ok(
  $$ select app.siguiente_contador('orden') $$,
  '42501', null, 'authenticated no puede mover un contador'
);
select throws_ok(
  $$ select * from app.contador $$,
  '42501', null, 'authenticated no lee los contadores'
);

-- ---------------------------------------------------------------------------
-- Permisos por rol
-- ---------------------------------------------------------------------------
set local request.jwt.claims = '{"sub":"00000000-0000-4000-c000-000000000003","role":"authenticated"}';
select throws_ok(
  $$ select public.crear_orden((select min(id) from public.paciente), array[(select id from public.servicio where codigo = 'LAB-BH')]) $$,
  '42501', 'No tiene permisos para realizar esta operación.',
  'un técnico no crea órdenes'
);
select is(
  (select count(*)::int from public.estudio where area <> 'LAB'), 0,
  'el técnico de LAB solo ve estudios de LAB'
);
select is(
  (select count(*)::int from public.turno where area <> 'LAB'), 0,
  'el técnico de LAB solo ve turnos de LAB'
);
select is(
  (select count(*)::int from public.orden), 12,
  'el técnico de LAB ve solo las órdenes con estudios de LAB (no la de RX)'
);

-- Los técnicos identifican al paciente por paciente_basico (TITA-191), sin contacto.
select results_eq(
  $$ select e.area, pb.identificacion, pb.nombres, pb.apellidos, pb.sexo, pb.edad is not null
     from public.estudio e
     join public.orden o on o.id = e.orden_id
     join public.paciente_basico pb on pb.id = o.paciente_id
     where o.id = (select (r ->> 'orden_id')::bigint from t_ord where n = 1)
     order by e.id $$,
  $$ values ('LAB'::text, 'ORDTEST01'::text, 'Ana'::text, 'Orden Ficticia'::text, 'F'::text, true),
            ('LAB', 'ORDTEST01', 'Ana', 'Orden Ficticia', 'F', true) $$,
  'el técnico de LAB ve sus estudios con los datos básicos del paciente (paciente_basico)'
);
select is(
  (select count(*)::int from public.orden o join public.paciente p on p.id = o.paciente_id), 0,
  'desde sus órdenes, el técnico no llega a la ficha completa (teléfono, dirección)'
);
select is(
  (select count(*)::int from information_schema.columns
   where table_schema = 'public' and table_name = 'paciente_basico'
     and column_name in ('telefono', 'direccion', 'correo', 'representante')), 0,
  'paciente_basico no expone teléfono, dirección, correo ni representante'
);

set local request.jwt.claims = '{"sub":"00000000-0000-4000-c000-000000000004","role":"authenticated"}';
select results_eq(
  $$ select count(*)::int from public.orden $$, $$ values (1) $$,
  'el técnico de RX solo ve la orden de RX'
);

set local request.jwt.claims = '{"sub":"00000000-0000-4000-c000-000000000002","role":"authenticated"}';
select is((select count(*)::int from public.orden), 13, 'recepción ve todas las órdenes');
select results_eq(
  $$ select p.telefono, p.direccion from public.orden o join public.paciente p on p.id = o.paciente_id
     where o.id = (select (r ->> 'orden_id')::bigint from t_ord where n = 1) $$,
  $$ values ('0990000001'::text, 'Calle Ficticia 1'::text) $$,
  'recepción sí ve el contacto del paciente de la orden'
);

set local request.jwt.claims = '{"sub":"00000000-0000-4000-c000-000000000001","role":"authenticated"}';
select throws_ok(
  $$ delete from public.orden $$,
  '42501', null, 'ni el admin borra órdenes'
);

reset request.jwt.claims;
set local role anon;
select throws_ok($$ select * from public.orden $$, '42501', null, 'anon no lee órdenes');
select throws_ok(
  $$ select public.crear_orden(1, array[1::bigint]) $$,
  '42501', null, 'anon no ejecuta crear_orden'
);
reset role;

-- ---------------------------------------------------------------------------
-- CA2: al día siguiente el contador del área empieza en 1
-- ---------------------------------------------------------------------------
select is(
  app.siguiente_contador('turno:LAB:' || to_char(app.hoy() + 1, 'YYYY-MM-DD')),
  1::bigint, 'CA2: el primer turno de LAB del día siguiente es el 1 (LAB-001)'
);
select is(
  app.siguiente_contador('turno:LAB:' || to_char(app.hoy(), 'YYYY-MM-DD')),
  13::bigint, 'el contador de hoy sigue donde iba'
);

-- ---------------------------------------------------------------------------
-- Auditoría y borrado
-- ---------------------------------------------------------------------------
select is(
  (select usuario_id from public.audit_log
   where tabla = 'public.orden' and accion = 'INSERT'
     and registro_id = (select r ->> 'orden_id' from t_ord where n = 1)),
  '00000000-0000-4000-c000-000000000002'::uuid,
  'la creación de la orden queda en audit_log con la recepcionista'
);
select ok(
  exists (select 1 from public.audit_log where tabla = 'public.estudio' and accion = 'INSERT')
  and exists (select 1 from public.audit_log where tabla = 'public.turno' and accion = 'INSERT'),
  'estudios y turnos quedan en audit_log'
);
select throws_ok($$ delete from app.contador $$, '42501', null, 'los contadores no se borran');

select * from finish();
rollback;
