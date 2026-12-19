-- Reversión manual de 20261219060000_revocar_privilegios_anon.sql (solo desarrollo).
-- Uso: psql "$DB_URL" -f supabase/rollbacks/20261219060000_revocar_privilegios_anon.down.sql
-- y luego borrar la fila de supabase_migrations.schema_migrations con version = '20261219060000'.
-- Vuelve a los privilegios por defecto de Supabase (más abiertos): solo para depurar.
begin;

alter default privileges for role postgres in schema public grant all on tables to anon;
alter default privileges for role postgres in schema public grant all on sequences to anon;
alter default privileges for role postgres in schema public grant all on functions to anon;

grant all on all sequences in schema public to anon, authenticated;
grant all on public.v_lote_semaforo, public.v_stock_insumo, public.v_consumo_estudio,
  public.v_faltante_consumo, public.v_lista_reposicion to anon, authenticated;
grant execute on all functions in schema public to public, anon;

commit;
