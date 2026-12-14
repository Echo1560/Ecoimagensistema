-- pgTAP — M6-02 (TITA-174): enlace seguro de resultados.
-- Creación por Recepción (token una sola vez, solo hash en la base), estado,
-- fecha de nacimiento, bloqueo tras 5 intentos (15 min) y definitivo a los 20,
-- vencimiento a los 7 días, descarga de informe y archivo con su registro,
-- aislamiento entre órdenes, RLS y enlace en el aviso de RESULTADO por correo.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(60);

-- ---------------------------------------------------------------------------
-- Datos de prueba (ficticios)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-a900-000000000001', 'admin.enlace@ejemplo.test'),
  ('00000000-0000-4000-a900-000000000002', 'recepcion.enlace@ejemplo.test'),
  ('00000000-0000-4000-a900-000000000003', 'lab.enlace@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area, registro_profesional, activo) values
  ('00000000-0000-4000-a900-000000000001', 'Admin Enlace Prueba', 'admin', null, null, true),
  ('00000000-0000-4000-a900-000000000002', 'Recepción Enlace Prueba', 'recepcion', null, null, true),
  ('00000000-0000-4000-a900-000000000003', 'Lab Enlace Prueba', 'tecnico', 'LAB', 'PRUEBA-ENLACE-LAB', true);
insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono, correo) values
  ('PASAPORTE', 'ENLACETEST1', 'Ana', 'Enlace Ficticia', 'F', date '1990-03-15', '0990000901', 'ana.enlace@ejemplo.test'),
  ('PASAPORTE', 'ENLACETEST2', 'Luis', 'Otro Ficticio', 'M', date '1980-07-07', '0990000902', null);
insert into public.servicio (codigo, nombre, area, precio, tiempo_entrega, horas_estimadas) values
  ('TEST-ENL-LAB', 'Glucosa de prueba M6-02', 'LAB', 5.00, 'RUTINA', 2),
  ('TEST-ENL-ECO', 'Ecografía de prueba M6-02', 'ECO', 20.00, 'RUTINA', 2);

create temp table t_n (n text primary key, id bigint, t text) on commit drop;
grant select, insert, update on t_n to authenticated, anon;
create function pg_temp.id(p_n text) returns bigint language sql as $$ select id from t_n where n = p_n $$;
create function pg_temp.tk(p_n text) returns text language sql as $$ select t from t_n where n = p_n $$;
grant execute on function pg_temp.id(text), pg_temp.tk(text) to authenticated, anon;
create function pg_temp.como(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims',
    format('{"sub":"00000000-0000-4000-a900-00000000000%s","role":"authenticated"}', p_n), true) $$;
grant execute on function pg_temp.como(int) to authenticated;
insert into t_n (n, id) select 'p_ana', id from public.paciente where identificacion = 'ENLACETEST1';
insert into t_n (n, id) select 'p_luis', id from public.paciente where identificacion = 'ENLACETEST2';
insert into t_n (n, id) select 's_lab', id from public.servicio where codigo = 'TEST-ENL-LAB';
insert into t_n (n, id) select 's_eco', id from public.servicio where codigo = 'TEST-ENL-ECO';

-- Parámetro de laboratorio para el informe.
insert into public.parametro_lab (servicio_id, codigo, nombre, tipo, unidad, decimales, obligatorio, posicion)
values (pg_temp.id('s_lab'), 'GLU_ENL', 'Glucosa', 'NUMERICO', 'mg/dL', 0, true, 1);
insert into public.rango_referencia (parametro_id, minimo, maximo)
select id, 70, 100 from public.parametro_lab where codigo = 'GLU_ENL';

set local role authenticated;
select pg_temp.como(2);
insert into t_n (n, id) select 'o_ana', (public.crear_orden(pg_temp.id('p_ana'),
  array[pg_temp.id('s_lab'), pg_temp.id('s_eco')]) ->> 'orden_id')::bigint;
