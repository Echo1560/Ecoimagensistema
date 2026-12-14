-- Reversión manual de 20261213090000_estado_resultados.sql (solo desarrollo).
-- Uso: psql "$DB_URL" -f supabase/rollbacks/20261213090000_estado_resultados.down.sql
-- y luego borrar la fila de supabase_migrations.schema_migrations con version = '20261213090000'.
-- Ojo: se pierde el historial de costos de insumos. Sus filas en audit_log no
-- se borran (es inmutable).
begin;

drop function if exists public.costo_consumo(date, date);
drop function if exists public.estado_resultados(date, date);
drop function if exists public.registrar_costo_insumo(bigint, numeric, date, text);

drop function if exists app.costo_insumo_vigente(bigint, date);
drop function if exists app.inicio_jornada(date);
drop function if exists app.exigir_rango_fechas(date, date);

drop index if exists public.movimiento_inventario_consumo_created_at_idx;
drop index if exists public.devolucion_created_at_idx;
drop index if exists public.pago_created_at_idx;

-- La tabla tiene costo_insumo_sin_truncate/_sin_delete, pero DROP TABLE no los dispara.
drop table if exists public.costo_insumo;

commit;
