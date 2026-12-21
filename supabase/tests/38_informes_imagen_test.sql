-- pgTAP — TITA-253: informes de ECO, RX y DEN con plantillas dentro del sistema.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select no_plan();

-- ---------------------------------------------------------------------------
-- Datos de prueba (ficticios)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-a500-000000000001', 'admin.inf@ejemplo.test'),
  ('00000000-0000-4000-a500-000000000002', 'recepcion.inf@ejemplo.test'),
  ('00000000-0000-4000-a500-000000000003', 'eco.inf@ejemplo.test'),
  ('00000000-0000-4000-a500-000000000004', 'rx.inf@ejemplo.test'),
  ('00000000-0000-4000-a500-000000000005', 'dueno.inf@ejemplo.test'),
  ('00000000-0000-4000-a500-000000000006', 'ecosinreg.inf@ejemplo.test'),
  ('00000000-0000-4000-a500-000000000007', 'lab.inf@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area, registro_profesional, activo) values
  ('00000000-0000-4000-a500-000000000001', 'Admin Informe Prueba', 'admin', null, null, true),
  ('00000000-0000-4000-a500-000000000002', 'Recepción Informe Prueba', 'recepcion', null, null, true),
  ('00000000-0000-4000-a500-000000000003', 'Eco Informe Prueba', 'tecnico', 'ECO', 'PRUEBA-INF-ECO', true),
  ('00000000-0000-4000-a500-000000000004', 'Rx Informe Prueba', 'tecnico', 'RX', 'PRUEBA-INF-RX', true),
  ('00000000-0000-4000-a500-000000000005', 'Dueño Informe Prueba', 'dueno', null, null, true),
  ('00000000-0000-4000-a500-000000000006', 'Eco Sin Registro Prueba', 'tecnico', 'ECO', null, true),
  ('00000000-0000-4000-a500-000000000007', 'Lab Informe Prueba', 'tecnico', 'LAB', 'PRUEBA-INF-LAB', true);
insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono) values
  ('PASAPORTE', 'INFPAC0001', 'Ana', 'Informe Ficticia', 'F', (app.hoy() - interval '40 years')::date, '0990000601');
insert into public.servicio (codigo, nombre, area, precio, tiempo_entrega, horas_estimadas) values
  ('TEST-INF-ECO', 'Ecografía de prueba TITA-253', 'ECO', 20.00, 'RUTINA', 2),
  ('TEST-INF-RX',  'Radiografía de prueba TITA-253', 'RX', 15.00, 'RUTINA', 1),
  ('TEST-INF-LAB', 'Laboratorio de prueba TITA-253', 'LAB', 10.00, 'RUTINA', 4);

create temp table t_inf (n text primary key, id bigint) on commit drop;
grant select, insert on t_inf to authenticated;
create function pg_temp.est(p_n text) returns bigint language sql as $$ select id from t_inf where n = p_n $$;
create function pg_temp.como(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims',
    format('{"sub":"00000000-0000-4000-a500-00000000000%s","role":"authenticated"}', p_n), true) $$;
create function pg_temp.secciones(p_texto text default 'Hígado normal.') returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('titulo', 'Hígado', 'texto', p_texto)) $$;

-- Una orden con ECO, RX y LAB; pagada; los tres en proceso.
set local role authenticated;
select pg_temp.como(2);
insert into t_inf values ('orden', (public.crear_orden(
  (select id from public.paciente where identificacion = 'INFPAC0001'),
  array(select id from public.servicio where codigo like 'TEST-INF-%')) ->> 'orden_id')::bigint);
insert into t_inf select e.area, e.id from public.estudio e where e.orden_id = pg_temp.est('orden');
do $$ begin
  perform public.abrir_caja(0);
  perform public.registrar_pagos(pg_temp.est('orden'), '[{"metodo":"EFECTIVO","monto":"45.00"}]');
