-- pgTAP — TITA-245: perfiles de exámenes. Un perfil solo agrupa servicios; al
-- elegirlo, la orden es idéntica a agregar sus servicios uno a uno (precios
-- vigentes). Un servicio desactivado no se agrega y se informa. RLS: todos los
-- usuarios activos leen; solo admin y dueño editan (por RPC).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(44);

-- ---------------------------------------------------------------------------
-- Estructura
-- ---------------------------------------------------------------------------
select has_table('public', 'perfil_examen', 'existe perfil_examen');
select has_table('public', 'perfil_examen_servicio', 'existe perfil_examen_servicio');
select fk_ok('public', 'perfil_examen_servicio', 'perfil_id', 'public', 'perfil_examen', 'id', 'perfil_id referencia perfil_examen');
select fk_ok('public', 'perfil_examen_servicio', 'servicio_id', 'public', 'servicio', 'id', 'servicio_id referencia servicio');
select has_index('public', 'perfil_examen_servicio', 'perfil_examen_servicio_servicio_idx', 'índice por servicio');
select has_trigger('public', 'perfil_examen', 'perfil_examen_auditar', 'perfil_examen está auditado');
select has_trigger('public', 'perfil_examen_servicio', 'perfil_examen_servicio_sin_delete', 'perfil_examen_servicio no se borra');
select ok(
  (select bool_and(c.relrowsecurity) from pg_class c
   where c.oid in ('public.perfil_examen'::regclass, 'public.perfil_examen_servicio'::regclass)),
  'ambas tablas tienen RLS'
);
select ok(
  not has_table_privilege('authenticated', 'public.perfil_examen', 'insert')
  and not has_table_privilege('authenticated', 'public.perfil_examen', 'update')
  and not has_table_privilege('authenticated', 'public.perfil_examen_servicio', 'insert')
  and not has_table_privilege('authenticated', 'public.perfil_examen_servicio', 'update')
  and not has_table_privilege('authenticated', 'public.perfil_examen', 'delete')
  and not has_table_privilege('anon', 'public.perfil_examen', 'select')
  and not has_table_privilege('anon', 'public.perfil_examen_servicio', 'select'),
  'sin escritura directa ni acceso anónimo'
);
select ok(
  (select bool_and(prosecdef) from pg_proc
   where oid in ('public.guardar_perfil_examen(bigint, text, bigint[], boolean)'::regprocedure,
                 'public.expandir_perfil_examen(bigint)'::regprocedure)),
  'las RPC son SECURITY DEFINER'
);
select ok(
  not has_function_privilege('anon', 'public.guardar_perfil_examen(bigint, text, bigint[], boolean)', 'execute')
  and not has_function_privilege('anon', 'public.expandir_perfil_examen(bigint)', 'execute'),
  'anon no ejecuta las RPC'
);

-- ---------------------------------------------------------------------------
-- Perfiles iniciales
-- ---------------------------------------------------------------------------
select results_eq(
  $$ select nombre from public.perfil_examen order by nombre $$,
  array['Control diabético', 'Hepático', 'Perfil lipídico', 'Prenatal', 'Renal'],
  'existen los 5 perfiles iniciales'
);
select is(
  (select string_agg(s.codigo, ',' order by s.codigo)
   from public.perfil_examen_servicio ps
   join public.servicio s on s.id = ps.servicio_id
   join public.perfil_examen p on p.id = ps.perfil_id
   where p.nombre = 'Renal'),
  'LAB-AUR,LAB-CRE,LAB-EMO,LAB-URE', 'el perfil Renal trae urea, creatinina, ácido úrico y EMO'
);

-- ---------------------------------------------------------------------------
-- Datos de prueba (ficticios)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-d245-000000000001', 'admin.t245@ejemplo.test'),
  ('00000000-0000-4000-d245-000000000002', 'dueno.t245@ejemplo.test'),
  ('00000000-0000-4000-d245-000000000003', 'recepcion.t245@ejemplo.test'),
  ('00000000-0000-4000-d245-000000000004', 'tecnico.t245@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area, registro_profesional) values
  ('00000000-0000-4000-d245-000000000001', 'Admin T245 Prueba', 'admin', null, null),
  ('00000000-0000-4000-d245-000000000002', 'Dueño T245 Prueba', 'dueno', null, null),
  ('00000000-0000-4000-d245-000000000003', 'Recepción T245 Prueba', 'recepcion', null, null),
  ('00000000-0000-4000-d245-000000000004', 'Técnico T245 Prueba', 'tecnico', 'LAB', 'PRUEBA-LAB-245');
insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono, direccion) values
  ('PASAPORTE', 'T245TEST01', 'Rosa', 'Perfil Ficticia', 'F', date '1990-03-03', '0990000245', 'Calle Ficticia 245');
