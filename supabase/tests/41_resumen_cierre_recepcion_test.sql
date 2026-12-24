-- pgTAP — TITA-284: el resumen diario se genera aunque quien cierre la última
-- caja sea Recepción (o corra el respaldo de pg_cron, sin usuario), sin darle
-- acceso a las cifras del negocio.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(10);

select is_empty(
  $$ select r from unnest(array['public', 'anon', 'authenticated']) r
     join pg_proc p on p.proname = 'estado_resultados_calculo' and p.pronamespace = 'app'::regnamespace
     where has_function_privilege(r, p.oid, 'execute') $$,
  'el cálculo interno no se puede ejecutar desde la API');

insert into auth.users (id, email) values
  ('00000000-0000-4000-d284-000000000003', 'recepcion.t284@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol) values
  ('00000000-0000-4000-d284-000000000003', 'Recepción T284 Prueba', 'recepcion');
create function pg_temp.como_recepcion() returns void language sql
as $$ select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-d284-000000000003","role":"authenticated"}', true) $$;

-- Que la caja de la prueba sea la última abierta (la transacción se revierte).
update public.sesion_caja set estado = 'CERRADA', cerrada_at = coalesce(cerrada_at, now())
 where estado in ('ABIERTA', 'REABIERTA') and jornada = app.hoy();

set local role authenticated;
select pg_temp.como_recepcion();
create temp table t_caja on commit drop as select public.abrir_caja(10.00) as r;
select lives_ok(
  $$ select public.cerrar_caja((select (r ->> 'sesion_id')::bigint from t_caja), '[]', 'Cierre de prueba T284') $$,
  'recepción cierra la última caja');
reset role;
select is((select row(version, origen)::text from public.resumen_diario where fecha = app.hoy()),
  '(1,CIERRE_CAJA)', 'el cierre de recepción genera el resumen de la jornada');

set local role authenticated;
select pg_temp.como_recepcion();
select throws_ok($$ select public.estado_resultados(app.hoy(), app.hoy()) $$, '42501', null,
  'recepción no lee el estado de resultados');
select throws_ok($$ select public.panel_negocio(app.hoy(), app.hoy()) $$, '42501', null,
  'recepción no lee el panel del negocio');
select throws_ok($$ select public.resumen_diario(app.hoy()) $$, '42501', null,
  'recepción no lee el resumen diario');
select throws_ok($$ select app.estado_resultados_calculo(app.hoy(), app.hoy()) $$, '42501', null,
  'recepción no ejecuta el cálculo interno');
select is((select count(*)::int from public.resumen_diario), 0, 'RLS: recepción no ve filas del resumen');
reset role;

-- Respaldo programado: pg_cron no tiene usuario autenticado.
select set_config('request.jwt.claims', '', true);
update public.config_resumen_diario set hora = time '00:00';
select lives_ok($$ select app.resumen_diario_programado() $$, 'el respaldo funciona sin usuario');
select ok((select programado_at is not null from public.resumen_diario where fecha = app.hoy()),
  'y revisa el resumen de la jornada');

select * from finish();
rollback;
