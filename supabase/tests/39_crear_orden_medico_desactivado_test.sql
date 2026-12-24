-- pgTAP — TITA-258: crear_orden con el médico solo en texto rechaza al médico
-- desactivado (ESTADO_INVALIDO) sin consumir número de orden ni turno.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(7);

insert into auth.users (id, email) values
  ('00000000-0000-4000-d258-000000000001', 'admin.t258@ejemplo.test'),
  ('00000000-0000-4000-d258-000000000003', 'recepcion.t258@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area) values
  ('00000000-0000-4000-d258-000000000001', 'Admin T258 Prueba', 'admin', null),
  ('00000000-0000-4000-d258-000000000003', 'Recepción T258 Prueba', 'recepcion', null);
insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono, direccion) values
  ('PASAPORTE', 'T258TEST01', 'Mario', 'Médico Ficticio', 'M', date '1980-01-01', '0990000258', 'Calle Ficticia 258');
insert into public.servicio (codigo, nombre, area, precio, tiempo_entrega, horas_estimadas) values
  ('TEST-T258-LAB', 'Laboratorio de prueba T258', 'LAB', 10.00, 'RUTINA', 24);

create function pg_temp.como(p_n text) returns void language sql
as $$ select set_config('request.jwt.claims',
         json_build_object('sub', '00000000-0000-4000-d258-00000000000' || p_n, 'role', 'authenticated')::text, true) $$;
grant execute on function pg_temp.como(text) to authenticated;
create function pg_temp.pac() returns bigint language sql
as $$ select id from public.paciente where identificacion = 'T258TEST01' $$;
create function pg_temp.srv() returns bigint language sql
as $$ select id from public.servicio where codigo = 'TEST-T258-LAB' $$;
grant execute on function pg_temp.pac(), pg_temp.srv() to authenticated;
create temp table t_c (n text primary key, v bigint) on commit drop;
grant select, insert on t_c to authenticated;

set local role authenticated;
select pg_temp.como('3');
select public.abrir_caja(0.00);
select public.crear_medico('Dr. Activo Ficticio T258');
select public.crear_medico('Dr. Inactivo Ficticio T258');
-- Orden de solo texto con médico activo: sigue funcionando y enlaza al existente.
select ok((public.crear_orden(pg_temp.pac(), array[pg_temp.srv()], 'VENTANILLA', 'Dr Activo Ficticio T258') ->> 'medico_id') is not null,
  'médico activo en texto: crea la orden');
reset role;

-- El admin desactiva a «Inactivo».
set local role authenticated;
select pg_temp.como('1');
select public.actualizar_medico(
  (select id from public.medico where clave = app.clave_medico('Dr. Inactivo Ficticio T258')),
  'Dr. Inactivo Ficticio T258', null, null, null, false);
reset role;
select is((select activo from public.medico where clave = app.clave_medico('Dr. Inactivo Ficticio T258')), false,
  'el médico queda desactivado');

create temp table t_antes on commit drop as
  select (select count(*) from public.orden) as ordenes,
         (select count(*) from public.turno) as turnos,
         (select ultimo from app.contador where clave = 'orden') as c_orden,
         (select string_agg(clave || '=' || ultimo, ',' order by clave) from app.contador where clave like 'turno:%') as c_turnos,
         (select count(*) from public.medico) as medicos;

set local role authenticated;
select pg_temp.como('3');
select throws_ok(
  $$ select public.crear_orden(pg_temp.pac(), array[pg_temp.srv()], 'VENTANILLA', 'Dr. Inactivo Ficticio T258') $$,
  'P0001', 'El médico «Dr. Inactivo Ficticio T258» ya existe pero está desactivado. Elija otro o pida al administrador que lo active.',
  'solo texto con el nombre del médico desactivado: ESTADO_INVALIDO');
select throws_ok(
  $$ select public.crear_orden(pg_temp.pac(), array[pg_temp.srv()], 'VENTANILLA', 'dr  INACTIVO ficticio t258') $$,
  'P0001', null, 'una variante con la misma clave también se rechaza');
reset role;

select is(
  (select row(ordenes, turnos, c_orden, c_turnos, medicos) from t_antes),
  (select row((select count(*) from public.orden), (select count(*) from public.turno),
              (select ultimo from app.contador where clave = 'orden'),
              (select string_agg(clave || '=' || ultimo, ',' order by clave) from app.contador where clave like 'turno:%'),
              (select count(*) from public.medico))),
  'no se creó orden, turno ni médico y no se consumió ningún contador');

set local role authenticated;
select pg_temp.como('3');
select is((public.crear_orden(pg_temp.pac(), array[pg_temp.srv()], 'VENTANILLA', 'Dr. Nuevo Ficticio T258') ->> 'medico_id') is not null, true,
  'médico nuevo en texto: se crea y enlaza');
reset role;
select is((select count(*) from public.medico where clave = app.clave_medico('Dr. Nuevo Ficticio T258')), 1::bigint,
  'el médico nuevo quedó en el catálogo');

select * from finish();
rollback;
