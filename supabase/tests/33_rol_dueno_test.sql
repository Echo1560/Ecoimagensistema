-- pgTAP — TITA-234: rol `dueno` («Dueño»). Trabaja en todas las áreas y en todo
-- el negocio (caja, descuentos, egresos, estado de resultados, catálogo,
-- inventario, pacientes, historial y estudios) pero NO en la administración
-- técnica: Usuarios (perfil_usuario), Auditoría y Áreas siguen solo para admin.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(49);

-- ---------------------------------------------------------------------------
-- Estructura
-- ---------------------------------------------------------------------------
select lives_ok(
  $$ insert into auth.users (id, email) values
       ('00000000-0000-4000-d234-000000000001', 'admin.t234@ejemplo.test'),
       ('00000000-0000-4000-d234-000000000002', 'dueno.t234@ejemplo.test'),
       ('00000000-0000-4000-d234-000000000003', 'recepcion.t234@ejemplo.test'),
       ('00000000-0000-4000-d234-000000000004', 'tecnico.t234@ejemplo.test');
     insert into public.perfil_usuario (id, nombre, rol, area, registro_profesional) values
       ('00000000-0000-4000-d234-000000000001', 'Admin T234 Prueba', 'admin', null, null),
       ('00000000-0000-4000-d234-000000000002', 'Dueño T234 Prueba', 'dueno', null, 'PRUEBA-DUE-234'),
       ('00000000-0000-4000-d234-000000000003', 'Recepción T234 Prueba', 'recepcion', null, null),
       ('00000000-0000-4000-d234-000000000004', 'Técnico T234 Prueba', 'tecnico', 'LAB', 'PRUEBA-LAB-234') $$,
  'el rol dueno es válido y no exige área'
);
select throws_ok(
  $$ insert into public.perfil_usuario (id, nombre, rol) values ('00000000-0000-4000-d234-000000000001', 'X', 'dueño') $$,
  '23514', null, 'un rol fuera de la lista sigue rechazado'
);
select ok(
  not has_function_privilege('anon', 'app.es_admin_sistema()', 'execute')
  and has_function_privilege('authenticated', 'app.es_admin_sistema()', 'execute'),
  'es_admin_sistema: solo authenticated'
);

insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono, direccion) values
  ('PASAPORTE', 'T234TEST01', 'Olga', 'Dueño Ficticia', 'F', date '1985-05-05', '0990000234', 'Calle Ficticia 234');
insert into public.servicio (codigo, nombre, area, precio, tiempo_entrega, horas_estimadas) values
  ('TEST-T234-ECO', 'Ecografía de prueba T234', 'ECO', 30.00, 'RUTINA', 24),
  ('TEST-T234-RX',  'Rayos X de prueba T234',   'RX',  20.00, 'RUTINA', 24),
  ('TEST-T234-LAB', 'Laboratorio de prueba T234', 'LAB', 10.00, 'RUTINA', 24);

create temp table t_d (n text primary key, r jsonb) on commit drop;
grant select, insert, update on t_d to authenticated;
create function pg_temp.v(p_n text, p_k text) returns text language sql
as $$ select r ->> p_k from t_d where n = p_n $$;
grant execute on function pg_temp.v(text, text) to authenticated;
create function pg_temp.est(p_area text) returns bigint language sql
as $$ select e.id from public.estudio e where e.orden_id = (select (r ->> 'orden_id')::bigint from t_d where n = 'orden') and e.area = p_area $$;
grant execute on function pg_temp.est(text) to authenticated;
create function pg_temp.como(p_uid text) returns void language sql
as $$ select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p_uid), true) $$;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.como('00000000-0000-4000-d234-000000000002');
select ok(app.es_admin(), 'dueño: es_admin() (gestión del negocio) es true');
select ok(not app.es_admin_sistema(), 'dueño: es_admin_sistema() es false');
select ok(app.tiene_rol('admin') and app.tiene_rol('tecnico') and app.tiene_rol('admin', 'recepcion'),
  'dueño: cumple las listas con admin o tecnico');
select ok(not app.tiene_rol('recepcion'), 'dueño: no cumple una lista solo de recepción');

select pg_temp.como('00000000-0000-4000-d234-000000000001');
select ok(app.es_admin() and app.es_admin_sistema(), 'admin: es_admin y es_admin_sistema');
select pg_temp.como('00000000-0000-4000-d234-000000000003');
select ok(not app.tiene_rol('admin', 'tecnico') and not app.es_admin(), 'recepción: sin cambios (no es admin ni técnico)');
select pg_temp.como('00000000-0000-4000-d234-000000000004');
select ok(not app.tiene_rol('admin') and not app.es_admin(), 'técnico: sin cambios (no es admin)');

