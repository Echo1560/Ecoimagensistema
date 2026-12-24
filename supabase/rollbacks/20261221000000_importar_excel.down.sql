-- Reversión manual de 20261221000000_importar_excel.sql (TITA-249, solo desarrollo).
-- Uso: psql "$DB_URL" -f supabase/rollbacks/20261221000000_importar_excel.down.sql
-- y luego borrar la fila de supabase_migrations.schema_migrations con version = '20261221000000'.
-- Ojo: falla si ya hay movimientos INVENTARIO_INICIAL o lotes sin proveedor
-- (el kardex no se borra). audit_log no se borra (es inmutable).
begin;

drop function if exists public.importar_excel(text, jsonb, boolean, text);
drop function if exists app.importar_stock_inicial(jsonb, bigint);
drop function if exists app.importar_insumos(jsonb);
drop function if exists app.importar_servicios(jsonb);
drop function if exists app.imp_area(text);
drop function if exists app.imp_resultado(integer, text, text, text[]);
drop function if exists app.imp_fila(jsonb, bigint);
drop function if exists app.imp_clave_texto(text);
drop function if exists app.imp_fecha(text);
drop function if exists app.imp_si_no(text);
drop function if exists app.imp_numero(text);
drop function if exists app.imp_txt(jsonb, text);

drop table if exists public.importacion;

alter table public.lote alter column proveedor_id set not null;

alter table public.movimiento_inventario
  drop constraint movimiento_inventario_signo,
  add constraint movimiento_inventario_signo check (
    (tipo in ('ENTRADA', 'REVERSION') and cantidad > 0)
    or (tipo in ('CONSUMO', 'MERMA', 'SALIDA_MANUAL') and cantidad < 0)
    or (tipo = 'AJUSTE' and cantidad <> 0)
  ),
  drop constraint movimiento_inventario_tipo_valido,
  add constraint movimiento_inventario_tipo_valido check (
    tipo in ('ENTRADA', 'CONSUMO', 'REVERSION', 'MERMA', 'AJUSTE', 'SALIDA_MANUAL'));
comment on column public.movimiento_inventario.tipo is null;

commit;