insert into t_n (n, id) select 'o_luis', (public.crear_orden(pg_temp.id('p_luis'),
  array[pg_temp.id('s_eco')]) ->> 'orden_id')::bigint;
reset role;
select set_config('request.jwt.claims', '', true);

insert into t_n (n, id) select 'e_lab', id from public.estudio where orden_id = pg_temp.id('o_ana') and area = 'LAB';
insert into t_n (n, id) select 'e_eco', id from public.estudio where orden_id = pg_temp.id('o_ana') and area = 'ECO';
insert into t_n (n, id) select 'e_luis', id from public.estudio where orden_id = pg_temp.id('o_luis');

-- ---------------------------------------------------------------------------
-- 1. Recepción crea el enlace
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.como(2);
select throws_ok($$ select public.crear_enlace_resultado(pg_temp.id('o_ana')) $$, 'P0001',
  'La orden todavía no tiene resultados listos para enviar.', 'sin estudios listos no se crea el enlace');
reset role;

-- Laboratorio: resultado firmado (como sistema: simula el flujo de M3).
update public.estudio set estado = 'EN_PROCESO' where id = pg_temp.id('e_lab');
insert into public.resultado_lab (estudio_id, parametro_id, valor)
select pg_temp.id('e_lab'), id, '130' from public.parametro_lab where codigo = 'GLU_ENL';
update public.estudio set estado = 'POR_VALIDAR' where id = pg_temp.id('e_lab');
update public.estudio
set estado = 'COMPLETADO', validado_at = now(), validado_por = '00000000-0000-4000-a900-000000000003',
    validado_nombre = 'Lab Enlace Prueba', validado_registro = 'PRUEBA-ENLACE-LAB'
where id = pg_temp.id('e_lab');
-- Ecografía: completada con un archivo.
update public.estudio set estado = 'EN_PROCESO' where id = pg_temp.id('e_eco');
insert into storage.objects (bucket_id, name, metadata)
values ('estudios', pg_temp.id('e_eco') || '/11111111-1111-4111-8111-111111111174.pdf',
        '{"mimetype":"application/pdf","size":1000}'::jsonb);
insert into public.archivo_estudio (estudio_id, ruta, nombre_original, tipo_mime, tamano_bytes, created_by)
values (pg_temp.id('e_eco'), pg_temp.id('e_eco') || '/11111111-1111-4111-8111-111111111174.pdf',
        'Eco abdominal.pdf', 'application/pdf', 1000, '00000000-0000-4000-a900-000000000003');
insert into t_n (n, id) select 'a_eco', id from public.archivo_estudio where estudio_id = pg_temp.id('e_eco');
update public.estudio set estado = 'POR_VALIDAR' where id = pg_temp.id('e_eco');
update public.estudio
set estado = 'COMPLETADO', validado_at = now(), validado_por = '00000000-0000-4000-a900-000000000003',
    validado_nombre = 'Lab Enlace Prueba', validado_registro = 'PRUEBA-ENLACE-LAB'
where id = pg_temp.id('e_eco');
-- La otra orden también lista (para probar el aislamiento).
update public.estudio set estado = 'EN_PROCESO' where id = pg_temp.id('e_luis');
update public.estudio set estado = 'POR_VALIDAR' where id = pg_temp.id('e_luis');
update public.estudio
set estado = 'COMPLETADO', validado_at = now(), validado_por = '00000000-0000-4000-a900-000000000003',
    validado_nombre = 'Lab Enlace Prueba', validado_registro = 'PRUEBA-ENLACE-LAB'
where id = pg_temp.id('e_luis');

set local role authenticated;
select pg_temp.como(3);
select throws_ok($$ select public.crear_enlace_resultado(pg_temp.id('o_ana')) $$, '42501', null,
  'un técnico no crea enlaces');