insert into public.servicio (codigo, nombre, area, precio, tiempo_entrega, horas_estimadas) values
  ('TEST-T245-A',   'Examen A de prueba T245',   'LAB', 7.50, 'RUTINA', 4),
  ('TEST-T245-B',   'Examen B de prueba T245',   'LAB', 4.25, 'RUTINA', 4),
  ('TEST-T245-ECO', 'Ecografía de prueba T245',  'ECO', 30.00, 'RUTINA', 1),
  ('TEST-T245-OFF', 'Examen que se desactiva T245', 'LAB', 9.00, 'RUTINA', 4);
insert into public.servicio (codigo, nombre, area, precio, tiempo_entrega, horas_estimadas, activo) values
  ('TEST-T245-INA', 'Examen inactivo T245', 'LAB', 5.00, 'RUTINA', 4, false);

create temp table t_p (n text primary key, r jsonb) on commit drop;
grant select, insert, update on t_p to authenticated;
create function pg_temp.v(p_n text, p_k text) returns text language sql
as $$ select r ->> p_k from t_p where n = p_n $$;
grant execute on function pg_temp.v(text, text) to authenticated;
create function pg_temp.sid(p_codigo text) returns bigint language sql
as $$ select id from public.servicio where codigo = p_codigo $$;
grant execute on function pg_temp.sid(text) to authenticated;
create function pg_temp.como(p_uid text) returns void language sql
as $$ select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p_uid), true) $$;
-- Estudios de una orden, en forma comparable (sin ids ni fechas).
create function pg_temp.estudios(p_orden text) returns text language sql
as $$
  select string_agg(format('%s|%s|%s|%s', e.servicio_id, e.area, e.precio_unitario, e.tiempo_entrega), ';'
                    order by e.servicio_id)
  from public.estudio e where e.orden_id = (select (r ->> 'orden_id')::bigint from t_p where n = p_orden)
$$;
grant execute on function pg_temp.estudios(text) to authenticated;

set local role authenticated;

-- ---------------------------------------------------------------------------
-- Edición: admin y dueño sí; recepción y técnico no.
-- ---------------------------------------------------------------------------
select pg_temp.como('00000000-0000-4000-d245-000000000001');
select lives_ok(
  $$ insert into t_p values ('p1', public.guardar_perfil_examen(null, '  Perfil   de prueba T245 ',
       array[pg_temp.sid('TEST-T245-A'), pg_temp.sid('TEST-T245-B'), pg_temp.sid('TEST-T245-ECO')])) $$,
  'admin crea un perfil'
);
select is(pg_temp.v('p1', 'nombre'), 'Perfil de prueba T245', 'el nombre se guarda sin espacios de más');
select throws_ok(
  $$ select public.guardar_perfil_examen(null, 'perfil de PRUEBA t245', array[pg_temp.sid('TEST-T245-A')]) $$,
  '23505', 'Ya existe un perfil con ese nombre.', 'nombre repetido (sin distinguir mayúsculas): DUPLICADO'
);
select throws_ok(
  $$ select public.guardar_perfil_examen(null, 'Perfil con inactivo T245', array[pg_temp.sid('TEST-T245-INA')]) $$,
  'P0001', 'No se puede agregar un servicio desactivado al perfil.', 'no se agrega un servicio ya desactivado'
);
select throws_ok(
  $$ select public.guardar_perfil_examen(null, 'Perfil vacío T245', array[]::bigint[]) $$,
  '22023', 'Agregue al menos un servicio al perfil.', 'un perfil necesita al menos un servicio'
);
select throws_ok(
  $$ select public.guardar_perfil_examen(null, 'Perfil repetido T245', array[pg_temp.sid('TEST-T245-A'), pg_temp.sid('TEST-T245-A')]) $$,
  '22023', null, 'servicios repetidos: DATO_INVALIDO'
);
select throws_ok(
  $$ select public.guardar_perfil_examen(null, '   ', array[pg_temp.sid('TEST-T245-A')]) $$,
  '22023', 'Indique el nombre del perfil.', 'nombre vacío: DATO_INVALIDO'
);
select throws_ok(
  $$ select public.guardar_perfil_examen(-1, 'No existe T245', array[pg_temp.sid('TEST-T245-A')]) $$,
  'P0002', 'No se encontró el perfil.', 'editar un perfil inexistente: NO_ENCONTRADO'
);

