-- pgTAP — M1-01: paciente, validación de cédula, edad calculada y búsqueda.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(56);

-- ---------------------------------------------------------------------------
-- Estructura
-- ---------------------------------------------------------------------------
select has_table('public', 'paciente', 'existe paciente');
select hasnt_column('public', 'paciente', 'edad', 'no hay columna edad: se calcula');
select col_not_null('public', 'paciente', 'telefono', 'el teléfono es NOT NULL');
select col_is_null('public', 'paciente', 'correo', 'el correo es opcional');
select has_function('app', 'cedula_valida', array['text'], 'existe app.cedula_valida(text)');
select has_function('app', 'edad', array['date', 'date'], 'existe app.edad(fecha_nacimiento, al)');
select has_index('public', 'paciente', 'paciente_identificacion_idx', 'índice por identificación');
select has_index('public', 'paciente', 'paciente_busqueda_trgm_idx', 'índice de trigramas por apellidos/nombres');
select fk_ok('public', 'acceso_expediente', 'paciente_id', 'public', 'paciente', 'id',
  'acceso_expediente.paciente_id es FK a paciente');
select ok(
  (select relrowsecurity from pg_class where oid = 'public.paciente'::regclass),
  'paciente tiene RLS'
);

-- ---------------------------------------------------------------------------
-- app.cedula_valida
-- ---------------------------------------------------------------------------
select ok(app.cedula_valida('1710034065'), 'cédula 1710034065 es válida');
select ok(app.cedula_valida('0953884756'), 'cédula de Guayas (09) válida');
select ok(app.cedula_valida('3050000003'), 'provincia 30 (ecuatorianos en el exterior) válida');
select ok(not app.cedula_valida('1710034064'), 'dígito verificador incorrecto → inválida');
select ok(not app.cedula_valida('2510034069'), 'provincia 25 → inválida');
select ok(not app.cedula_valida('0010034065'), 'provincia 00 → inválida');
select ok(not app.cedula_valida('1760034069'), 'tercer dígito 6 → inválida');
select ok(not app.cedula_valida('171003406'), '9 dígitos → inválida');
select ok(not app.cedula_valida('17100340651'), '11 dígitos → inválida');
select ok(not app.cedula_valida('17100340A5'), 'con letras → inválida');
select ok(not coalesce(app.cedula_valida(null), false), 'NULL no es válida');

-- ---------------------------------------------------------------------------
-- app.edad (sin depender de la fecha de hoy)
-- ---------------------------------------------------------------------------
select results_eq(
  $$ select anios, meses from app.edad(date '1990-03-15', date '2026-11-28') $$,
  $$ values (36, 8) $$,
  'edad: 36 años 8 meses'
);
select results_eq(
  $$ select anios, meses from app.edad(date '2026-03-29', date '2026-11-28') $$,
  $$ values (0, 7) $$,
  'edad de un bebé: 0 años 7 meses (el mes en curso no se cuenta)'
);
select results_eq(
  $$ select anios, meses from app.edad(date '2000-02-29', date '2026-02-28') $$,
  $$ values (25, 11) $$,
  'nacido un 29 de febrero aún no cumple el 28 de febrero'
);

