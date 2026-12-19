-- TITA-218 (hallazgo H-1 de TITA-180): defensa en profundidad de privilegios.
--
-- Supabase da por defecto (pg_default_acl) TODO a anon y authenticated sobre
-- tablas, vistas, secuencias y funciones nuevas de public. Las tablas y RPC del
-- proyecto lo revocan una por una; aquí se cierran los objetos que quedaron con
-- los privilegios por defecto y se evita que los próximos nazcan abiertos:
--   * vistas: solo SELECT para authenticated; nada para anon;
--   * secuencias: nada para anon; authenticated solo USAGE (sin setval);
--   * funciones de public: anon solo ejecuta las tres del enlace seguro de
--     resultados; authenticated conserva lo que ya podía ejecutar;
--   * privilegios por defecto del rol postgres en public: tablas y secuencias nuevas
--     sin anon (las funciones nuevas las vigila el test, ver al final).
-- Las columnas identity no necesitan USAGE para insertar; el USAGE a
-- authenticated se deja por si una secuencia serial futura lo requiere.
-- (net.http_* no se toca aquí: lo concede supabase_admin; ver deploy/local.)
--
-- Reversión: supabase/rollbacks/20261219060000_revocar_privilegios_anon.down.sql

-- Vistas
revoke all on public.v_lote_semaforo, public.v_stock_insumo, public.v_consumo_estudio,
  public.v_faltante_consumo, public.v_lista_reposicion from anon, authenticated;
grant select on public.v_lote_semaforo, public.v_stock_insumo, public.v_consumo_estudio,
  public.v_faltante_consumo, public.v_lista_reposicion to authenticated;

-- Secuencias
revoke all on all sequences in schema public from anon, authenticated;
grant usage on all sequences in schema public to authenticated;

-- Funciones: conservar lo que authenticated ya ejecuta (puede venir de PUBLIC)
do $$
declare
  f record;
begin
  create temp table _fn_auth on commit drop as
    select p.oid::regprocedure as fn
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.prokind in ('f', 'p')
      and has_function_privilege('authenticated', p.oid, 'execute');

  execute 'revoke execute on all functions in schema public from public, anon';

  for f in select fn from _fn_auth loop
    execute format('grant execute on function %s to authenticated', f.fn);
  end loop;
end $$;

grant execute on function public.abrir_enlace_resultado(text, date) to anon;
grant execute on function public.estado_enlace_resultado(text) to anon;
grant execute on function public.descargar_resultado(text, date, bigint, bigint) to anon;

-- Lo que se cree después no nace abierto para anon
alter default privileges for role postgres in schema public revoke all on tables from anon;
alter default privileges for role postgres in schema public revoke all on sequences from anon;
alter default privileges for role postgres in schema public revoke all on functions from anon;
-- Limitación: el EXECUTE a PUBLIC de las funciones nuevas viene del valor global de
-- PostgreSQL (los privilegios por defecto de un schema solo suman). Quitarlo con
-- "alter default privileges for role postgres revoke execute on functions from public"
-- rompería también funciones auxiliares de los tests (pg_temp) y de otros schemas,
-- así que no se hace: la guardia es el test pgTAP 32_privilegios_anon_test.sql, que
-- falla si anon puede ejecutar cualquier función de public fuera de las tres permitidas.