select pg_temp.como(2);
insert into t_n (n, t) select 'k', public.crear_enlace_resultado(pg_temp.id('o_ana')) ->> 'token';
select pg_temp.como(1);
insert into t_n (n, t) select 'k_luis', public.crear_enlace_resultado(pg_temp.id('o_luis')) ->> 'token';
select throws_ok($$ select public.crear_enlace_resultado(-1) $$, 'P0002', 'No se encontró la orden.',
  'una orden que no existe');
reset role;
select set_config('request.jwt.claims', '', true);

select ok(pg_temp.tk('k') ~ '^[0-9a-f]{64}$', 'el token tiene 64 hexadecimales (256 bits)');
insert into t_n (n, id) select 'enl', id from public.enlace_resultado
  where token_hash = extensions.digest(pg_temp.tk('k'), 'sha256');
select is((select row(orden_id, created_by, intentos_fallidos)::text from public.enlace_resultado where id = pg_temp.id('enl')),
  row(pg_temp.id('o_ana'), '00000000-0000-4000-a900-000000000002'::uuid, 0)::text,
  'el enlace es de la orden, con quién lo creó y sin intentos');
select is((select expira_at from public.enlace_resultado where id = pg_temp.id('enl')), now() + interval '7 days',
  'vence a los 7 días');
select ok(not exists (select 1 from information_schema.columns
                      where table_schema = 'public' and table_name = 'enlace_resultado' and column_name ~ '^token$'),
  'no hay columna con el token en claro');
select ok(not exists (select 1 from public.audit_log where tabla = 'public.enlace_resultado'
                      and (despues::text like '%' || pg_temp.tk('k') || '%')),
  'el token tampoco queda en la auditoría');

-- ---------------------------------------------------------------------------
-- 2. RLS y permisos
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.como(2);
select is((select count(*)::int from public.enlace_resultado where id = pg_temp.id('enl')), 1, 'Recepción ve los enlaces');
select is((select count(*)::int from public.descarga_resultado), 0, 'Recepción no ve el registro de descargas');
select throws_ok($$ update public.enlace_resultado set intentos_fallidos = 0 $$, '42501', null,
  'Recepción no puede cambiar un enlace');
select pg_temp.como(3);
select is((select count(*)::int from public.enlace_resultado), 0, 'un técnico no ve los enlaces');
select throws_ok($$ select public.abrir_enlace_resultado(pg_temp.tk('k'), date '1990-03-15') $$, '42501', null,
  'un usuario con sesión no usa las RPC públicas (solo la Edge Function con la anon key)');
reset role;
set local role anon;
select throws_ok($$ select count(*) from public.enlace_resultado $$, '42501', null, 'anon no lee los enlaces');
select throws_ok($$ select count(*) from public.descarga_resultado $$, '42501', null, 'anon no lee las descargas');
select throws_ok($$ select public.crear_enlace_resultado(1) $$, '42501', null, 'anon no crea enlaces');
reset role;
select ok(not has_function_privilege('anon', 'app.validar_enlace_resultado(text, date)', 'execute')
          and not has_function_privilege('anon', 'app.enlace_para_notificacion(bigint)', 'execute'),
  'anon no ejecuta las funciones internas');

-- ---------------------------------------------------------------------------
-- 3. Estado y apertura (como anon, igual que la Edge Function)
-- ---------------------------------------------------------------------------
set local role anon;
select is(public.estado_enlace_resultado(pg_temp.tk('k')) ->> 'estado', 'OK', 'un enlace válido está OK');
select is(public.estado_enlace_resultado(repeat('0', 64)), '{"estado": "NO_ENCONTRADO"}'::jsonb,
  'un token que no existe: NO_ENCONTRADO, sin datos');
select is(public.estado_enlace_resultado('no-hex'), '{"estado": "NO_ENCONTRADO"}'::jsonb,
  'un token mal formado: NO_ENCONTRADO');
