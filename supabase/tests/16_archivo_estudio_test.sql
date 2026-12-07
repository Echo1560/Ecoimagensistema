-- pgTAP — M3-02: archivos de estudios (bucket privado `estudios`, política de
-- subida, tabla archivo_estudio, registrar_archivo_estudio y
-- acceder_archivo_estudio con registro en acceso_expediente). El tipo MIME y el
-- tamaño los aplica el servicio Storage con la configuración del bucket; aquí se
-- verifica esa configuración y todo lo que se decide en la BD.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(56);

-- ---------------------------------------------------------------------------
-- Datos de prueba (ficticios)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-d000-0000000000b1', 'admin.arch@ejemplo.test'),
  ('00000000-0000-4000-d000-0000000000b2', 'recepcion.arch@ejemplo.test'),
  ('00000000-0000-4000-d000-0000000000b3', 'eco.arch@ejemplo.test'),
  ('00000000-0000-4000-d000-0000000000b4', 'lab.arch@ejemplo.test'),
  ('00000000-0000-4000-d000-0000000000b5', 'sinrol.arch@ejemplo.test'),
  ('00000000-0000-4000-d000-0000000000b6', 'inactivo.arch@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area, activo) values
  ('00000000-0000-4000-d000-0000000000b1', 'Admin Archivo Prueba', 'admin', null, true),
  ('00000000-0000-4000-d000-0000000000b2', 'Recepción Archivo Prueba', 'recepcion', null, true),
  ('00000000-0000-4000-d000-0000000000b3', 'Ecografista Archivo Prueba', 'tecnico', 'ECO', true),
  ('00000000-0000-4000-d000-0000000000b4', 'Laboratorista Archivo Prueba', 'tecnico', 'LAB', true),
  ('00000000-0000-4000-d000-0000000000b6', 'Inactivo Archivo Prueba', 'tecnico', 'ECO', false);
insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono, direccion)
values ('PASAPORTE', 'ARCHTEST01', 'Lía', 'Archivo Ficticia', 'F', date '1990-03-03', '0990000011', 'Calle Ficticia 11');

-- Orden con un estudio de ECO y otro de LAB (la crea Recepción).
create temp table t_arch (clave text primary key, id bigint);
grant select, insert on t_arch to authenticated;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-d000-0000000000b2","role":"authenticated"}';
insert into t_arch select 'orden', (public.crear_orden(
  (select id from public.paciente where identificacion = 'ARCHTEST01'),
  array[(select min(id) from public.servicio where area = 'ECO' and activo),
        (select min(id) from public.servicio where area = 'LAB' and activo)]
) ->> 'orden_id')::bigint;
reset role;
reset request.jwt.claims;

insert into t_arch
select 'eco', min(e.id) from public.estudio e where e.orden_id = (select id from t_arch where clave = 'orden') and e.area = 'ECO';
insert into t_arch
select 'lab', min(e.id) from public.estudio e where e.orden_id = (select id from t_arch where clave = 'orden') and e.area = 'LAB';

create function pg_temp.est(p text) returns bigint language sql as $$ select id from t_arch where clave = p $$;
grant execute on function pg_temp.est(text) to authenticated, anon;
create function pg_temp.ruta(p_clave text, p_uuid text, p_ext text) returns text language sql as $$
  select pg_temp.est(p_clave) || '/' || p_uuid || '.' || p_ext
$$;
grant execute on function pg_temp.ruta(text, text, text) to authenticated, anon;

-- Archivos ya subidos por la API de Storage (fila final con metadatos).
insert into storage.objects (bucket_id, name, owner_id, metadata) values
  ('estudios', pg_temp.ruta('eco', '11111111-1111-4111-8111-111111111111', 'pdf'),
   '00000000-0000-4000-d000-0000000000b3', '{"mimetype":"application/pdf","size":12345}'),
  ('estudios', pg_temp.ruta('eco', '22222222-2222-4222-8222-222222222222', 'jpg'),
   '00000000-0000-4000-d000-0000000000b3', '{"mimetype":"image/jpeg","size":2048}'),
  ('estudios', pg_temp.ruta('eco', '33333333-3333-4333-8333-333333333333', 'png'),
   '00000000-0000-4000-d000-0000000000b1', '{"mimetype":"image/png","size":4096}');

