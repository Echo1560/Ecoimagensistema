-- pgTAP — TITA-257: exportar el reporte por médico. Solo admin y dueño; queda en la bitácora.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(7);

insert into auth.users (id, email) values
  ('00000000-0000-4000-f257-000000000001', 'admin.t257@ejemplo.test'),
  ('00000000-0000-4000-f257-000000000002', 'recepcion.t257@ejemplo.test'),
  ('00000000-0000-4000-f257-000000000003', 'tecnico.t257@ejemplo.test'),
  ('00000000-0000-4000-f257-000000000004', 'dueno.t257@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area) values
  ('00000000-0000-4000-f257-000000000001', 'Admin T257 Prueba', 'admin', null),
  ('00000000-0000-4000-f257-000000000002', 'Recepción T257 Prueba', 'recepcion', null),
  ('00000000-0000-4000-f257-000000000003', 'Técnico T257 Prueba', 'tecnico', 'LAB'),
  ('00000000-0000-4000-f257-000000000004', 'Dueño T257 Prueba', 'dueno', null);

create function pg_temp.como(p_uid text) returns void language sql
as $$ select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p_uid), true) $$;

set local role authenticated;

select pg_temp.como('00000000-0000-4000-f257-000000000002');
select throws_ok($$ select public.registrar_exportacion('MEDICOS', date '2026-12-01', date '2026-12-15') $$,
  '42501', null, 'recepción no exporta el reporte por médico');
select pg_temp.como('00000000-0000-4000-f257-000000000003');
select throws_ok($$ select public.registrar_exportacion('MEDICOS', date '2026-12-01', date '2026-12-15') $$,
  '42501', null, 'técnico no exporta el reporte por médico');

select pg_temp.como('00000000-0000-4000-f257-000000000004');
select lives_ok($$ select public.registrar_exportacion('MEDICOS', date '2026-12-01', date '2026-12-15') $$,
  'el dueño exporta el reporte por médico');

select pg_temp.como('00000000-0000-4000-f257-000000000001');
select lives_ok($$ select public.registrar_exportacion('MEDICOS', date '2026-12-02', date '2026-12-16') $$,
  'el admin exporta el reporte por médico');
select throws_ok($$ select public.registrar_exportacion('MEDICOS', date '2026-12-10', date '2026-12-01') $$,
  '22023', null, 'rango invertido');
select is(
  (select array_agg(usuario_id::text || ':' || desde::text || ':' || hasta::text order by id)
   from public.exportacion_reporte where reporte = 'MEDICOS'),
  array['00000000-0000-4000-f257-000000000004:2026-12-01:2026-12-15',
        '00000000-0000-4000-f257-000000000001:2026-12-02:2026-12-16'],
  'las exportaciones del reporte por médico quedan en la bitácora'
);
select throws_ok($$ select public.registrar_exportacion('OTRO') $$, '22023', null, 'reporte desconocido sigue rechazado');

select * from finish();
rollback;