select is(public.estado_enlace_resultado(upper(pg_temp.tk('k'))) ->> 'estado', 'NO_ENCONTRADO',
  'el token distingue mayúsculas');

-- Dado un enlace válido, cuando el paciente ingresa su fecha, entonces ve y descarga sus resultados.
insert into t_n (n, t) select 'abierto', public.abrir_enlace_resultado(pg_temp.tk('k'), date '1990-03-15')::text;
reset role;
select is((select t::jsonb ->> 'estado' from t_n where n = 'abierto'), 'OK', 'con la fecha correcta abre');
select is((select t::jsonb ->> 'paciente' from t_n where n = 'abierto'), 'Ana Enlace Ficticia', 'muestra el nombre del paciente');
select is((select jsonb_array_length(t::jsonb -> 'estudios') from t_n where n = 'abierto'), 2, 'lista los dos estudios de la orden');
select ok((select t::jsonb -> 'estudios' from t_n where n = 'abierto') @>
  jsonb_build_array(jsonb_build_object('id', pg_temp.id('e_lab'), 'listo', true, 'informe', true),
                    jsonb_build_object('id', pg_temp.id('e_eco'), 'listo', true, 'informe', false,
                      'archivos', jsonb_build_array(jsonb_build_object('id', pg_temp.id('a_eco'), 'nombre', 'Eco abdominal.pdf')))),
  'el de laboratorio tiene informe y el de ecografía su archivo');
select ok((select t::text not like '%' || pg_temp.id('e_eco') || '/1111%' from t_n where n = 'abierto'),
  'la lista no expone las rutas de Storage');
select is((select ultimo_acceso_at from public.enlace_resultado where id = pg_temp.id('enl')), now(),
  'guarda la hora del último acceso');

-- ---------------------------------------------------------------------------
-- 4. Descargas y su registro
-- ---------------------------------------------------------------------------
set local role anon;
insert into t_n (n, t) select 'inf', public.descargar_resultado(pg_temp.tk('k'), date '1990-03-15', pg_temp.id('e_lab'))::text;
insert into t_n (n, t) select 'arc', public.descargar_resultado(pg_temp.tk('k'), date '1990-03-15', pg_temp.id('e_eco'), pg_temp.id('a_eco'))::text;
select is(public.descargar_resultado(pg_temp.tk('k'), date '1990-03-15', pg_temp.id('e_luis')),
  '{"estado": "NO_DISPONIBLE"}'::jsonb, 'un estudio de otra orden no está disponible con este enlace');
select is(public.descargar_resultado(pg_temp.tk('k'), date '1990-03-15', pg_temp.id('e_lab'), pg_temp.id('a_eco')),
  '{"estado": "NO_DISPONIBLE"}'::jsonb, 'un archivo de otro estudio no está disponible');
select is(public.descargar_resultado(pg_temp.tk('k'), date '1990-03-15', pg_temp.id('e_eco')),
  '{"estado": "NO_DISPONIBLE"}'::jsonb, 'un estudio sin informe de laboratorio no tiene informe');