-- ---------------------------------------------------------------------------
-- Usuarios de prueba (ficticios)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-b000-000000000001', 'admin.pac@ejemplo.test'),
  ('00000000-0000-4000-b000-000000000002', 'recepcion.pac@ejemplo.test'),
  ('00000000-0000-4000-b000-000000000003', 'tecnico.pac@ejemplo.test'),
  ('00000000-0000-4000-b000-000000000004', 'inactivo.pac@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area, activo) values
  ('00000000-0000-4000-b000-000000000001', 'Admin Pacientes Prueba', 'admin', null, true),
  ('00000000-0000-4000-b000-000000000002', 'Recepción Pacientes Prueba', 'recepcion', null, true),
  ('00000000-0000-4000-b000-000000000003', 'Técnico Pacientes Prueba', 'tecnico', 'ECO', true),
  ('00000000-0000-4000-b000-000000000004', 'Inactivo Pacientes Prueba', 'recepcion', null, false);

-- ---------------------------------------------------------------------------
-- Criterios de aceptación (como Recepción)
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-b000-000000000002","role":"authenticated"}';

select lives_ok(
  $$ insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono)
     values ('CEDULA', '1710034065', 'Prueba', 'Núñez Ficticio', 'F', date '1990-03-15', '099 123 4567') $$,
  'CA1: la cédula 1710034065 se acepta como CEDULA'
);
select throws_ok(
  $$ insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono)
     values ('CEDULA', '1710034064', 'Prueba', 'Verificador Malo', 'M', date '1990-01-01', '0991234567') $$,
  '22023',
  'La cédula no es válida. Revise que tenga 10 dígitos y que el último (verificador) sea correcto.',
  'CA2: cédula con dígito verificador incorrecto se rechaza con mensaje en español'
);
select lives_ok(
  $$ insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono)
     values ('PASAPORTE', 'ab 123456', 'John', 'Pasaporte Demo', 'M', date '1985-06-01', '+14155550100') $$,
  'CA3: pasaporte alfanumérico se acepta sin módulo 10'
);
select throws_ok(
  $$ insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento)
     values ('PASAPORTE', 'SINTEL01', 'Sin', 'Teléfono Prueba', 'F', date '1985-06-01') $$,
  '22023', 'El teléfono del paciente es obligatorio.',
  'CA4: paciente sin teléfono se rechaza'
);

-- Detalles de validación y normalización
select is(
  (select identificacion || '|' || telefono || '|' || busqueda from public.paciente where identificacion = 'AB123456'),
  'AB123456|+14155550100|pasaporte demo john',
  'identificación en mayúsculas sin espacios; búsqueda normalizada'
);
select is(
  (select telefono || '|' || busqueda from public.paciente where identificacion = '1710034065'),
  '0991234567|nunez ficticio prueba',
  'teléfono sin espacios; búsqueda sin tildes ni ñ'
);
select is(
  (select created_by from public.paciente where identificacion = '1710034065'),
  '00000000-0000-4000-b000-000000000002'::uuid,
  'created_by es el usuario que registró'
);
select throws_ok(
  $$ insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono)
     values ('CEDULA', '1710034065', 'Otra', 'Persona Prueba', 'M', date '1970-01-01', '0991111111') $$,
  'P0001', 'Ya existe un paciente registrado con esa identificación.',
  'identificación duplicada: mensaje claro sin datos del otro paciente'
);
select lives_ok(
  $$ insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono, representante)
     values ('OTRO', '1710034065-1', 'Bebé', 'Núñez Ficticio', 'M', date '2026-01-10', '0991234567', 'Prueba Núñez Ficticio (madre)') $$,
  'menor sin cédula: identificación del representante + sufijo, tipo OTRO'
);
select throws_ok(
  $$ insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono)
     values ('RUC', '1790012345001', 'Tipo', 'Desconocido Prueba', 'F', date '1990-01-01', '0991234567') $$,
  '22023', 'El tipo de identificación debe ser cédula, pasaporte u otro.',
  'tipo de identificación desconocido: mensaje en español'
);
select throws_ok(
  $$ insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono)
     values ('PASAPORTE', 'AB#12', 'Mal', 'Pasaporte Prueba', 'F', date '1990-01-01', '0991234567') $$,
  '22023', null, 'pasaporte con símbolos se rechaza'
);
select throws_ok(
  $$ insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono)
     values ('PASAPORTE', 'TELMAL01', 'Mal', 'Teléfono Prueba', 'F', date '1990-01-01', '052630000') $$,
  '22023',
  'El teléfono debe ser un celular de 10 dígitos que empiece con 09, o un número internacional que empiece con +.',
  'teléfono que no es celular se rechaza'
);
select throws_ok(
  $$ insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono)
     values ('PASAPORTE', 'FUTURO01', 'Del', 'Futuro Prueba', 'F', app.hoy() + 1, '0991234567') $$,
  '22023', 'La fecha de nacimiento no es válida.', 'fecha de nacimiento futura se rechaza'
);
select throws_ok(
  $$ insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono, correo)
     values ('PASAPORTE', 'CORREO01', 'Mal', 'Correo Prueba', 'F', date '1990-01-01', '0991234567', 'sin-arroba') $$,
  '22023', 'El correo electrónico no es válido.', 'correo inválido se rechaza'
);
select throws_ok(
  $$ update public.paciente set telefono = null where identificacion = '1710034065' $$,
  '22023', 'El teléfono del paciente es obligatorio.', 'no se puede quitar el teléfono al editar'
);
select throws_ok(
  $$ update public.paciente set created_by = null where identificacion = '1710034065' $$,
  '42501', null, 'created_by no es editable desde la API'
);
select lives_ok(
  $$ update public.paciente set correo = 'Prueba.Nunez@Ejemplo.TEST' where identificacion = '1710034065' $$,
  'Recepción edita datos de contacto'
);
select is(
  (select correo || '|' || created_by::text from public.paciente where identificacion = '1710034065'),
  'prueba.nunez@ejemplo.test|00000000-0000-4000-b000-000000000002',
  'correo en minúsculas; created_by intacto'
);