end $$;
select pg_temp.como(3);
select public.cambiar_estado(pg_temp.est('ECO'), 'EN_PROCESO');
select pg_temp.como(4);
select public.cambiar_estado(pg_temp.est('RX'), 'EN_PROCESO');
select pg_temp.como(7);
select public.cambiar_estado(pg_temp.est('LAB'), 'EN_PROCESO');

-- ---------------------------------------------------------------------------
-- Plantillas
-- ---------------------------------------------------------------------------
select pg_temp.como(2);
select is((select count(*)::int from public.plantilla_informe where area = 'ECO' and activo), 8, 'plantillas iniciales de ECO');
select is((select count(*)::int from public.plantilla_informe where area = 'RX' and activo), 5, 'plantillas iniciales de RX');
select is((select count(*)::int from public.plantilla_informe where area = 'DEN' and activo), 2, 'plantillas iniciales de DEN');
select throws_ok($$ insert into public.plantilla_informe (area, nombre, titulo, secciones)
  values ('ECO', 'Recepción no crea', 'X', '[{"titulo":"a","texto":"b"}]') $$,
  '42501', null, 'Recepción no crea plantillas');
select pg_temp.como(3);
select throws_ok($$ insert into public.plantilla_informe (area, nombre, titulo, secciones)
  values ('ECO', 'Técnico no crea', 'X', '[{"titulo":"a","texto":"b"}]') $$,
  '42501', null, 'el técnico no crea plantillas');
select pg_temp.como(5);
select lives_ok($$ insert into public.plantilla_informe (area, nombre, titulo, secciones, conclusion)
  values ('ECO', 'Plantilla del dueño', 'Informe del dueño', '[{"titulo":"Hallazgos","texto":"___"}]', 'Normal') $$,
  'el dueño crea plantillas');
select lives_ok($$ update public.plantilla_informe set activo = false where nombre = 'Plantilla del dueño' $$,
  'el dueño desactiva una plantilla');
select throws_ok($$ insert into public.plantilla_informe (area, nombre, titulo, secciones)
  values ('LAB', 'Laboratorio no', 'X', '[{"titulo":"a","texto":"b"}]') $$,
  '23514', null, 'las plantillas son solo de ECO, RX y DEN');
select throws_ok($$ insert into public.plantilla_informe (area, nombre, titulo, secciones)
  values ('ECO', 'Sin secciones', 'X', '[]') $$, '23514', null, 'una plantilla necesita al menos una sección');
select throws_ok($$ insert into public.plantilla_informe (area, nombre, titulo, secciones)
  values ('ECO', 'Sección rota', 'X', '[{"titulo":"","texto":"b"}]') $$, '23514', null, 'cada sección necesita título');
select throws_ok($$ insert into public.plantilla_informe (area, servicio_id, nombre, titulo, secciones)
  values ('ECO', (select id from public.servicio where codigo = 'TEST-INF-RX'), 'Servicio ajeno', 'X', '[{"titulo":"a","texto":"b"}]') $$,
  '22023', null, 'el servicio debe ser del área de la plantilla');
select throws_ok($$ update public.plantilla_informe set area = 'RX' where nombre = 'Plantilla del dueño' $$,
  '42501', null, 'el área de una plantilla no cambia (sin permiso de columna)');
select pg_temp.como(2);
select is((select count(*)::int from public.plantilla_informe where nombre = 'Plantilla del dueño'), 1,
  'Recepción puede leer las plantillas');

-- ---------------------------------------------------------------------------
-- Borrador (versión 1)
-- ---------------------------------------------------------------------------
select pg_temp.como(3);
select throws_ok(format($$ select public.guardar_informe_imagen(%s, null, '', %L, '') $$, pg_temp.est('ECO'), pg_temp.secciones()),
  '22023', null, 'el título es obligatorio');
select throws_ok(format($$ select public.guardar_informe_imagen(%s, null, 'T', '[]', '') $$, pg_temp.est('ECO')),
  '22023', null, 'las secciones son obligatorias');