select pg_temp.como('00000000-0000-4000-d245-000000000002');
select lives_ok(
  $$ insert into t_p values ('p2', public.guardar_perfil_examen(null, 'Perfil del dueño T245',
       array[pg_temp.sid('TEST-T245-A'), pg_temp.sid('TEST-T245-OFF')])) $$,
  'el dueño crea un perfil'
);

select pg_temp.como('00000000-0000-4000-d245-000000000003');
select throws_ok(
  $$ select public.guardar_perfil_examen(null, 'Perfil de recepción T245', array[pg_temp.sid('TEST-T245-A')]) $$,
  '42501', null, 'recepción no crea perfiles'
);
select throws_ok(
  $$ update public.perfil_examen set nombre = 'X' $$,
  '42501', null, 'recepción no edita la tabla directo'
);
select pg_temp.como('00000000-0000-4000-d245-000000000004');
select throws_ok(
  $$ select public.guardar_perfil_examen((pg_temp.v('p1', 'id'))::bigint, 'X', array[pg_temp.sid('TEST-T245-A')]) $$,
  '42501', null, 'el técnico no edita perfiles'
);

-- ---------------------------------------------------------------------------
-- Lectura: recepción y técnico leen.
-- ---------------------------------------------------------------------------
select pg_temp.como('00000000-0000-4000-d245-000000000003');
select is(
  (select count(*)::int from public.perfil_examen_servicio
   where perfil_id = (pg_temp.v('p1', 'id'))::bigint and activo),
  3, 'recepción lee los servicios de un perfil'
);
select pg_temp.como('00000000-0000-4000-d245-000000000004');
select ok((select count(*) from public.perfil_examen) >= 7, 'el técnico lee los perfiles');

-- ---------------------------------------------------------------------------
-- Expandir y crear la orden: idéntica a agregar uno a uno.
-- ---------------------------------------------------------------------------
-- El admin cambia un precio: el perfil usa el precio VIGENTE.
select pg_temp.como('00000000-0000-4000-d245-000000000001');  -- el admin edita el catálogo
update public.servicio set precio = 8.00 where codigo = 'TEST-T245-A';
set local role authenticated;

select pg_temp.como('00000000-0000-4000-d245-000000000004');
select throws_ok(
  $$ select public.expandir_perfil_examen((pg_temp.v('p1', 'id'))::bigint) $$,
  '42501', null, 'el técnico no expande perfiles'
);

select pg_temp.como('00000000-0000-4000-d245-000000000003');
select lives_ok(
  $$ insert into t_p values ('x1', public.expandir_perfil_examen((pg_temp.v('p1', 'id'))::bigint)) $$,
  'recepción expande un perfil'
);
select is(
  (select string_agg(s ->> 'codigo' || '=' || (s ->> 'precio'), ',' order by s ->> 'codigo')
   from t_p, jsonb_array_elements(r -> 'servicios') s where n = 'x1'),
  'TEST-T245-A=8.00,TEST-T245-B=4.25,TEST-T245-ECO=30.00',
  'expandir devuelve los servicios con el precio vigente'
);
select is((select jsonb_array_length(r -> 'omitidos') from t_p where n = 'x1'), 0, 'sin omitidos');

select lives_ok(
  $$ insert into t_p values ('o_perfil', public.crear_orden(
       (select id from public.paciente where identificacion = 'T245TEST01'),
       (select array_agg((s ->> 'id')::bigint) from t_p, jsonb_array_elements(r -> 'servicios') s where n = 'x1'))) $$,
  'orden creada con los servicios del perfil'
);
select lives_ok(
  $$ insert into t_p values ('o_manual', public.crear_orden(
       (select id from public.paciente where identificacion = 'T245TEST01'),
       array[pg_temp.sid('TEST-T245-ECO'), pg_temp.sid('TEST-T245-B'), pg_temp.sid('TEST-T245-A')])) $$,
  'orden creada agregando los mismos servicios uno a uno'
);
select is(pg_temp.estudios('o_perfil'), pg_temp.estudios('o_manual'),
  'los estudios (servicio, área, precio, entrega) son idénticos');
