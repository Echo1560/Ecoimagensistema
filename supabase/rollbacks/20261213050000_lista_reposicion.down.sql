-- Reversión manual de 20261213050000_lista_reposicion.sql (solo desarrollo).
-- Uso: psql "$DB_URL" -f supabase/rollbacks/20261213050000_lista_reposicion.down.sql
-- y luego borrar la fila de supabase_migrations.schema_migrations con version = '20261213050000'.
-- Ojo: se pierde la lista de reposición. Sus filas en audit_log no se borran
-- (es inmutable).
begin;

drop function if exists public.revisar_lista_reposicion();
drop function if exists public.marcar_reposicion_pedida(bigint);
drop view if exists public.v_lista_reposicion;
drop trigger if exists insumo_reposicion on public.insumo;
drop trigger if exists movimiento_inventario_reposicion on public.movimiento_inventario;
drop table if exists public.lista_reposicion;
drop function if exists app.tg_insumo_reposicion();
drop function if exists app.tg_movimiento_inventario_reposicion();
drop function if exists app.revisar_reposicion_insumo(bigint, bigint);
drop function if exists app.stock_utilizable_insumo(bigint);
drop function if exists app.tg_lista_reposicion_proteger();

commit;