-- ---------------------------------------------------------------------------
-- Bucket y formato de ruta
-- ---------------------------------------------------------------------------
select is((select public from storage.buckets where id = 'estudios'), false, 'el bucket estudios es privado');
select is((select file_size_limit from storage.buckets where id = 'estudios'), 20971520::bigint,
  'el bucket rechaza archivos de más de 20 MB');
select is(
  (select array(select unnest(allowed_mime_types) order by 1) from storage.buckets where id = 'estudios'),
  array['application/pdf', 'image/jpeg', 'image/png'],
  'el bucket solo admite PDF, JPG y PNG'
);
select ok(app.archivo_estudio_ruta_valida('15/11111111-1111-4111-8111-111111111111.pdf'), 'ruta <estudio>/<uuid>.pdf válida');
select ok(not app.archivo_estudio_ruta_valida('15/11111111-1111-4111-8111-111111111111.webp'), 'webp no se admite');
select ok(not app.archivo_estudio_ruta_valida('15/11111111-1111-4111-8111-111111111111.exe'), 'exe no se admite');
select ok(not app.archivo_estudio_ruta_valida('0/11111111-1111-4111-8111-111111111111.pdf'), 'estudio 0 inválido');
select ok(not app.archivo_estudio_ruta_valida('15/../11111111-1111-4111-8111-111111111111.pdf'), 'ruta con ../ inválida');
select ok(not app.archivo_estudio_ruta_valida('15/informe.pdf'), 'nombre libre inválido');
select ok(app.archivo_estudio_id_de_ruta('abc/x.pdf') is null, 'id de una ruta inválida es NULL');

-- ---------------------------------------------------------------------------
-- Políticas de Storage
-- ---------------------------------------------------------------------------
select is_empty(
  $$ select 1 from pg_policies
     where schemaname = 'storage' and tablename = 'objects'
       and cmd in ('SELECT', 'UPDATE', 'DELETE', 'ALL') and policyname like 'estudios%' $$,
  'el bucket estudios solo tiene política de INSERT (sin SELECT, UPDATE ni DELETE)'
);

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-d000-0000000000b3","role":"authenticated"}';
select lives_ok(
  $$ insert into storage.objects (bucket_id, name, owner_id)
     values ('estudios', pg_temp.ruta('eco', '44444444-4444-4444-8444-444444444444', 'pdf'), '00000000-0000-4000-d000-0000000000b3') $$,
  'el ecografista sube un archivo a un estudio de ECO'
);
select throws_ok(
  $$ insert into storage.objects (bucket_id, name, owner_id)
     values ('estudios', pg_temp.ruta('lab', '55555555-5555-4555-8555-555555555555', 'pdf'), '00000000-0000-4000-d000-0000000000b3') $$,
  '42501', null, 'el ecografista no sube a un estudio de LAB'
);
select throws_ok(
  $$ insert into storage.objects (bucket_id, name, owner_id)
     values ('estudios', pg_temp.ruta('eco', '55555555-5555-4555-8555-555555555555', 'exe'), '00000000-0000-4000-d000-0000000000b3') $$,
  '22023', null, 'no se sube una extensión no permitida (el trigger la rechaza antes que la RLS)'
);
select throws_ok(
  $$ insert into storage.objects (bucket_id, name, owner_id, metadata)
     values ('estudios', pg_temp.ruta('eco', '55555555-5555-4555-8555-555555555555', 'pdf'), '00000000-0000-4000-d000-0000000000b3',
             '{"mimetype":"image/png"}') $$,
  '22023', null, 'no se sube un archivo cuyo tipo no coincide con la extensión'
);
select throws_ok(
  $$ insert into storage.objects (bucket_id, name, owner_id)
     values ('estudios', '999999999/55555555-5555-4555-8555-555555555555.pdf', '00000000-0000-4000-d000-0000000000b3') $$,
  '42501', null, 'no se sube a un estudio que no existe'
);
select is((select count(*)::int from storage.objects where bucket_id = 'estudios'), 0,
  'el técnico no ve los objetos del bucket (sin política SELECT): no puede firmar URLs directamente');
select is_empty(
  $$ update storage.objects set name = name where bucket_id = 'estudios' returning 1 $$,
  'nadie modifica objetos del bucket (sin política UPDATE)'
);

