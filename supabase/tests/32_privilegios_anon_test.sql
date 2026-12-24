-- pgTAP — TITA-218 (H-1 de TITA-180): privilegios mínimos en public.
-- Recorre el catálogo y falla si un objeto nuevo queda abierto por los
-- privilegios por defecto de Supabase.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(8);

select is(
  (select count(*) from information_schema.role_table_grants
   where grantee = 'anon' and table_schema = 'public'),
  0::bigint, 'anon no tiene privilegios sobre tablas ni vistas de public');

select is(
  (select count(*) from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f')
     and (has_table_privilege('anon', c.oid, 'select, insert, update, delete, truncate, references, trigger')
       or has_any_column_privilege('anon', c.oid, 'select, insert, update, references'))),
  0::bigint, 'anon no tiene ningún privilegio (ni de columna) sobre tablas, vistas o vistas materializadas');

select is(
  (select count(*) from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind = 'S'
     and case when c.relkind = 'S' then has_sequence_privilege('anon', c.oid, 'usage, select, update') end),
  0::bigint, 'anon no tiene privilegios sobre secuencias de public');

select is(
  (select count(*) from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind = 'S'
     and case when c.relkind = 'S' then has_sequence_privilege('authenticated', c.oid, 'update') end),
  0::bigint, 'authenticated no puede hacer setval en secuencias de public');

select is(
  (select array_agg(p.proname::text order by p.proname) from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and has_function_privilege('anon', p.oid, 'execute')),
  array['abrir_enlace_resultado', 'datos_centro', 'descargar_resultado', 'estado_enlace_resultado'],
  'anon solo ejecuta las tres funciones del enlace seguro de resultados y el membrete del centro');

select is(
  (select count(*) from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('v', 'm')
     and (has_table_privilege('authenticated', c.oid, 'insert, update, delete, truncate, references, trigger')
       or not has_table_privilege('authenticated', c.oid, 'select'))),
  0::bigint, 'authenticated solo tiene SELECT en las vistas de public');

select is(
  (select count(*) from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.proname = 'crear_enlace_resultado'
     and has_function_privilege('authenticated', p.oid, 'execute')
     and not has_function_privilege('anon', p.oid, 'execute')),
  1::bigint, 'authenticated sigue ejecutando RPC protegidas y anon no');

-- Los objetos nuevos no nacen abiertos
create table public.zz_tita218_t (id bigint generated always as identity primary key);
create view public.zz_tita218_v as select 1 as x;
select is(
  (select has_table_privilege('anon', 'public.zz_tita218_t', 'select')
       or has_table_privilege('anon', 'public.zz_tita218_v', 'select')
       or has_sequence_privilege('anon', 'public.zz_tita218_t_id_seq', 'usage')),
  false, 'tabla, vista y secuencia nuevas no nacen abiertas para anon');

select * from finish();
rollback;
