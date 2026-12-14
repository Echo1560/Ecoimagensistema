-- Reversión manual de 20261213070000_egresos_ingresos.sql (solo desarrollo).
-- Uso: psql "$DB_URL" -f supabase/rollbacks/20261213070000_egresos_ingresos.down.sql
-- y luego borrar la fila de supabase_migrations.schema_migrations con version = '20261213070000'.
-- Ojo: se pierden los egresos e ingresos extraordinarios. Sus filas en
-- audit_log no se borran (es inmutable). Los cierres ya guardados conservan
-- sus egresos_efectivo / ingresos_efectivo congelados.
begin;

drop function if exists public.anular_ingreso_extraordinario(bigint, text);
drop function if exists public.registrar_ingreso_extraordinario(text, numeric, text, date, text);
drop function if exists public.anular_egreso(bigint, text);
drop function if exists public.registrar_egreso(text, text, numeric, text, date, bigint, text, text);

drop function if exists app.ingreso_extraordinario_json(public.ingreso_extraordinario);
drop function if exists app.egreso_json(public.egreso);

-- Las tablas tienen <tabla>_sin_truncate/_sin_delete, pero DROP TABLE no los dispara.
drop table if exists public.ingreso_extraordinario;
drop table if exists public.egreso;

drop function if exists app.sesion_movimiento_editable(bigint);
drop function if exists app.fecha_movimiento_valida(date);
drop function if exists app.concepto_valido(text);
drop function if exists app.exigir_monto_positivo(numeric);
drop function if exists app.motivo_anulacion_valido(text);
drop function if exists app.texto_normalizado(text);

-- Stubs de M2-01.
create or replace function app.egresos_efectivo_sesion(p_sesion_id bigint)
returns numeric language sql stable set search_path = ''
as $$ select 0::numeric(12,2) $$;
create or replace function app.ingresos_efectivo_sesion(p_sesion_id bigint)
returns numeric language sql stable set search_path = ''
as $$ select 0::numeric(12,2) $$;
revoke execute on function app.egresos_efectivo_sesion(bigint), app.ingresos_efectivo_sesion(bigint)
from public, anon, authenticated;

-- Trigger de M2-01 (solo INSERT/UPDATE).
create or replace function app.tg_bloquear_sesion_cerrada()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.sesion_caja s
    where s.estado = 'CERRADA'
      and (s.id = new.sesion_id or (tg_op = 'UPDATE' and s.id = old.sesion_id))
  ) then
    raise exception using errcode = 'P0001', hint = 'CAJA_CERRADA',
      message = 'La caja de esta sesión ya se cerró. Pida al administrador que la reabra.',
      detail = format('%s en %I.%I', tg_op, tg_table_schema, tg_table_name);
  end if;
  return new;
end;
$$;
revoke execute on function app.tg_bloquear_sesion_cerrada() from public, anon, authenticated;

commit;