-- ---------------------------------------------------------------------------
-- Caja, descuento y orden
-- ---------------------------------------------------------------------------
select pg_temp.como('00000000-0000-4000-d234-000000000002');
select lives_ok($$ insert into t_d values ('caja', public.abrir_caja(20.00)) $$, 'dueño: abre caja');
select lives_ok(
  $$ insert into t_d values ('aut', public.autorizar_descuento(5.00, 'Paciente frecuente', '00000000-0000-4000-d234-000000000002')) $$,
  'dueño: autoriza un descuento para sí mismo'
);
select lives_ok(
  $$ insert into t_d values ('orden', public.crear_orden(
       (select id from public.paciente where identificacion = 'T234TEST01'),
       array(select id from public.servicio where codigo like 'TEST-T234-%' order by id),
       'VENTANILLA', null, null, (pg_temp.v('aut', 'autorizacion'))::uuid)) $$,
  'dueño: crea la orden con su autorización de descuento'
);
select is(pg_temp.v('orden', 'total')::numeric, 55.00, 'la orden aplica el descuento del dueño');
select lives_ok(
  $$ select public.registrar_pagos(pg_temp.v('orden', 'orden_id')::bigint, '[{"metodo":"EFECTIVO","monto":"55.00"}]') $$,
  'dueño: cobra la orden'
);
select is(
  (select estado_pago from public.orden where id = pg_temp.v('orden', 'orden_id')::bigint), 'PAGADO',
  'la orden queda pagada'
);

-- ---------------------------------------------------------------------------
-- Estudios en todas las áreas (informe de ECO y RX, firma del dueño)
-- ---------------------------------------------------------------------------
reset role;
insert into storage.objects (bucket_id, name, owner_id, metadata) values
  ('estudios', pg_temp.est('ECO') || '/23400000-0000-4000-8000-000000000001.pdf',
   '00000000-0000-4000-d234-000000000002', '{"mimetype":"application/pdf","size":1000}'),
  ('estudios', pg_temp.est('RX') || '/23400000-0000-4000-8000-000000000002.pdf',
   '00000000-0000-4000-d234-000000000002', '{"mimetype":"application/pdf","size":1000}');
set local role authenticated;
select pg_temp.como('00000000-0000-4000-d234-000000000002');

select lives_ok($$ select public.cambiar_estado(pg_temp.est('ECO'), 'EN_PROCESO') $$, 'dueño: inicia el estudio de ECO');
select lives_ok(
  $$ select public.registrar_archivo_estudio(pg_temp.est('ECO'),
       pg_temp.est('ECO') || '/23400000-0000-4000-8000-000000000001.pdf', 'Informe eco.pdf') $$,
  'dueño: registra el informe de ECO'
);
select lives_ok($$ select public.cambiar_estado(pg_temp.est('ECO'), 'POR_VALIDAR') $$, 'dueño: pasa ECO a por validar');
select lives_ok($$ select public.validar_estudio(pg_temp.est('ECO')) $$, 'dueño: firma el estudio de ECO');

select lives_ok($$ select public.cambiar_estado(pg_temp.est('RX'), 'EN_PROCESO') $$, 'dueño: inicia el estudio de RX');
select lives_ok(
  $$ select public.registrar_archivo_estudio(pg_temp.est('RX'),
       pg_temp.est('RX') || '/23400000-0000-4000-8000-000000000002.pdf', 'Informe rx.pdf') $$,
  'dueño: registra el informe de RX'
);
select lives_ok($$ select public.cambiar_estado(pg_temp.est('RX'), 'POR_VALIDAR') $$, 'dueño: pasa RX a por validar');
select lives_ok($$ select public.validar_estudio(pg_temp.est('RX')) $$, 'dueño: firma el estudio de RX');

reset role;
select is(
  (select string_agg(estado || '/' || validado_nombre, ',' order by area) from public.estudio
   where id in (pg_temp.est('ECO'), pg_temp.est('RX'))),
  'COMPLETADO/Dueño T234 Prueba,COMPLETADO/Dueño T234 Prueba',
  'ECO y RX quedan completados con la firma del dueño'
);
-- Una descarga por enlace del paciente, para que la prueba de lectura de
-- descarga_resultado no pase solo por estar vacía.
with enlace as (
  insert into public.enlace_resultado (orden_id, token_hash, expira_at)
  values (pg_temp.v('orden', 'orden_id')::bigint, extensions.digest('t234-enlace', 'sha256'), now() + interval '1 day')
  returning id
)
insert into public.descarga_resultado (enlace_id, estudio_id, recurso)
select id, pg_temp.est('RX'), 'prueba-t234' from enlace;
set local role authenticated;
select pg_temp.como('00000000-0000-4000-d234-000000000002');

