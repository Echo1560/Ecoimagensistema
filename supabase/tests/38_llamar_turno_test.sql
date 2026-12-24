-- pgTAP — TITA-252: llamar turno, «No se presentó» y RPC de la pantalla de sala.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(22);

insert into auth.users (id, email) values
  ('00000000-0000-4000-e252-000000000001', 'admin.t252@ejemplo.test'),
  ('00000000-0000-4000-e252-000000000002', 'dueno.t252@ejemplo.test'),
  ('00000000-0000-4000-e252-000000000003', 'recepcion.t252@ejemplo.test'),
  ('00000000-0000-4000-e252-000000000004', 'tecnico.t252@ejemplo.test'),
  ('00000000-0000-4000-e252-000000000005', 'tecnico2.t252@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area, registro_profesional) values
  ('00000000-0000-4000-e252-000000000001', 'Admin T252 Prueba', 'admin', null, null),
  ('00000000-0000-4000-e252-000000000002', 'Dueño T252 Prueba', 'dueno', null, null),
  ('00000000-0000-4000-e252-000000000003', 'Recepción T252 Prueba', 'recepcion', null, null),
  ('00000000-0000-4000-e252-000000000004', 'Técnico T252 Lab', 'tecnico', 'LAB', 'PRUEBA-LAB-252'),
  ('00000000-0000-4000-e252-000000000005', 'Técnico T252 Eco', 'tecnico', 'ECO', 'PRUEBA-ECO-252');

insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono, direccion) values
  ('PASAPORTE', 'T252TEST01', 'Paula', 'Paciente Secreta', 'F', date '1990-02-02', '0990000252', 'Calle Ficticia 252');
insert into public.servicio (codigo, nombre, area, precio, tiempo_entrega, horas_estimadas) values
  ('TEST-T252-LAB', 'Laboratorio T252', 'LAB', 10.00, 'RUTINA', 24),
  ('TEST-T252-ECO', 'Ecografía T252',   'ECO', 30.00, 'RUTINA', 24);

create temp table t_turno (clave text primary key, id bigint not null) on commit drop;
grant select on t_turno to authenticated;

create function pg_temp.turno(p_clave text, p_area text, p_n int, p_fecha date default app.hoy())
returns void language plpgsql as $$
declare v_o bigint;
begin
  insert into public.orden (codigo, paciente_id, fecha, origen, subtotal, estado_pago)
  values ('ORD-9252' || lpad(p_n::text, 2, '0'), (select id from public.paciente where identificacion = 'T252TEST01'),
          p_fecha, 'VENTANILLA', 0, 'PAGADO') returning id into v_o;
  insert into public.estudio (orden_id, servicio_id, area, precio_unitario, estado, tiempo_entrega, fecha_compromiso)
  select v_o, s.id, s.area, s.precio, 'PENDIENTE', 'RUTINA', now() + interval '1 day'
    from public.servicio s where s.codigo = 'TEST-T252-' || p_area;
  insert into public.turno (orden_id, area, fecha, numero, codigo)
  values (v_o, p_area, p_fecha, 800 + p_n, p_area || '-' || (800 + p_n));
  insert into t_turno select p_clave, currval(pg_get_serial_sequence('public.turno', 'id'));
end $$;

select pg_temp.turno('lab1', 'LAB', 1);
select pg_temp.turno('lab2', 'LAB', 2);
select pg_temp.turno('eco1', 'ECO', 3);
select pg_temp.turno('ayer', 'LAB', 4, app.hoy() - 1);

create function pg_temp.id(p text) returns bigint language sql as $$ select id from t_turno where clave = p $$;
grant execute on function pg_temp.id(text) to authenticated;
create function pg_temp.como(p_uid text) returns void language sql
as $$ select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p_uid), true) $$;

-- Estructura y privilegios
select ok(not has_table_privilege('anon', 'public.turno_llamado', 'select')
  and not has_table_privilege('authenticated', 'public.turno_llamado', 'insert'),
  'turno_llamado: sin acceso anon ni escritura directa');