set local request.jwt.claims = '{"sub":"00000000-0000-4000-d000-0000000000b2","role":"authenticated"}';
select throws_ok(
  $$ insert into storage.objects (bucket_id, name, owner_id)
     values ('estudios', pg_temp.ruta('eco', '66666666-6666-4666-8666-666666666666', 'pdf'), '00000000-0000-4000-d000-0000000000b2') $$,
  '42501', null, 'Recepción no sube archivos de estudios'
);
set local request.jwt.claims = '{"sub":"00000000-0000-4000-d000-0000000000b1","role":"authenticated"}';
select is((select count(*)::int from storage.objects where bucket_id = 'estudios'), 0,
  'ni el admin ve los objetos del bucket directamente');
select lives_ok(
  $$ insert into storage.objects (bucket_id, name, owner_id)
     values ('estudios', pg_temp.ruta('lab', '77777777-7777-4777-8777-777777777777', 'png'), '00000000-0000-4000-d000-0000000000b1') $$,
  'el admin sube a cualquier estudio'
);
reset request.jwt.claims;
set local role anon;
select throws_ok(
  $$ insert into storage.objects (bucket_id, name)
     values ('estudios', '1/88888888-8888-4888-8888-888888888888.pdf') $$,
  '42501', null, 'anon no sube archivos'
);
reset role;

-- Trigger: la fila final (como service_role) también se valida.
select throws_ok(
  $$ insert into storage.objects (bucket_id, name, metadata)
     values ('estudios', pg_temp.ruta('eco', '99999999-9999-4999-8999-999999999999', 'png'), '{"mimetype":"application/pdf"}') $$,
  '22023', null, 'trigger: rechaza tipo MIME distinto de la extensión aun sin RLS'
);
select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values ('estudios', 'informes/libre.pdf') $$,
  '22023', null, 'trigger: rechaza una ruta libre aun sin RLS'
);

-- ---------------------------------------------------------------------------
-- registrar_archivo_estudio
-- ---------------------------------------------------------------------------
create temp table t_reg (clave text primary key, id bigint);
grant select, insert on t_reg to authenticated;

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-d000-0000000000b3","role":"authenticated"}';
select lives_ok(
  $$ insert into t_reg select 'pdf', (public.registrar_archivo_estudio(pg_temp.est('eco'),
       pg_temp.ruta('eco', '11111111-1111-4111-8111-111111111111', 'pdf'), 'Informe eco abdominal.pdf') ->> 'id')::bigint $$,
  'el ecografista registra el PDF que subió'
);
select is(
  (select row(tipo_mime, tamano_bytes, nombre_original, created_by)::text from public.archivo_estudio where id = (select id from t_reg where clave = 'pdf')),
  row('application/pdf', 12345::bigint, 'Informe eco abdominal.pdf', '00000000-0000-4000-d000-0000000000b3'::uuid)::text,
  'el tipo y el tamaño salen de Storage, no del cliente'
);
select lives_ok(
  $$ insert into t_reg select 'jpg', (public.registrar_archivo_estudio(pg_temp.est('eco'),
       pg_temp.ruta('eco', '22222222-2222-4222-8222-222222222222', 'jpg'), 'imagen 1.jpg') ->> 'id')::bigint $$,
  'registra también una imagen JPG en el mismo estudio'
);
select throws_ok(
  $$ select public.registrar_archivo_estudio(pg_temp.est('eco'),
       pg_temp.ruta('eco', '11111111-1111-4111-8111-111111111111', 'pdf'), 'otra vez.pdf') $$,
  '23505', 'El archivo ya está registrado en el estudio.', 'no se registra dos veces el mismo archivo'
);
select throws_ok(
  $$ select public.registrar_archivo_estudio(pg_temp.est('eco'),
       pg_temp.ruta('eco', '33333333-3333-4333-8333-333333333333', 'png'), 'del admin.png') $$,
  '22023', 'El archivo no existe. Vuelva a subirlo.', 'no se registra un archivo que subió otro usuario'
);
select throws_ok(
  $$ select public.registrar_archivo_estudio(pg_temp.est('eco'),
       pg_temp.ruta('lab', '11111111-1111-4111-8111-111111111111', 'pdf'), 'x.pdf') $$,
  '22023', 'La ruta del archivo no es válida. Súbalo desde el sistema.', 'la ruta debe ser del mismo estudio'
);
select throws_ok(
  $$ select public.registrar_archivo_estudio(pg_temp.est('lab'),
       pg_temp.ruta('lab', '11111111-1111-4111-8111-111111111111', 'pdf'), 'x.pdf') $$,
  'P0002', null, 'el ecografista no registra archivos en un estudio de LAB'
);

