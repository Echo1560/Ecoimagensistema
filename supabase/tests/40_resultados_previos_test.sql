-- pgTAP — TITA-244: resultados anteriores del paciente y tendencia.
-- Solo cuentan valores de informes firmados y no anulados; accesos por rol; se registra el acceso.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select no_plan();

insert into auth.users (id, email) values
  ('00000000-0000-4000-a500-000000000001', 'admin.prev@ejemplo.test'),
  ('00000000-0000-4000-a500-000000000002', 'recepcion.prev@ejemplo.test'),
  ('00000000-0000-4000-a500-000000000003', 'lab.prev@ejemplo.test'),
  ('00000000-0000-4000-a500-000000000004', 'eco.prev@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area, registro_profesional, activo) values
  ('00000000-0000-4000-a500-000000000001', 'Admin Previos Prueba', 'admin', null, null, true),
  ('00000000-0000-4000-a500-000000000002', 'Recepción Previos Prueba', 'recepcion', null, null, true),
  ('00000000-0000-4000-a500-000000000003', 'Lab Previos Prueba', 'tecnico', 'LAB', 'PRUEBA-PREV-1', true),
  ('00000000-0000-4000-a500-000000000004', 'Eco Previos Prueba', 'tecnico', 'ECO', 'PRUEBA-PREV-ECO', true);
insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono) values
  ('PASAPORTE', 'PREVMUJER1', 'Ana', 'Previos Ficticia', 'F', (app.hoy() - interval '50 years')::date, '0990000601'),
  ('PASAPORTE', 'PREVHOMBRE2', 'Luis', 'Otro Previos Ficticio', 'M', (app.hoy() - interval '50 years')::date, '0990000602');
insert into public.servicio (codigo, nombre, area, precio, tiempo_entrega, horas_estimadas) values
  ('TEST-PREV-LAB', 'Glucosa de prueba TITA-244', 'LAB', 5.00, 'RUTINA', 2);
insert into public.parametro_lab (servicio_id, codigo, nombre, unidad, tipo, decimales, posicion, obligatorio)
select s.id, 'GLU', 'Glucosa', 'mg/dL', 'NUMERICO', 0::smallint, 1, true from public.servicio s where s.codigo = 'TEST-PREV-LAB';
insert into public.rango_referencia (parametro_id, minimo, maximo)
select p.id, 70, 100 from public.parametro_lab p join public.servicio s on s.id = p.servicio_id where s.codigo = 'TEST-PREV-LAB';

create temp table t_prev (n text primary key, id bigint) on commit drop;
grant select, insert on t_prev to authenticated;
create function pg_temp.id(p_n text) returns bigint language sql as $$ select id from t_prev where n = p_n $$;
create function pg_temp.como(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims',
    format('{"sub":"00000000-0000-4000-a500-00000000000%s","role":"authenticated"}', p_n), true) $$;

insert into t_prev select 'pAna', id from public.paciente where identificacion = 'PREVMUJER1';
insert into t_prev select 'pLuis', id from public.paciente where identificacion = 'PREVHOMBRE2';

-- Cuatro órdenes de Ana (A, B, C, D) y una de Luis (L), una glucosa cada una.
select pg_temp.como(2);
insert into t_prev select 'o' || n, (public.crear_orden(
  (select id from public.paciente where identificacion = case when n = 'L' then 'PREVHOMBRE2' else 'PREVMUJER1' end),
  array(select id from public.servicio where codigo = 'TEST-PREV-LAB')) ->> 'orden_id')::bigint
from (values ('A'), ('B'), ('C'), ('D'), ('E'), ('L')) v (n);
insert into t_prev select substr(t.n, 2), e.id from t_prev t join public.estudio e on e.orden_id = t.id where t.n like 'o%';
do $$ declare v_o text; begin
  perform public.abrir_caja(0);
  foreach v_o in array array['oA', 'oB', 'oC', 'oD', 'oE', 'oL'] loop
    perform public.registrar_pagos(pg_temp.id(v_o), '[{"metodo":"EFECTIVO","monto":"5.00"}]');
  end loop;
end $$;

select pg_temp.como(3);
do $$ declare v_e text; begin
  foreach v_e in array array['A', 'B', 'C', 'D', 'E', 'L'] loop
    perform public.cambiar_estado(pg_temp.id(v_e), 'EN_PROCESO');
  end loop;
  perform public.guardar_resultados(pg_temp.id('A'), '[{"codigo":"GLU","valor":"150"}]');
  perform public.cambiar_estado(pg_temp.id('A'), 'POR_VALIDAR');
  perform public.validar_estudio(pg_temp.id('A'));
  perform public.guardar_resultados(pg_temp.id('E'), '[{"codigo":"GLU","valor":"777"}]');
  perform public.cambiar_estado(pg_temp.id('E'), 'POR_VALIDAR');
  perform public.validar_estudio(pg_temp.id('E'));
  perform public.guardar_resultados(pg_temp.id('B'), '[{"codigo":"GLU","valor":"120"}]');
  perform public.cambiar_estado(pg_temp.id('B'), 'POR_VALIDAR');
  perform public.validar_estudio(pg_temp.id('B'));
  perform public.guardar_resultados(pg_temp.id('L'), '[{"codigo":"GLU","valor":"999"}]');
  perform public.cambiar_estado(pg_temp.id('L'), 'POR_VALIDAR');
  perform public.validar_estudio(pg_temp.id('L'));
  -- C: valor guardado pero sin validar. D: valor guardado y la orden se anula.
  perform public.guardar_resultados(pg_temp.id('C'), '[{"codigo":"GLU","valor":"111"}]');
  perform public.guardar_resultados(pg_temp.id('D'), '[{"codigo":"GLU","valor":"222"}]');