select ok(not has_function_privilege('anon', 'public.sala_llamados()', 'execute')
  and has_function_privilege('authenticated', 'public.sala_llamados()', 'execute'),
  'sala_llamados: solo authenticated');
select columns_are('public', 'turno_llamado', array['id', 'turno_id', 'area', 'llamado_at', 'llamado_por'],
  'turno_llamado: columnas esperadas');

-- Recepción llama
set local role authenticated;
select pg_temp.como('00000000-0000-4000-e252-000000000003');
select lives_ok($$select public.llamar_turno(pg_temp.id('lab1'))$$, 'recepción llama un turno');
select is((select llamados from public.turno where id = pg_temp.id('lab1')), 1, 'queda un llamado');
select lives_ok($$select public.llamar_turno(pg_temp.id('lab1'))$$, 'se puede llamar otra vez');
select is((select count(*)::int from public.turno_llamado where turno_id = pg_temp.id('lab1')), 2,
  'el historial guarda cada llamado');
select is((select llamado_por from public.turno where id = pg_temp.id('lab1')),
  '00000000-0000-4000-e252-000000000003'::uuid, 'llamado_por = quien llamó');
select throws_ok($$select public.llamar_turno(pg_temp.id('ayer'))$$, '22023', null, 'turno de otro día: rechazado');
select throws_ok($$select public.llamar_turno(-1)$$, 'P0002', null, 'turno inexistente: rechazado');

-- No se presentó y deshacer
select lives_ok($$select public.marcar_no_se_presento(pg_temp.id('lab2'))$$, 'marca «No se presentó»');
select ok((select no_se_presento_at is not null from public.turno where id = pg_temp.id('lab2')), 'queda la marca');
select throws_ok($$select public.llamar_turno(pg_temp.id('lab2'))$$, '22023', null, 'un ausente no se puede llamar');
select ok((select no_se_presento_at is not null and llamados = 0 from public.turno_dia where id = pg_temp.id('lab2')),
  'turno_dia expone la marca');
select lives_ok($$select public.deshacer_no_se_presento(pg_temp.id('lab2'))$$, 'deshacer devuelve el turno a la cola');
select ok((select no_se_presento_at is null from public.turno where id = pg_temp.id('lab2')), 'marca quitada');

-- Auditoría de la marca
reset role;
select is((select count(*)::int from public.audit_log r where r.tabla = 'public.turno'
  and r.registro_id = pg_temp.id('lab2')::text and r.accion = 'UPDATE' and r.usuario_id = '00000000-0000-4000-e252-000000000003'),
  2, 'marcar y deshacer quedan auditados con el usuario');

-- Sala: sin datos del paciente
set local role authenticated;
select pg_temp.como('00000000-0000-4000-e252-000000000003');
select public.llamar_turno(pg_temp.id('eco1'));
select results_eq($$select codigo from public.sala_llamados() order by llamado_at desc$$,
  $$values ('ECO-803'), ('LAB-801')$$, 'sala: últimos llamados, el más reciente primero');
select is((select pg_get_function_result('public.sala_llamados()'::regprocedure)),
  'TABLE(codigo text, area text, llamado_at timestamp with time zone)',
  'sala_llamados solo devuelve código, área y hora');

-- Permisos por rol
select pg_temp.como('00000000-0000-4000-e252-000000000005');
select throws_ok($$select public.llamar_turno(pg_temp.id('lab1'))$$, '42501', null, 'técnico de otra área: denegado');
select throws_ok($$select * from public.sala_llamados()$$, '42501', null, 'el técnico no accede a la sala');
select pg_temp.como('00000000-0000-4000-e252-000000000004');
select lives_ok($$select public.llamar_turno(pg_temp.id('lab1'))$$, 'técnico llama en su área');

select * from finish();
rollback;
