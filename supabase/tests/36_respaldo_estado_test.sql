-- pgTAP — TITA-251: aviso de respaldo (public.estado_respaldo + rol respaldo_registro).
-- Cubre: no aplica en la nube, roles (admin y dueño sí; recepción, técnico y anon no),
-- estados OK / ATRASADO / FALLO (diario 26 h, semanal 8 días) y el permiso mínimo del rol del script.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(20);

select is(
  (select prosecdef and provolatile = 'v' from pg_proc where oid = 'public.estado_respaldo()'::regprocedure),
  true, 'estado_respaldo es SECURITY DEFINER y VOLATILE');
select ok(
  not has_function_privilege('anon', 'public.estado_respaldo()', 'execute')
  and has_function_privilege('authenticated', 'public.estado_respaldo()', 'execute'),
  'estado_respaldo: solo authenticated');
select ok(
  not has_table_privilege('authenticated', 'public.respaldo_ejecucion', 'select')
  and not has_table_privilege('anon', 'public.respaldo_ejecucion', 'select'),
  'la tabla de corridas no se lee directamente desde la API');

insert into auth.users (id, email) values
  ('00000000-0000-4000-d251-000000000001', 'admin.t251@ejemplo.test'),
  ('00000000-0000-4000-d251-000000000002', 'dueno.t251@ejemplo.test'),
  ('00000000-0000-4000-d251-000000000003', 'recepcion.t251@ejemplo.test'),
  ('00000000-0000-4000-d251-000000000004', 'tecnico.t251@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area) values
  ('00000000-0000-4000-d251-000000000001', 'Admin T251 Prueba', 'admin', null),
  ('00000000-0000-4000-d251-000000000002', 'Dueño T251 Prueba', 'dueno', null),
  ('00000000-0000-4000-d251-000000000003', 'Recepción T251 Prueba', 'recepcion', null),
  ('00000000-0000-4000-d251-000000000004', 'Técnico T251 Prueba', 'tecnico', 'ECO');

create function pg_temp.como(p_uid text) returns void language sql
as $$ select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p_uid), true) $$;
grant execute on function pg_temp.como(text) to authenticated;

-- 1. En la nube (sin marca de instalación local): no aplica.
set local role authenticated;
select pg_temp.como('00000000-0000-4000-d251-000000000001');
select is(public.estado_respaldo(), '{"aplica": false, "estado": "NO_APLICA"}'::jsonb, 'nube: No aplica (admin)');
select pg_temp.como('00000000-0000-4000-d251-000000000002');
select is(public.estado_respaldo() ->> 'estado', 'NO_APLICA', 'nube: No aplica (dueño)');
reset role;

-- 2. Instalación local sin ninguna corrida: ATRASADO.
insert into app.instalacion_respaldo (local) values (true);
set local role authenticated;
select pg_temp.como('00000000-0000-4000-d251-000000000001');
select is(public.estado_respaldo() ->> 'estado', 'ATRASADO', 'local sin corridas: ámbar');

-- 3. Roles.
select pg_temp.como('00000000-0000-4000-d251-000000000002');
select lives_ok($$ select public.estado_respaldo() $$, 'el dueño ve el estado');
select pg_temp.como('00000000-0000-4000-d251-000000000003');
select throws_ok($$ select public.estado_respaldo() $$, '42501', null, 'recepción no lo ve');
select pg_temp.como('00000000-0000-4000-d251-000000000004');
select throws_ok($$ select public.estado_respaldo() $$, '42501', null, 'técnico no lo ve');
reset role;
set local role anon;
select throws_ok($$ select public.estado_respaldo() $$, '42501', null, 'anon no lo ve');
reset role;

-- 4. El rol del script solo inserta y cierra corridas (bajo ese rol no se ven las
--    funciones de pgTAP: los bloques DO fallan la prueba si algo prohibido se permite).
set local role respaldo_registro;
insert into public.respaldo_ejecucion (tipo) values ('diario');
update public.respaldo_ejecucion set resultado = 'OK', fin = now(), tamano_bytes = 1234, detalle = 'prueba'
 where resultado = 'EN_CURSO';
do $$ begin
  begin delete from public.respaldo_ejecucion; raise exception 'el script pudo borrar corridas';
  exception when insufficient_privilege then null; end;
  begin perform nombre from public.perfil_usuario; raise exception 'el script pudo leer otras tablas';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
select is((select resultado || ':' || tamano_bytes from public.respaldo_ejecucion), 'OK:1234', 'el script abre y cierra una corrida');
select pass('el script no borra corridas ni lee otras tablas');

-- 5. Diario OK reciente, pero falta el semanal: ATRASADO (solo el semanal).
select pg_temp.como('00000000-0000-4000-d251-000000000001');
set local role authenticated;
select is(public.estado_respaldo() #>> '{diario,estado}', 'OK', 'diario reciente OK');
select is(public.estado_respaldo() #>> '{semanal,estado}', 'ATRASADO', 'semanal sin corridas: ámbar');
reset role;

-- 6. Ambos OK recientes → OK.
insert into public.respaldo_ejecucion (tipo, inicio, fin, resultado, tamano_bytes)
  values ('semanal', now() - interval '1 day', now() - interval '1 day', 'OK', 999);
set local role authenticated;
select is(public.estado_respaldo() ->> 'estado', 'OK', 'todo al día: sin aviso');
reset role;

-- 7. Diario OK de hace 27 h → ATRASADO; hace 25 h → OK.
update public.respaldo_ejecucion set inicio = now() - interval '27 hours', fin = now() - interval '27 hours' where tipo = 'diario';
set local role authenticated;
select is(public.estado_respaldo() #>> '{diario,estado}', 'ATRASADO', 'diario de hace 27 h: ámbar');
reset role;
update public.respaldo_ejecucion set inicio = now() - interval '25 hours', fin = now() - interval '25 hours' where tipo = 'diario';
set local role authenticated;
select is(public.estado_respaldo() #>> '{diario,estado}', 'OK', 'diario de hace 25 h: sin aviso');
reset role;

-- 8. Un fallo posterior → FALLO (rojo), aunque haya un OK reciente.
insert into public.respaldo_ejecucion (tipo, inicio, fin, resultado, detalle)
  values ('diario', now() - interval '1 hour', now() - interval '1 hour', 'FALLO', 'disco lleno');
set local role authenticated;
select is(public.estado_respaldo() ->> 'estado', 'FALLO', 'el último fallo: rojo');
select is(public.estado_respaldo() #>> '{diario,detalle}', 'disco lleno', 'trae el detalle del fallo');
reset role;

-- 9. Un OK posterior al fallo lo limpia; una corrida EN_CURSO no cuenta.
insert into public.respaldo_ejecucion (tipo, inicio, fin, resultado)
  values ('diario', now() - interval '10 minutes', now() - interval '5 minutes', 'OK');
insert into public.respaldo_ejecucion (tipo) values ('diario');
set local role authenticated;
select is(public.estado_respaldo() ->> 'estado', 'OK', 'un OK nuevo limpia el fallo; EN_CURSO no cuenta');
reset role;

select * from finish();
rollback;
