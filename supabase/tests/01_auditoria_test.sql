-- pgTAP — M0-05: audit_log, acceso_expediente y bloqueo de DELETE.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(38);

-- ---------------------------------------------------------------------------
-- Estructura
-- ---------------------------------------------------------------------------
select has_table('public', 'audit_log', 'existe audit_log');
select has_table('public', 'acceso_expediente', 'existe acceso_expediente');
select columns_are('public', 'audit_log',
  array['id', 'tabla', 'registro_id', 'accion', 'antes', 'despues', 'usuario_id', 'fecha'],
  'audit_log tiene tabla, registro, acción, antes, después, usuario y fecha');
select has_function('app', 'registrar_acceso', array['bigint', 'text'], 'existe app.registrar_acceso(paciente, recurso)');
select has_function('app', 'habilitar_auditoria', array['regclass', 'text'], 'existe el helper app.habilitar_auditoria');

-- Redes de seguridad para todas las migraciones futuras.
select is_empty(
  $$ select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('r', 'p')
       and (not exists (select 1 from pg_trigger t where t.tgrelid = c.oid and t.tgname = c.relname || '_sin_delete')
         or not exists (select 1 from pg_trigger t where t.tgrelid = c.oid and t.tgname = c.relname || '_sin_truncate')) $$,
  'todas las tablas de public bloquean DELETE y TRUNCATE'
);
select is_empty(
  $$ select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('r', 'p')
       and c.relname not in ('audit_log', 'acceso_expediente')
       and not exists (select 1 from pg_trigger t where t.tgrelid = c.oid and t.tgname = c.relname || '_auditar') $$,
  'todas las tablas de negocio de public tienen el trigger de auditoría'
);

-- ---------------------------------------------------------------------------
-- Datos de prueba (ficticios)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-000000000001', 'admin.prueba@ejemplo.test'),
  ('00000000-0000-4000-a000-000000000002', 'recepcion.prueba@ejemplo.test'),
  ('00000000-0000-4000-a000-000000000003', 'tecnico.prueba@ejemplo.test'),
  ('00000000-0000-4000-a000-000000000005', 'sinperfil.prueba@ejemplo.test');

insert into public.perfil_usuario (id, nombre, rol, area) values
  ('00000000-0000-4000-a000-000000000001', 'Ana Admin Prueba', 'admin', null),
  ('00000000-0000-4000-a000-000000000002', 'Rita Recepción Prueba', 'recepcion', null),
  ('00000000-0000-4000-a000-000000000003', 'Tomás Técnico Prueba', 'tecnico', 'LAB');

-- Pacientes 101 y 102: acceso_expediente.paciente_id tiene FK a paciente (M1-01).
insert into public.paciente (id, tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono)
overriding system value values
  (101, 'PASAPORTE', 'AUDIT101', 'Paciente', 'Auditoría Prueba', 'F', date '1990-01-01', '0990000101'),
  (102, 'PASAPORTE', 'AUDIT102', 'Paciente', 'Accesos Prueba',   'M', date '1990-01-01', '0990000102');

select results_eq(
  $$ select accion, usuario_id, antes is null, despues ->> 'nombre'
     from public.audit_log
     where tabla = 'public.perfil_usuario' and registro_id = '00000000-0000-4000-a000-000000000002' $$,
  $$ values ('INSERT'::text, null::uuid, true, 'Rita Recepción Prueba'::text) $$,
  'un INSERT queda auditado (sin antes; usuario NULL si lo hace el sistema)'
);
select throws_ok(
  $$ select app.habilitar_auditoria('public.perfil_usuario', 'no_existe') $$,
  '42703', null, 'habilitar_auditoria rechaza una columna clave inexistente'
);

-- ---------------------------------------------------------------------------
-- Como admin: un UPDATE deja antes, después, usuario y fecha
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-a000-000000000001","role":"authenticated"}';

update public.perfil_usuario set nombre = 'Rita Recepción Editada'
where id = '00000000-0000-4000-a000-000000000002';

select results_eq(
  $$ select accion, antes ->> 'nombre', despues ->> 'nombre', usuario_id, fecha is not null
     from public.audit_log
     where tabla = 'public.perfil_usuario' and registro_id = '00000000-0000-4000-a000-000000000002'
       and accion = 'UPDATE' $$,
  $$ values ('UPDATE'::text, 'Rita Recepción Prueba'::text, 'Rita Recepción Editada'::text,
             '00000000-0000-4000-a000-000000000001'::uuid, true) $$,
  'un UPDATE queda en audit_log con antes, después, usuario y fecha'
);
select ok(
  (select despues ->> 'updated_at' is not null from public.audit_log
   where accion = 'UPDATE' and registro_id = '00000000-0000-4000-a000-000000000002'),
  'el después incluye los valores puestos por triggers BEFORE (updated_at)'
);

update public.perfil_usuario set nombre = nombre
where id = '00000000-0000-4000-a000-000000000002';
select is(
  (select count(*)::int from public.audit_log
   where accion = 'UPDATE' and registro_id = '00000000-0000-4000-a000-000000000002'),
  1,
  'un UPDATE sin cambios no deja rastro'
);

update public.area set nombre = 'Laboratorio Clínico' where codigo = 'LAB';
select results_eq(
  $$ select registro_id, antes ->> 'nombre', despues ->> 'nombre'
     from public.audit_log where tabla = 'public.area'
       and antes ->> 'nombre' is distinct from despues ->> 'nombre' $$,
  $$ values ('LAB'::text, 'Laboratorio'::text, 'Laboratorio Clínico'::text) $$,
  'los catálogos se auditan por su código'
);