select lives_ok($$ select public.cambiar_estado(pg_temp.est('LAB'), 'EN_PROCESO') $$, 'dueño: también trabaja en Laboratorio');
select ok(app.puede_ver_archivo_estudio(pg_temp.est('RX')) and app.puede_subir_archivo_estudio(pg_temp.est('LAB')),
  'dueño: ve y sube archivos de cualquier área');
select is(
  (select count(*)::int from jsonb_array_elements(
     public.historial_paciente((select id from public.paciente where identificacion = 'T234TEST01')) -> 0 -> 'estudios')),
  3, 'dueño: el historial muestra los estudios de todas las áreas'
);
select is(
  (select count(*)::int from public.estudio where orden_id = pg_temp.v('orden', 'orden_id')::bigint), 3,
  'dueño: lee los estudios de todas las áreas (RLS)'
);

-- ---------------------------------------------------------------------------
-- Egresos, estado de resultados, cierre y reapertura de caja
-- ---------------------------------------------------------------------------
select lives_ok($$ select public.registrar_egreso('MANTENIMIENTO', 'Revisión del ecógrafo (prueba)', 15.00) $$,
  'dueño: registra un egreso que no es de caja chica');
select lives_ok($$ select public.estado_resultados(app.hoy(), app.hoy()) $$, 'dueño: ve el estado de resultados');
select lives_ok($$ select public.cerrar_caja(pg_temp.v('caja', 'sesion_id')::bigint, '[]', 'Cierre de prueba') $$,
  'dueño: cierra su caja');
select lives_ok($$ select public.reabrir_caja(pg_temp.v('caja', 'sesion_id')::bigint, 'Reapertura de prueba') $$,
  'dueño: reabre la caja');

-- ---------------------------------------------------------------------------
-- Catálogo, inventario y pacientes
-- ---------------------------------------------------------------------------
select isnt_empty(
  $$ update public.servicio set precio = 32.00 where codigo = 'TEST-T234-ECO' returning 1 $$,
  'dueño: edita el catálogo de precios'
);
select lives_ok(
  $$ insert into public.proveedor (nombre, ruc) values ('Proveedor T234 (ficticio)', '1799999999234') $$,
  'dueño: registra un proveedor'
);
select isnt_empty(
  $$ update public.paciente set telefono = '0990000235' where identificacion = 'T234TEST01' returning 1 $$,
  'dueño: edita un paciente'
);

-- ---------------------------------------------------------------------------
-- Lo que NO puede: Usuarios, Auditoría y Áreas
-- ---------------------------------------------------------------------------
select ok((select count(*) from public.perfil_usuario) >= 4, 'dueño: lee los perfiles (nombres de cajeros y firmantes)');
select throws_ok(
  $$ insert into public.perfil_usuario (id, nombre, rol) values ('00000000-0000-4000-d234-000000000009', 'Intruso', 'admin') $$,
  '42501', null, 'dueño: no crea usuarios'
);
select is_empty(
  $$ update public.perfil_usuario set nombre = 'Cambiado' where id = '00000000-0000-4000-d234-000000000003' returning 1 $$,
  'dueño: no edita otros usuarios'
);
select is_empty(
  $$ update public.perfil_usuario set rol = 'admin' where id = '00000000-0000-4000-d234-000000000002' returning 1 $$,
  'dueño: no se cambia de rol a sí mismo'
);
select is_empty($$ select 1 from public.audit_log limit 1 $$, 'dueño: no lee audit_log');
select is_empty($$ select 1 from public.acceso_expediente limit 1 $$, 'dueño: no lee acceso_expediente');
select is_empty($$ select 1 from public.descarga_resultado limit 1 $$, 'dueño: no lee descarga_resultado');
select is_empty(
  $$ update public.area set nombre = nombre where codigo = 'LAB' returning 1 $$,
  'dueño: no edita las áreas'
);

select pg_temp.como('00000000-0000-4000-d234-000000000001');
select isnt_empty($$ select 1 from public.audit_log limit 1 $$, 'admin: sigue leyendo audit_log');
select isnt_empty($$ select 1 from public.acceso_expediente limit 1 $$, 'admin: sigue leyendo acceso_expediente');
select isnt_empty($$ select 1 from public.descarga_resultado limit 1 $$, 'admin: sigue leyendo descarga_resultado');
select isnt_empty(
  $$ update public.perfil_usuario set nombre = 'Recepción T234 Editada' where id = '00000000-0000-4000-d234-000000000003' returning 1 $$,
  'admin: sigue editando usuarios'
);

reset role;
select is(
  (select rol from public.perfil_usuario where id = '00000000-0000-4000-d234-000000000002'), 'dueno',
  'el dueño conserva su rol'
);

select * from finish();
rollback;