select is(public.guardar_informe_imagen(pg_temp.est('ECO'),
    (select id from public.plantilla_informe where nombre = 'Abdomen completo'),
    'Ecografía abdominal', pg_temp.secciones(), '') ->> 'estado', 'BORRADOR', 'el técnico guarda un borrador');
select is(public.guardar_informe_imagen(pg_temp.est('ECO'), null, 'Ecografía abdominal', pg_temp.secciones('Hígado con esteatosis.'), '') ->> 'version',
  '1', 'guardar de nuevo edita el mismo borrador');
select throws_ok(format($$ select public.guardar_informe_imagen(%s, (select id from public.plantilla_informe where area = 'RX' limit 1), 'T', %L, '') $$,
    pg_temp.est('ECO'), pg_temp.secciones()), '22023', null, 'la plantilla debe ser del área del estudio');
select throws_ok(format($$ select public.guardar_informe_imagen(%s, null, 'T', %L, '') $$, pg_temp.est('RX'), pg_temp.secciones()),
  '42501', null, 'un técnico de ECO no redacta en RX');
select throws_ok(format($$ select public.guardar_informe_imagen(%s, null, 'T', %L, '') $$, pg_temp.est('LAB'), pg_temp.secciones()),
  '42501', null, 'un técnico de ECO no toca el laboratorio');
select pg_temp.como(7);
select throws_ok(format($$ select public.guardar_informe_imagen(%s, null, 'T', %L, '') $$, pg_temp.est('LAB'), pg_temp.secciones()),
  '22023', null, 'el laboratorio no tiene informes redactados');
select pg_temp.como(2);
select throws_ok(format($$ select public.guardar_informe_imagen(%s, null, 'T', %L, '') $$, pg_temp.est('ECO'), pg_temp.secciones()),
  '42501', null, 'Recepción no redacta');
select throws_ok(format($$ select public.informe_imagen_estudio(%s) $$, pg_temp.est('ECO')),
  'P0001', null, 'Recepción no lee un estudio sin completar');
select throws_ok($$ select * from public.informe_imagen $$, '42501', null, 'la tabla no se lee directamente');
select pg_temp.como(5);
select lives_ok(format($$ select public.guardar_informe_imagen(%s, null, 'Radiografía de tórax', %L, 'Normal') $$,
    pg_temp.est('RX'), pg_temp.secciones()), 'el dueño redacta en cualquier área');
select pg_temp.como(4);
select is(public.informe_imagen_estudio(pg_temp.est('RX')) -> 'borrador' ->> 'conclusion', 'Normal',
  'el técnico de RX ve el borrador del dueño en su área');
select pg_temp.como(3);

-- Enviar a validar sin archivo: necesita informe con conclusión.
select throws_ok(format($$ select public.cambiar_estado(%s, 'POR_VALIDAR') $$, pg_temp.est('ECO')),
  'P0001', null, 'sin archivo ni conclusión no se envía a validar');
select lives_ok(format($$ select public.guardar_informe_imagen(%s, null, 'Ecografía abdominal', %L, 'Hígado graso grado I.') $$,
    pg_temp.est('ECO'), pg_temp.secciones('Hígado con esteatosis.')), 'se escribe la conclusión');
select lives_ok(format($$ select public.cambiar_estado(%s, 'POR_VALIDAR') $$, pg_temp.est('ECO')),
  'con informe y conclusión, sin archivos, se envía a validar');
select throws_ok(format($$ select public.guardar_informe_imagen(%s, null, 'T', %L, 'x') $$, pg_temp.est('ECO'), pg_temp.secciones()),
  'P0001', null, 'por validar: el informe ya no se edita');

-- Firma
select pg_temp.como(6);
select throws_ok(format($$ select public.validar_estudio(%s) $$, pg_temp.est('ECO')),
  'P0001', null, 'sin registro profesional no se firma');