select ok(
  pg_temp.v('o_perfil', 'subtotal') = pg_temp.v('o_manual', 'subtotal')
  and pg_temp.v('o_perfil', 'total') = pg_temp.v('o_manual', 'total')
  and pg_temp.v('o_perfil', 'subtotal')::numeric = 42.25,
  'subtotal y total iguales: la suma de los precios vigentes (42.25)'
);
select is(
  (select jsonb_agg(t ->> 'area' order by t ->> 'area') from t_p, jsonb_array_elements(r -> 'turnos') t where n = 'o_perfil'),
  (select jsonb_agg(t ->> 'area' order by t ->> 'area') from t_p, jsonb_array_elements(r -> 'turnos') t where n = 'o_manual'),
  'los turnos salen para las mismas áreas'
);

-- ---------------------------------------------------------------------------
-- Servicio desactivado dentro de un perfil: no se agrega y se informa.
-- ---------------------------------------------------------------------------
select pg_temp.como('00000000-0000-4000-d245-000000000001');  -- el admin edita el catálogo
update public.servicio set activo = false where codigo = 'TEST-T245-OFF';
set local role authenticated;
select pg_temp.como('00000000-0000-4000-d245-000000000003');
select lives_ok(
  $$ insert into t_p values ('x2', public.expandir_perfil_examen((pg_temp.v('p2', 'id'))::bigint)) $$,
  'recepción expande el perfil con un servicio desactivado'
);
select is(
  (select string_agg(s ->> 'codigo', ',') from t_p, jsonb_array_elements(r -> 'servicios') s where n = 'x2'),
  'TEST-T245-A', 'solo se agrega el servicio activo'
);
select is(
  (select string_agg(s ->> 'codigo', ',') from t_p, jsonb_array_elements(r -> 'omitidos') s where n = 'x2'),
  'TEST-T245-OFF', 'el desactivado aparece en omitidos para avisar'
);

-- El dueño edita: conserva el inactivo que ya estaba y quita B del perfil 1.
select pg_temp.como('00000000-0000-4000-d245-000000000002');
select lives_ok(
  $$ select public.guardar_perfil_examen((pg_temp.v('p2', 'id'))::bigint, 'Perfil del dueño T245',
       array[pg_temp.sid('TEST-T245-A'), pg_temp.sid('TEST-T245-OFF')]) $$,
  'editar sin cambios conserva un servicio que se desactivó después'
);
select lives_ok(
  $$ select public.guardar_perfil_examen((pg_temp.v('p1', 'id'))::bigint, 'Perfil de prueba T245',
       array[pg_temp.sid('TEST-T245-A'), pg_temp.sid('TEST-T245-ECO')]) $$,
  'el dueño quita un servicio de un perfil'
);
select is(
  (select string_agg(s.codigo || ':' || ps.activo, ',' order by s.codigo)
   from public.perfil_examen_servicio ps join public.servicio s on s.id = ps.servicio_id
   where ps.perfil_id = (pg_temp.v('p1', 'id'))::bigint),
  'TEST-T245-A:true,TEST-T245-B:false,TEST-T245-ECO:true',
  'quitar un servicio lo deja inactivo (no se borra)'
);

-- Perfil desactivado: Recepción ya no lo expande.
select lives_ok(
  $$ select public.guardar_perfil_examen((pg_temp.v('p1', 'id'))::bigint, 'Perfil de prueba T245',
       array[pg_temp.sid('TEST-T245-A'), pg_temp.sid('TEST-T245-ECO')], false) $$,
  'el dueño desactiva un perfil'
);
select pg_temp.como('00000000-0000-4000-d245-000000000003');
select throws_ok(
  $$ select public.expandir_perfil_examen((pg_temp.v('p1', 'id'))::bigint) $$,
  'P0001', 'El perfil no existe o está desactivado. Actualice la lista de servicios.',
  'un perfil desactivado no se expande: PERFIL_NO_DISPONIBLE'
);

select * from finish();
rollback;