set local request.jwt.claims = '{"sub":"00000000-0000-4000-d000-0000000000b2","role":"authenticated"}';
select throws_ok(
  $$ select public.registrar_archivo_estudio(pg_temp.est('eco'),
       pg_temp.ruta('eco', '33333333-3333-4333-8333-333333333333', 'png'), 'x.png') $$,
  '42501', null, 'Recepción no registra archivos'
);
set local request.jwt.claims = '{"sub":"00000000-0000-4000-d000-0000000000b1","role":"authenticated"}';
select lives_ok(
  $$ insert into t_reg select 'png', (public.registrar_archivo_estudio(pg_temp.est('eco'),
       pg_temp.ruta('eco', '33333333-3333-4333-8333-333333333333', 'png'), 'placa.png') ->> 'id')::bigint $$,
  'el admin registra el PNG que subió'
);
reset role;
reset request.jwt.claims;

-- Un archivo registrado no se reemplaza, ni siquiera sin RLS (upsert de la
-- service role). Las columnas que no cambian el contenido sí se actualizan.
select throws_ok(
  $$ update storage.objects set metadata = '{"mimetype":"application/pdf","size":99}'
     where bucket_id = 'estudios' and name = pg_temp.ruta('eco', '11111111-1111-4111-8111-111111111111', 'pdf') $$,
  'P0001', 'El archivo pertenece a un estudio y no se puede reemplazar.', 'no se cambia metadata de un archivo registrado'
);
select throws_ok(
  $$ update storage.objects set version = 'otra'
     where bucket_id = 'estudios' and name = pg_temp.ruta('eco', '11111111-1111-4111-8111-111111111111', 'pdf') $$,
  'P0001', null, 'no se cambia version de un archivo registrado'
);
select throws_ok(
  $$ update storage.objects set name = pg_temp.ruta('eco', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'pdf')
     where bucket_id = 'estudios' and name = pg_temp.ruta('eco', '11111111-1111-4111-8111-111111111111', 'pdf') $$,
  'P0001', null, 'no se renombra un archivo registrado'
);
select throws_ok(
  $$ update storage.objects set bucket_id = 'adjuntos-orden'
     where bucket_id = 'estudios' and name = pg_temp.ruta('eco', '11111111-1111-4111-8111-111111111111', 'pdf') $$,
  'P0001', null, 'no se mueve un archivo registrado a otro bucket'
);
select lives_ok(
  $$ update storage.objects set last_accessed_at = now()
     where bucket_id = 'estudios' and name = pg_temp.ruta('eco', '11111111-1111-4111-8111-111111111111', 'pdf') $$,
  'last_accessed_at de un archivo registrado sí cambia'
);
select lives_ok(
  $$ update storage.objects set metadata = '{"mimetype":"application/pdf","size":10}', version = 'v1'
     where bucket_id = 'estudios' and name = pg_temp.ruta('eco', '44444444-4444-4444-8444-444444444444', 'pdf') $$,
  'un objeto sin registrar sí se actualiza'
);

-- Sin borrado ni edición
select throws_ok($$ delete from public.archivo_estudio $$, '42501', null, 'archivo_estudio no admite DELETE');
select throws_ok($$ update public.archivo_estudio set nombre_original = 'x' $$, '42501', null, 'archivo_estudio no admite UPDATE');
select is(
  (select count(*)::int from public.audit_log where tabla = 'public.archivo_estudio' and accion = 'INSERT'), 3,
  'cada registro queda en audit_log'
);

-- ---------------------------------------------------------------------------
-- Listar por estudio (RLS de archivo_estudio)
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-d000-0000000000b3","role":"authenticated"}';
select is((select count(*)::int from public.archivo_estudio where estudio_id = pg_temp.est('eco')), 3,
  'el ecografista lista los archivos de su estudio');
set local request.jwt.claims = '{"sub":"00000000-0000-4000-d000-0000000000b4","role":"authenticated"}';
select is((select count(*)::int from public.archivo_estudio), 0, 'el laboratorista no ve archivos de ECO');
set local request.jwt.claims = '{"sub":"00000000-0000-4000-d000-0000000000b2","role":"authenticated"}';
select is((select count(*)::int from public.archivo_estudio), 0,
  'Recepción no ve archivos de un estudio que no está COMPLETADO');
set local request.jwt.claims = '{"sub":"00000000-0000-4000-d000-0000000000b5","role":"authenticated"}';
select is((select count(*)::int from public.archivo_estudio), 0, 'un usuario sin rol no ve archivos');
reset role;
reset request.jwt.claims;

