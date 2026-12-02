-- Reversión manual de 20261202180000_caja_pagos_recibo.sql.
-- Uso (solo desarrollo): psql "$DB_URL" -f supabase/rollbacks/20261202180000_caja_pagos_recibo.down.sql
-- y luego borrar la fila de supabase_migrations.schema_migrations con version = '20261202180000'.
-- Los triggers *_sin_delete / *_sin_truncate impiden borrar filas, pero no
-- impiden DROP TABLE (el trigger se va con la tabla). Las órdenes que quedaron
-- PAGADO o con descuento conservan esos valores.
begin;

drop function if exists public.registrar_pagos(bigint, jsonb);
drop function if exists public.aplicar_descuento(bigint, numeric, text);
drop function if exists public.caja_actual();
drop function if exists public.abrir_caja(numeric);
drop function if exists app.emitir_comprobante(bigint, bigint);
drop function if exists app.comprobante_interno(public.recibo);
drop function if exists app.proveedor_fiscal();
drop function if exists app.monto_valido(numeric);
drop function if exists app.sesion_caja_abierta();
drop table if exists public.recibo;
drop table if exists public.pago;
drop table if exists public.sesion_caja;

-- El contador de recibos se elimina sin pasar por el trigger de borrado.
alter table app.contador disable trigger user;
delete from app.contador where clave = 'recibo';
alter table app.contador enable trigger user;

commit;
