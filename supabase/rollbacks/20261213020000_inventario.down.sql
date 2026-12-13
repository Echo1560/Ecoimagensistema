-- Reversión manual de 20261213020000_inventario.sql (solo desarrollo).
-- Uso: psql "$DB_URL" -f supabase/rollbacks/20261213020000_inventario.down.sql
-- y luego borrar la fila de supabase_migrations.schema_migrations con version = '20261213020000'.
-- Ojo: se pierden insumos, proveedores, lotes y el kardex. Sus filas en
-- audit_log no se borran (es inmutable).
begin;

drop view if exists public.v_stock_insumo;
drop view if exists public.v_lote_semaforo;
drop function if exists public.salida_manual(bigint, numeric, text, text);
drop function if exists public.ingresar_lote(bigint, bigint, numeric, text, date, text);
drop table if exists public.movimiento_inventario;
drop table if exists public.lote;
drop table if exists public.insumo;
drop table if exists public.proveedor;
drop function if exists app.cantidad_valida(numeric);
drop function if exists app.icono_semaforo(text);
drop function if exists app.semaforo_lote(date, date);
drop function if exists app.tg_insumo_validar();
drop function if exists app.tg_lote_proteger();
drop function if exists app.tg_movimiento_inventario_aplicar();

commit;