-- ---------------------------------------------------------------------------
-- acceder_archivo_estudio (lo llama la Edge Function antes de firmar la URL)
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-d000-0000000000b5","role":"authenticated"}';
select throws_ok(
  $$ select public.acceder_archivo_estudio((select id from t_reg where clave = 'pdf')) $$,
  '42501', 'No tiene permisos para realizar esta operación.', 'un usuario sin rol no obtiene la URL'
);
set local request.jwt.claims = '{"sub":"00000000-0000-4000-d000-0000000000b6","role":"authenticated"}';
select throws_ok(
  $$ select public.acceder_archivo_estudio((select id from t_reg where clave = 'pdf')) $$,
  '42501', null, 'un usuario inactivo no obtiene la URL'
);
set local request.jwt.claims = '{"sub":"00000000-0000-4000-d000-0000000000b4","role":"authenticated"}';
select throws_ok(
  $$ select public.acceder_archivo_estudio((select id from t_reg where clave = 'pdf')) $$,
  'P0002', 'No se encontró el archivo.', 'un técnico de otra área no obtiene la URL'
);
set local request.jwt.claims = '{"sub":"00000000-0000-4000-d000-0000000000b2","role":"authenticated"}';
select throws_ok(
  $$ select public.acceder_archivo_estudio((select id from t_reg where clave = 'pdf')) $$,
  'P0002', 'No se encontró el archivo.', 'Recepción no obtiene la URL de un estudio no COMPLETADO'
);

set local request.jwt.claims = '{"sub":"00000000-0000-4000-d000-0000000000b3","role":"authenticated"}';
select is(
  public.acceder_archivo_estudio((select id from t_reg where clave = 'pdf')) ->> 'ruta',
  pg_temp.ruta('eco', '11111111-1111-4111-8111-111111111111', 'pdf'),
  'el técnico del área obtiene la ruta para firmar'
);
reset role;
reset request.jwt.claims;
select is(
  (select row(paciente_id, recurso, usuario_id)::text from public.acceso_expediente
   where recurso = 'archivo_estudio:' || (select id from t_reg where clave = 'pdf')),
  row((select id from public.paciente where identificacion = 'ARCHTEST01'),
      'archivo_estudio:' || (select id from t_reg where clave = 'pdf'),
      '00000000-0000-4000-d000-0000000000b3'::uuid)::text,
  'la descarga del técnico queda registrada en acceso_expediente'
);
select is(
  (select count(*)::int from public.acceso_expediente where recurso like 'archivo_estudio:%'), 1,
  'los intentos rechazados no dejan registro de acceso'
);

-- Recepción, con el estudio COMPLETADO, sí accede (reimpresión, M3-07).
-- Desde M3-01 la BD exige pasar por cada estado y dejar la firma.
update public.estudio set estado = 'EN_PROCESO' where id = pg_temp.est('eco');
update public.estudio set estado = 'POR_VALIDAR' where id = pg_temp.est('eco');
update public.estudio
set estado = 'COMPLETADO', validado_at = now(), validado_por = '00000000-0000-4000-d000-0000000000b3',
    validado_nombre = 'Ecografista Archivo Prueba', validado_registro = 'PRUEBA-ECO-ARCH'
where id = pg_temp.est('eco');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-d000-0000000000b2","role":"authenticated"}';
select is((select count(*)::int from public.archivo_estudio), 3, 'Recepción lista los archivos de un estudio COMPLETADO');
select lives_ok(
  $$ select public.acceder_archivo_estudio((select id from t_reg where clave = 'jpg')) $$,
  'Recepción obtiene la URL de un estudio COMPLETADO'
);
reset role;
reset request.jwt.claims;

-- ---------------------------------------------------------------------------
-- Seguimiento M0-05: la service role no escribe en los registros
-- ---------------------------------------------------------------------------
select ok(
  not has_table_privilege('service_role', 'public.acceso_expediente', 'INSERT')
  and not has_table_privilege('service_role', 'public.audit_log', 'INSERT')
  and not has_table_privilege('service_role', 'public.audit_log', 'UPDATE')
  and not has_table_privilege('service_role', 'public.acceso_expediente', 'TRUNCATE'),
  'service_role no puede insertar, editar ni truncar audit_log ni acceso_expediente'
);

select * from finish();
rollback;