reset role;
select is((select t::jsonb #>> '{informe,parametros,0,valor}' from t_n where n = 'inf'), '130', 'el informe trae el valor');
select is((select t::jsonb #>> '{informe,parametros,0,bandera}' from t_n where n = 'inf'), 'ALTO', 'con su bandera fuera de rango');
select is((select t::jsonb #>> '{informe,validado_nombre}' from t_n where n = 'inf'), 'Lab Enlace Prueba', 'y la firma');
select is((select t::jsonb - 'estado' from t_n where n = 'arc'),
  jsonb_build_object('tipo', 'ARCHIVO', 'ruta', pg_temp.id('e_eco') || '/11111111-1111-4111-8111-111111111174.pdf',
                     'nombre', 'Eco abdominal.pdf', 'tipo_mime', 'application/pdf'),
  'el archivo devuelve su ruta para que la Edge Function la firme');
select results_eq(
  $$ select estudio_id, archivo_id, recurso from public.descarga_resultado where enlace_id = pg_temp.id('enl') order by id $$,
  $$ values (pg_temp.id('e_lab'), null::bigint, 'informe_lab:' || pg_temp.id('e_lab') || ':v1'),
            (pg_temp.id('e_eco'), pg_temp.id('a_eco'), 'archivo_estudio:' || pg_temp.id('a_eco')) $$,
  'cada descarga queda registrada (las no disponibles no)');
set local role authenticated;
select pg_temp.como(1);
select is((select count(*)::int from public.descarga_resultado where enlace_id = pg_temp.id('enl')), 2, 'el admin ve las descargas');
reset role;
select set_config('request.jwt.claims', '', true);
select throws_ok($$ update public.descarga_resultado set recurso = 'x' $$, '42501', null, 'el registro de descargas es inmutable');
select throws_ok($$ delete from public.descarga_resultado $$, '42501', null, 'y no se borra');

-- ---------------------------------------------------------------------------
-- 5. Fecha incorrecta: 5 intentos seguidos bloquean 15 minutos
-- ---------------------------------------------------------------------------
set local role anon;
select is(public.abrir_enlace_resultado(pg_temp.tk('k'), date '1990-03-16'),
  '{"estado": "FECHA_INCORRECTA", "intentos_restantes": 4}'::jsonb, 'una fecha incorrecta avisa los intentos que quedan');
select is(public.descargar_resultado(pg_temp.tk('k'), date '1990-03-16', pg_temp.id('e_lab')) ->> 'estado', 'FECHA_INCORRECTA',
  'descargar con fecha incorrecta tampoco entrega nada y cuenta un intento');
select is(public.abrir_enlace_resultado(pg_temp.tk('k'), date '1990-03-15') ->> 'estado', 'OK',
  'acertar antes del quinto reinicia la cuenta');
select is(public.abrir_enlace_resultado(pg_temp.tk('k'), date '2000-01-01') ->> 'intentos_restantes', '4',
  'la cuenta empezó de nuevo');
select public.abrir_enlace_resultado(pg_temp.tk('k'), date '2000-01-01');
select public.abrir_enlace_resultado(pg_temp.tk('k'), date '2000-01-01');
select is(public.abrir_enlace_resultado(pg_temp.tk('k'), date '2000-01-01') ->> 'intentos_restantes', '1', 'queda un intento');
select is(public.abrir_enlace_resultado(pg_temp.tk('k'), date '2000-01-01'),
  jsonb_build_object('estado', 'BLOQUEADO', 'bloqueado_hasta', now() + interval '15 minutes'),
  'al quinto intento incorrecto se bloquea 15 minutos');
select is(public.abrir_enlace_resultado(pg_temp.tk('k'), date '1990-03-15') ->> 'estado', 'BLOQUEADO',
  'bloqueado, ni la fecha correcta abre');
select is(public.descargar_resultado(pg_temp.tk('k'), date '1990-03-15', pg_temp.id('e_lab')) ->> 'estado', 'BLOQUEADO',
  'bloqueado, no descarga');
select is(public.estado_enlace_resultado(pg_temp.tk('k')) ->> 'estado', 'BLOQUEADO', 'el estado también lo dice');
reset role;
select is((select fallos_totales from public.enlace_resultado where id = pg_temp.id('enl')), 7,
  'los fallos totales se acumulan (7)');
select is((select count(*)::int from public.audit_log where tabla = 'public.enlace_resultado' and accion = 'UPDATE'
             and registro_id = pg_temp.id('enl')::text and usuario_id is null) >= 7, true,
  'cada intento queda en la auditoría (actor: sistema)');

-- Pasado el bloqueo, vuelve a funcionar.
update public.enlace_resultado set bloqueado_hasta = now() - interval '1 second' where id = pg_temp.id('enl');
set local role anon;
select is(public.abrir_enlace_resultado(pg_temp.tk('k'), date '1990-03-15') ->> 'estado', 'OK',
  'después del bloqueo la fecha correcta vuelve a abrir');
reset role;

-- A los 20 fallos en total, bloqueo definitivo.
update public.enlace_resultado set fallos_totales = 19 where id = pg_temp.id('enl');
set local role anon;
select is(public.abrir_enlace_resultado(pg_temp.tk('k'), date '2000-01-01'), '{"estado": "BLOQUEADO"}'::jsonb,
  'a los 20 fallos queda bloqueado sin hora de fin');
reset role;
update public.enlace_resultado set bloqueado_hasta = null where id = pg_temp.id('enl');
set local role anon;
select is(public.abrir_enlace_resultado(pg_temp.tk('k'), date '1990-03-15') ->> 'estado', 'BLOQUEADO',
  'y sigue bloqueado aunque acierte');
reset role;

-- ---------------------------------------------------------------------------
-- 6. Vencido (enlace de hace 8 días) y orden anulada
-- ---------------------------------------------------------------------------
update public.enlace_resultado
set created_at = now() - interval '8 days', expira_at = now() - interval '1 day'
where token_hash = extensions.digest(pg_temp.tk('k_luis'), 'sha256');
set local role anon;
select is(public.estado_enlace_resultado(pg_temp.tk('k_luis')), '{"estado": "VENCIDO"}'::jsonb,
  'un enlace de hace 8 días está VENCIDO al abrirlo');
select is(public.abrir_enlace_resultado(pg_temp.tk('k_luis'), date '1980-07-07'), '{"estado": "VENCIDO"}'::jsonb,
  'vencido, ni con la fecha correcta muestra resultados');
reset role;

-- ---------------------------------------------------------------------------
-- 7. Aviso de RESULTADO por correo: lleva un enlace estable entre reintentos
-- ---------------------------------------------------------------------------
insert into t_n (n, id) select 'notif', id from public.notificacion where estudio_id = pg_temp.id('e_lab');
insert into t_n (n, t) select 'enl_n1', app.enlace_para_notificacion(pg_temp.id('notif')) ->> 'token';
select ok(pg_temp.tk('enl_n1') ~ '^[0-9a-f]{64}$', 'el aviso de RESULTADO obtiene un token');
select is(app.enlace_para_notificacion(pg_temp.id('notif')) ->> 'token', pg_temp.tk('enl_n1'),
  'un reintento obtiene el mismo token (correo idempotente)');
select is((select count(*)::int from public.enlace_resultado where notificacion_id = pg_temp.id('notif')), 1,
  'y no crea otro enlace');
insert into t_n (n, t) select 'cod_ana', codigo from public.orden where id = pg_temp.id('o_ana');
set local role anon;
select is(public.abrir_enlace_resultado(pg_temp.tk('enl_n1'), date '1990-03-15') ->> 'orden',
  pg_temp.tk('cod_ana'), 'el enlace del correo abre la orden del paciente');
reset role;

select vault.create_secret('http://kong:8000/functions/v1/enviar-notificaciones', 'notificaciones_url');
select vault.create_secret(repeat('s', 40), 'notificaciones_secreto');
update public.notificacion set estado = 'CANCELADA' where tipo = 'TURNO';
select app.despachar_notificaciones();
select ok(exists (select 1 from net.http_request_queue q
                  where convert_from(q.body, 'UTF8')::jsonb #>> '{enlace,token}' = pg_temp.tk('enl_n1')
                    and convert_from(q.body, 'UTF8')::jsonb ->> 'id' = pg_temp.id('notif')::text),
  'el despachador manda el enlace en la petición del aviso de RESULTADO');
select ok((select payload::text not like '%' || pg_temp.tk('enl_n1') || '%' from public.notificacion where id = pg_temp.id('notif')),
  'el token no se guarda en el payload de la notificación');

select * from finish();
rollback;
