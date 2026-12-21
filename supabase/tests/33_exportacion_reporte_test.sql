-- pgTAP — TITA-248: bitácora de exportaciones a Excel. Cada reporte exige el
-- mismo rol que su pantalla, la bitácora es solo-agregar y solo el admin la lee.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(17);

select has_table('public', 'exportacion_reporte', 'existe exportacion_reporte');
select ok((select relrowsecurity from pg_class where oid = 'public.exportacion_reporte'::regclass), 'tiene RLS');
select is_empty(
  $$ select p from unnest(array['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) p
     where has_table_privilege('authenticated', 'public.exportacion_reporte', p)
        or has_table_privilege('anon', 'public.exportacion_reporte', p) $$,
  'authenticated y anon no escriben la bitácora directamente'
);
select ok(
  exists (select 1 from pg_trigger where tgname = 'exportacion_reporte_auditar')
  and exists (select 1 from pg_trigger where tgname = 'exportacion_reporte_sin_delete')
  and exists (select 1 from pg_trigger where tgname = 'exportacion_reporte_sin_update'),
  'auditada, sin DELETE y sin UPDATE'
);
select is(
  (select prosecdef and provolatile = 'v' from pg_proc
   where oid = 'public.registrar_exportacion(text, date, date, text)'::regprocedure),
  true, 'registrar_exportacion es SECURITY DEFINER y VOLATILE'
);
select ok(
  not has_function_privilege('anon', 'public.registrar_exportacion(text,date,date,text)', 'execute')
  and has_function_privilege('authenticated', 'public.registrar_exportacion(text,date,date,text)', 'execute'),
  'solo authenticated ejecuta registrar_exportacion'
);

insert into auth.users (id, email) values
  ('00000000-0000-4000-f248-000000000001', 'admin.t248@ejemplo.test'),
  ('00000000-0000-4000-f248-000000000002', 'recepcion.t248@ejemplo.test'),
  ('00000000-0000-4000-f248-000000000003', 'tecnico.t248@ejemplo.test'),
  ('00000000-0000-4000-f248-000000000004', 'dueno.t248@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area) values
  ('00000000-0000-4000-f248-000000000001', 'Admin T248 Prueba', 'admin', null),
  ('00000000-0000-4000-f248-000000000002', 'Recepción T248 Prueba', 'recepcion', null),
  ('00000000-0000-4000-f248-000000000003', 'Técnico T248 Prueba', 'tecnico', 'LAB'),
  ('00000000-0000-4000-f248-000000000004', 'Dueño T248 Prueba', 'dueno', null);

create function pg_temp.como(p_uid text) returns void language sql
as $$ select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p_uid), true) $$;

set local role authenticated;

select pg_temp.como('00000000-0000-4000-f248-000000000002');
select lives_ok($$ select public.registrar_exportacion('CAJA', date '2026-12-01', date '2026-12-15') $$,
  'recepción exporta caja');
select lives_ok($$ select public.registrar_exportacion('EGRESOS', date '2026-12-01', date '2026-12-15') $$,
  'recepción exporta egresos');
select throws_ok($$ select public.registrar_exportacion('ESTADO_RESULTADOS', date '2026-12-01', date '2026-12-15') $$,
  '42501', null, 'recepción no exporta el estado de resultados');
select throws_ok($$ select public.registrar_exportacion('KARDEX') $$,
  '42501', null, 'recepción no exporta el kardex');

select pg_temp.como('00000000-0000-4000-f248-000000000003');
select lives_ok($$ select public.registrar_exportacion('KARDEX', null, null, 'Insumo de prueba') $$,
  'técnico exporta el kardex');
select throws_ok($$ select public.registrar_exportacion('CAJA') $$,
  '42501', null, 'técnico no exporta caja');
select is((select count(*) from public.exportacion_reporte), 0::bigint, 'el técnico no lee la bitácora');

select pg_temp.como('00000000-0000-4000-f248-000000000004');
select lives_ok($$ select public.registrar_exportacion('PANEL', date '2026-12-01', date '2026-12-15') $$,
  'el dueño exporta el panel');

select pg_temp.como('00000000-0000-4000-f248-000000000001');
select throws_ok($$ select public.registrar_exportacion('OTRO') $$, '22023', null, 'reporte desconocido');
select throws_ok($$ select public.registrar_exportacion('CAJA', date '2026-12-10', date '2026-12-01') $$,
  '22023', null, 'rango invertido');
select is(
  (select array_agg(reporte || ':' || usuario_id::text order by id) from public.exportacion_reporte),
  array['CAJA:00000000-0000-4000-f248-000000000002', 'EGRESOS:00000000-0000-4000-f248-000000000002',
        'KARDEX:00000000-0000-4000-f248-000000000003', 'PANEL:00000000-0000-4000-f248-000000000004'],
  'el admin ve quién exportó qué'
);

select * from finish();
rollback;