select pg_temp.como(3);
select lives_ok(format($$ select public.validar_estudio(%s) $$, pg_temp.est('ECO')), 'validar_estudio firma el estudio');
select is((select estado from public.estudio where id = pg_temp.est('ECO')), 'COMPLETADO', 'CA1: el estudio queda COMPLETADO sin subir archivos');
select is(public.informe_imagen_estudio(pg_temp.est('ECO')) -> 'informe' ->> 'validado_registro', 'PRUEBA-INF-ECO',
  'el informe lleva la firma y el registro profesional');
select is(public.informe_imagen_estudio(pg_temp.est('ECO')) -> 'borrador', 'null'::jsonb, 'ya no hay borrador');
select throws_ok($$ update public.informe_imagen set conclusion = 'x' $$, '42501', null, 'la tabla no se escribe directamente');
reset role;
select is((select count(*)::int from public.informe_imagen where estudio_id = pg_temp.est('ECO')), 1, 'un solo informe por estudio (el borrador se editó, no se duplicó)');
select throws_ok($$ update public.informe_imagen set conclusion = 'cambio' where estudio_id = pg_temp.est('ECO') $$,
  'P0001', 'Un informe firmado o descartado no se puede modificar.', 'un informe firmado es inmutable, incluso para service_role');
select throws_ok($$ delete from public.informe_imagen $$, null, null, 'no se borra un informe');
set local role authenticated;

-- Recepción lo lee e imprime
select pg_temp.como(2);
select is(public.informe_imagen_estudio(pg_temp.est('ECO')) -> 'informe' ->> 'conclusion', 'Hígado graso grado I.',
  'CA1: Recepción lee el informe firmado');
select is(public.informe_imagen_estudio(pg_temp.est('ECO')) -> 'borrador', 'null'::jsonb, 'Recepción no recibe borradores');
select throws_ok(format($$ select public.informe_imagen_estudio(%s) $$, pg_temp.est('RX')), 'P0001', null,
  'Recepción no lee el RX aún en proceso');

-- ---------------------------------------------------------------------------
-- Correcciones
-- ---------------------------------------------------------------------------
select throws_ok(format($$ select public.iniciar_correccion_informe(%s, 'motivo') $$, pg_temp.est('ECO')),
  '42501', null, 'Recepción no corrige');
select pg_temp.como(4);
select throws_ok(format($$ select public.iniciar_correccion_informe(%s, 'motivo') $$, pg_temp.est('ECO')),
  '42501', null, 'otra área no corrige');
select pg_temp.como(3);
select throws_ok(format($$ select public.iniciar_correccion_informe(%s, '  ') $$, pg_temp.est('ECO')),
  '22023', null, 'el motivo es obligatorio');
select is(public.iniciar_correccion_informe(pg_temp.est('ECO'), 'Error de lateralidad') ->> 'version', '2', 'se abre la versión 2');
select throws_ok(format($$ select public.iniciar_correccion_informe(%s, 'otra') $$, pg_temp.est('ECO')),
  'P0001', null, 'solo una corrección en curso');
select is(public.informe_imagen_estudio(pg_temp.est('ECO')) -> 'informe' ->> 'version', '1',
  'mientras se corrige, el informe vigente sigue siendo la versión 1');
select is(public.informe_imagen_estudio(pg_temp.est('ECO')) -> 'borrador' ->> 'conclusion', 'Hígado graso grado I.',
  'el borrador de la corrección parte de una copia');
select lives_ok(format($$ select public.guardar_informe_imagen(%s, null, 'Ecografía abdominal', %L, 'Hígado graso grado II.') $$,
    pg_temp.est('ECO'), pg_temp.secciones('Hígado con esteatosis marcada.')), 'se edita la corrección');
select pg_temp.como(2);
select is(public.informe_imagen_estudio(pg_temp.est('ECO')) -> 'informe' ->> 'conclusion', 'Hígado graso grado I.',
  'Recepción sigue viendo la versión firmada, no el borrador');