end $$;
select pg_temp.como(1);
select public.abrir_caja(0);
select public.anular_orden(pg_temp.id('oD'), 'Prueba de anulación TITA-244');
select public.anular_orden(pg_temp.id('oE'), 'Prueba de anulación TITA-244');
-- Firmas con tiempos distintos (la prueba corre en una sola transacción).
reset role;
select set_config('request.jwt.claims', '', true);
set local session_replication_role = replica; -- la firma es inmutable: solo para fijar fechas en la prueba
update public.estudio set validado_at = now() - interval '10 days' where id = pg_temp.id('A');
update public.estudio set validado_at = now() - interval '1 day' where id = pg_temp.id('E');
update public.estudio set validado_at = now() - interval '3 days' where id = pg_temp.id('B');
set local session_replication_role = origin;
set local role authenticated;

select has_function('public', 'resultados_previos', array['bigint', 'integer'], 'existe resultados_previos');
select has_function('public', 'tendencia_lab_paciente', array['bigint', 'integer'], 'existe tendencia_lab_paciente');
select ok(not has_function_privilege('anon', 'public.resultados_previos(bigint, int)', 'execute'), 'anon no ejecuta resultados_previos');
select ok(not has_function_privilege('authenticated', 'app.valores_validados_lab(bigint)', 'execute'), 'el helper interno no es público');

select pg_temp.como(3);
select is(
  (select jsonb_agg(x ->> 'valor') from jsonb_array_elements(
    public.resultados_previos(pg_temp.id('C')) -> 'parametros' -> 'GLU') x),
  '["120", "150"]'::jsonb, 'previos de C: B y A, más reciente primero; sin anulados ni otro paciente');
select is(
  public.resultados_previos(pg_temp.id('C'), 1) -> 'parametros' -> 'GLU' -> 0 ->> 'valor', '120',
  'el límite se respeta');
select is(
  public.resultados_previos(pg_temp.id('A')) -> 'parametros', '{}'::jsonb,
  'el primer informe no tiene previos');
select is(
  (select jsonb_agg(x ->> 'valor') from jsonb_array_elements(
    public.resultados_previos(pg_temp.id('B')) -> 'parametros' -> 'GLU') x),
  '["150"]'::jsonb, 'previos de B: solo lo firmado antes (A)');
reset role;
select ok(
  exists (select 1 from public.acceso_expediente
          where recurso = 'previos:' || pg_temp.id('C') and usuario_id = '00000000-0000-4000-a500-000000000003'),
  'se registra el acceso a los previos');
set local role authenticated;
select pg_temp.como(3);

select is(
  (select jsonb_agg(x ->> 'valor') from jsonb_array_elements(
    public.tendencia_lab_paciente(pg_temp.id('pAna')) -> 0 -> 'puntos') x),
  '["120", "150"]'::jsonb, 'tendencia de Ana: B y A; sin el no validado ni el anulado');
select is(
  public.tendencia_lab_paciente(pg_temp.id('pLuis')),
  '[]'::jsonb, 'con un solo valor no hay tendencia');

select pg_temp.como(4);
select throws_ok($$ select public.resultados_previos(pg_temp.id('C')) $$, '42501', null, 'técnico de otra área no lee previos');
select throws_ok($$ select public.tendencia_lab_paciente(1) $$, '42501', null, 'técnico de otra área no lee la tendencia');
select pg_temp.como(2);
select throws_ok($$ select public.resultados_previos(pg_temp.id('C')) $$, 'P0001', null, 'recepción no lee previos de un estudio sin firmar');
select is(
  public.resultados_previos(pg_temp.id('B')) -> 'parametros' -> 'GLU' -> 0 ->> 'valor', '150',
  'recepción lee previos de un estudio firmado');
select pg_temp.como(1);
select is(
  public.resultados_previos(pg_temp.id('C')) -> 'parametros' -> 'GLU' -> 0 ->> 'valor', '120', 'admin lee previos');
reset role;
set local role anon;
select throws_ok($$ select public.resultados_previos(1) $$, '42501', null, 'anon no ejecuta resultados_previos');

select * from finish();
rollback;