select throws_ok(
  $$ delete from public.area where codigo = 'LAB' $$,
  '42501', null, 'admin no puede borrar (DELETE revocado)'
);
select throws_ok(
  $$ insert into public.audit_log (tabla, registro_id, accion, despues) values ('x', '1', 'INSERT', '{}') $$,
  '42501', null, 'nadie escribe directo en audit_log'
);
select throws_ok(
  $$ insert into public.acceso_expediente (paciente_id, recurso, usuario_id)
     values (1, 'x', '00000000-0000-4000-a000-000000000001') $$,
  '42501', null, 'nadie escribe directo en acceso_expediente'
);

-- ---------------------------------------------------------------------------
-- Como recepción: no ve auditoría; registra accesos
-- ---------------------------------------------------------------------------
set local request.jwt.claims = '{"sub":"00000000-0000-4000-a000-000000000002","role":"authenticated"}';

select is_empty('select * from public.audit_log', 'un usuario no admin no ve nada de audit_log');
select ok(
  app.registrar_acceso(101, 'resultado:55') > 0,
  'registrar_acceso devuelve el id del registro'
);
select is_empty('select * from public.acceso_expediente', 'un usuario no admin no ve los accesos (ni los suyos)');
select throws_ok(
  $$ select app.registrar_acceso(101, '   ') $$,
  '22023', 'Debe indicar el paciente y el recurso consultado.', 'registrar_acceso exige un recurso'
);
select throws_ok(
  $$ select app.registrar_acceso(null, 'resultado:55') $$,
  '22023', null, 'registrar_acceso exige el paciente'
);
select throws_ok(
  $$ delete from public.perfil_usuario where id = '00000000-0000-4000-a000-000000000002' $$,
  '42501', null, 'recepción no puede borrar'
);
select throws_ok(
  $$ select app.habilitar_auditoria('public.area', 'codigo') $$,
  '42501', null, 'los helpers de migración no se ejecutan desde la API'
);

-- Técnico
set local request.jwt.claims = '{"sub":"00000000-0000-4000-a000-000000000003","role":"authenticated"}';
select is_empty('select * from public.audit_log', 'un técnico no ve nada de audit_log');
select lives_ok($$ select app.registrar_acceso(102, 'informe_pdf:7') $$, 'el técnico registra su acceso');

-- Usuario sin perfil
set local request.jwt.claims = '{"sub":"00000000-0000-4000-a000-000000000005","role":"authenticated"}';
select throws_ok(
  $$ select app.registrar_acceso(101, 'resultado:55') $$,
  '42501', 'No tiene permisos para realizar esta operación.', 'un usuario sin perfil no puede registrar accesos'
);

-- Admin ve los accesos
set local request.jwt.claims = '{"sub":"00000000-0000-4000-a000-000000000001","role":"authenticated"}';
select results_eq(
  $$ select paciente_id, recurso, usuario_id from public.acceso_expediente order by id $$,
  $$ values (101::bigint, 'resultado:55'::text, '00000000-0000-4000-a000-000000000002'::uuid),
            (102::bigint, 'informe_pdf:7'::text, '00000000-0000-4000-a000-000000000003'::uuid) $$,
  'admin ve quién accedió a qué expediente'
);
select ok((select count(*) > 0 from public.audit_log), 'admin ve audit_log');

-- ---------------------------------------------------------------------------
-- Anónimo
-- ---------------------------------------------------------------------------
reset request.jwt.claims;
reset role;
set local role anon;
select throws_ok('select * from public.audit_log', '42501', null, 'anon no puede leer audit_log');
select throws_ok(
  $$ select app.registrar_acceso(101, 'resultado:55') $$,
  '42501', null, 'anon no puede registrar accesos'
);

-- ---------------------------------------------------------------------------
-- El bloqueo vale para cualquier rol, incluidos service_role y postgres
-- ---------------------------------------------------------------------------
reset role;
set local role service_role;
select throws_ok(
  $$ delete from public.area where codigo = 'LAB' $$,
  '42501', null, 'service_role no puede borrar en tablas de negocio'
);
reset role;

select throws_ok(
  $$ delete from public.perfil_usuario where id = '00000000-0000-4000-a000-000000000002' $$,
  '42501', 'No se permite eliminar registros. Anule el registro indicando el motivo.',
  'ni el dueño de la base puede borrar en tablas de negocio'
);
select throws_ok(
  $$ delete from public.area where false $$,
  '42501', null, 'el DELETE se rechaza aunque no afecte filas'
);
select throws_ok(
  $$ truncate public.area cascade $$,
  '42501', null, 'TRUNCATE también está bloqueado'
);
select throws_ok(
  $$ update public.audit_log set despues = '{}' $$,
  '42501', 'Este registro es histórico y no se puede modificar.', 'audit_log no se puede editar'
);
select throws_ok(
  $$ delete from public.audit_log $$,
  '42501', null, 'audit_log no se puede borrar'
);
select throws_ok(
  $$ update public.acceso_expediente set recurso = 'otro' $$,
  '42501', null, 'acceso_expediente no se puede editar'
);
select throws_ok(
  $$ truncate public.acceso_expediente $$,
  '42501', null, 'acceso_expediente no se puede vaciar'
);

select * from finish();
rollback;