-- Edad calculada como campo de PostgREST
select is(
  (select public.edad(p) from public.paciente p where identificacion = '1710034065'),
  (select e.anios || ' años' || case when e.meses = 0 then '' when e.meses = 1 then ' 1 mes' else ' ' || e.meses || ' meses' end
   from app.edad(date '1990-03-15') e),
  'public.edad(paciente) devuelve "N años M meses"'
);

-- Búsqueda de ventanilla
select is(
  (select array_agg(identificacion order by identificacion) from public.buscar_pacientes('1710034065')),
  array['1710034065', '1710034065-1'],
  'buscar por cédula: exacta primero y también el menor con sufijo'
);
select is(
  (select identificacion from public.buscar_pacientes('1710034065') limit 1),
  '1710034065',
  'la coincidencia exacta de identificación va primero'
);
select is(
  (select count(*)::int from public.buscar_pacientes('NUÑEZ ficti')),
  2,
  'buscar por apellidos sin importar tildes ni mayúsculas'
);
select is(
  (select count(*)::int from public.buscar_pacientes('prueba núñez')),
  1,
  'varias palabras: todas deben aparecer (nombres y apellidos)'
);
select is_empty($$ select * from public.buscar_pacientes('a') $$, 'menos de 2 caracteres no busca');

-- Auditoría
reset role;
select is(
  (select count(*)::int from public.audit_log
   where tabla = 'public.paciente'
     and registro_id = (select id::text from public.paciente where identificacion = '1710034065')),
  2,
  'alta y edición del paciente quedan en audit_log'
);

-- ---------------------------------------------------------------------------
-- RLS por rol
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-b000-000000000003","role":"authenticated"}';
select ok(
  (select count(*) > 0 from public.paciente_basico),
  'el técnico ve a los pacientes (vista paciente_basico, TITA-191)'
);
select throws_ok(
  $$ insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono)
     values ('PASAPORTE', 'TECNICO01', 'No', 'Debe Prueba', 'F', date '1990-01-01', '0991234567') $$,
  '42501', 'No tiene permisos para realizar esta operación.', 'el técnico no crea pacientes'
);
select throws_ok(
  $$ update public.paciente set nombres = 'Cambio' where identificacion = '1710034065' $$,
  '42501', 'No tiene permisos para realizar esta operación.', 'el técnico no edita pacientes'
);

set local request.jwt.claims = '{"sub":"00000000-0000-4000-b000-000000000004","role":"authenticated"}';
select is_empty('select * from public.paciente', 'un usuario inactivo no ve pacientes');

set local request.jwt.claims = '{"sub":"00000000-0000-4000-b000-000000000001","role":"authenticated"}';
select lives_ok(
  $$ update public.paciente set direccion = 'Calle Ficticia 123, Rocafuerte' where identificacion = '1710034065' $$,
  'el admin edita pacientes'
);
select throws_ok(
  $$ delete from public.paciente where identificacion = '1710034065' $$,
  '42501', null, 'nadie borra pacientes'
);

reset request.jwt.claims;
reset role;
set local role anon;
select throws_ok('select * from public.paciente', '42501', null, 'anon no puede leer pacientes');

select * from finish();
rollback;