select pg_temp.como(6);
select throws_ok(format($$ select public.firmar_correccion_informe(%s) $$, pg_temp.est('ECO')),
  'P0001', null, 'otro técnico sin registro profesional no firma');
select pg_temp.como(3);
select is(public.firmar_correccion_informe(pg_temp.est('ECO')) ->> 'version', '2', 'se firma la corrección');
select is(public.informe_imagen_estudio(pg_temp.est('ECO')) -> 'informe' ->> 'conclusion', 'Hígado graso grado II.', 'la versión 2 es la vigente');
select is(public.informe_imagen_estudio(pg_temp.est('ECO'), 1) -> 'informe' ->> 'conclusion', 'Hígado graso grado I.',
  'CA2: la versión anterior sigue visible');
select is(jsonb_array_length(public.informe_imagen_estudio(pg_temp.est('ECO')) -> 'versiones'), 2, 'el historial lista las dos versiones');
select is(public.informe_imagen_estudio(pg_temp.est('ECO')) -> 'informe' ->> 'motivo_correccion', 'Error de lateralidad',
  'la versión corregida lleva el motivo');

-- Descartar
select is(public.iniciar_correccion_informe(pg_temp.est('ECO'), 'Otra duda') ->> 'version', '3', 'versión 3');
select is(public.descartar_correccion_informe(pg_temp.est('ECO')) ->> 'descartada', 'true', 'se descarta la corrección');
select is(public.informe_imagen_estudio(pg_temp.est('ECO')) -> 'informe' ->> 'version', '2', 'tras descartar, sigue la versión 2');
select is(public.iniciar_correccion_informe(pg_temp.est('ECO'), 'Otra vez') ->> 'version', '4', 'el número descartado no se reutiliza');
select throws_ok(format($$ select public.firmar_correccion_informe(%s) $$, pg_temp.est('RX')),
  '42501', null, 'no se firma una corrección de otra área');

-- Enlace público del paciente: el informe firmado de imagen
reset role;
select is(app.informe_lab_vigente(pg_temp.est('ECO')) ->> 'tipo', 'IMAGEN', 'el enlace del paciente recibe el informe de imagen');
select is(app.informe_lab_vigente(pg_temp.est('ECO')) ->> 'version', '2', 'con la versión vigente');
select is(app.informe_lab_vigente(pg_temp.est('RX')), null, 'un estudio sin firmar no tiene informe público');

-- RX: el informe del dueño lo firma el técnico del área
set local role authenticated;
select pg_temp.como(4);
select lives_ok(format($$ select public.cambiar_estado(%s, 'POR_VALIDAR') $$, pg_temp.est('RX')),
  'RX con informe del dueño: se envía a validar');
-- Un borrador sin conclusión no se firma, aunque el estudio ya esté por validar (p. ej. con archivos).
reset role;
update public.informe_imagen set conclusion = '' where estudio_id = pg_temp.est('RX') and estado = 'BORRADOR';
set local role authenticated;
select pg_temp.como(4);
select throws_ok(format($$ select public.validar_estudio(%s) $$, pg_temp.est('RX')),
  'P0001', 'Falta la conclusión del informe. Escríbala antes de firmar.', 'validar_estudio exige la conclusión del borrador');
select is((select estado from public.estudio where id = pg_temp.est('RX')), 'POR_VALIDAR', 'el estudio no se firmó');
reset role;
update public.informe_imagen set conclusion = 'Normal' where estudio_id = pg_temp.est('RX') and estado = 'BORRADOR';
set local role authenticated;
select pg_temp.como(4);
select lives_ok(format($$ select public.validar_estudio(%s) $$, pg_temp.est('RX')), 'RX se firma');
select throws_ok(format($$ select public.iniciar_correccion_informe(%s, 'm') $$, pg_temp.est('LAB')),
  '42501', null, 'RX no corrige el laboratorio');

select * from finish();
rollback;
