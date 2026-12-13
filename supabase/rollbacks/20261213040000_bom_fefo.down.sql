-- Reversión manual de 20261213040000_bom_fefo.sql (solo desarrollo).
-- Uso: psql "$DB_URL" -f supabase/rollbacks/20261213040000_bom_fefo.down.sql
-- y luego borrar la fila de supabase_migrations.schema_migrations con version = '20261213040000'.
-- Ojo: se pierden recetas, autorizaciones de lotes rojos y faltantes. Los
-- movimientos CONSUMO/REVERSION/MERMA ya registrados quedan en el kardex (y el
-- stock de los lotes no se toca). Sus filas en audit_log no se borran.
begin;

drop view if exists public.v_faltante_consumo;
drop view if exists public.v_consumo_estudio;
drop function if exists public.resolver_faltante(bigint, text);
drop function if exists public.autorizar_lote_rojo(bigint, text);
drop function if exists public.anular_orden(bigint, text, jsonb);
drop trigger if exists estudio_consumir_bom on public.estudio;
drop function if exists app.tg_estudio_consumir_bom();
drop function if exists app.revertir_consumo_orden(bigint, jsonb, text);
drop function if exists app.consumir_bom(bigint, date);
drop table if exists public.faltante_consumo;
drop table if exists public.autorizacion_lote_rojo;
drop table if exists public.receta_servicio;
drop function if exists app.lote_consumible(bigint, date, boolean, date);
drop function if exists app.tg_faltante_consumo_proteger();
drop function if exists app.tg_receta_servicio_validar();

-- anular_orden(bigint, text) como en 20261203010000_cierre_caja.sql.
create or replace function public.anular_orden(p_orden_id bigint, p_motivo text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_motivo     text := nullif(btrim(regexp_replace(p_motivo, '\s+', ' ', 'g')), '');
  v_es_admin   boolean;
  v_sesion_id  bigint;
  v_orden      public.orden;
  v_recibo     public.recibo;
  v_ahora      timestamptz := now();
  v_actor      uuid := app.actor_actual();
  v_devueltas  jsonb;
begin
  -- Recepción y admin. Un técnico (de cualquier área) no anula.
  perform app.exigir_rol('admin', 'recepcion');
  v_es_admin := app.es_admin();

  if v_motivo is null then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Indique el motivo de la anulación.';
  end if;
  if length(v_motivo) > 300 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El motivo de la anulación puede tener hasta 300 caracteres.';
  end if;

  -- Orden de bloqueo (igual que registrar_pagos): sesión de caja (compartido)
  -- → orden → estudios. Recepción siempre necesita su caja abierta; el admin
  -- solo si hay pagos que devolver (se comprueba tras bloquear la orden).
  if v_es_admin then
    select s.id into v_sesion_id
    from public.sesion_caja s
    where s.cajero_id = auth.uid()
      and s.jornada = app.hoy()
      and s.estado in ('ABIERTA', 'REABIERTA')
    for share;
  else
    v_sesion_id := app.sesion_caja_abierta();
  end if;

  select o.* into v_orden from public.orden o where o.id = p_orden_id for update;
  if v_orden.id is null then
    raise exception using errcode = 'P0002', hint = 'NO_ENCONTRADO',
      message = 'No se encontró la orden.';
  end if;
  if v_orden.estado_pago = 'ANULADO' then
    raise exception using errcode = 'P0001', hint = 'ORDEN_ANULADA',
      message = 'La orden está anulada.';
  end if;

  -- [M2-01] Recepción: solo órdenes del día (jornada de Ecuador).
  if not v_es_admin and v_orden.fecha <> app.hoy() then
    raise exception using errcode = 'P0001', hint = 'ANULACION_SOLO_ADMIN',
      message = 'Solo el administrador puede anular órdenes de días anteriores.';
  end if;

  -- [M2-01] Recepción: nada cobrado en una caja cerrada o de otro día. Primero
  -- el bloqueo compartido de esas sesiones (no se cierran a mitad de la
  -- anulación; si un cierre está en curso, espera a que termine) y después la
  -- comprobación, que en READ COMMITTED ya ve el estado final.
  perform 1 from public.sesion_caja s
  where s.id in (select p.sesion_id from public.pago p
                 where p.orden_id = p_orden_id and p.anulado_at is null)
  order by s.id
  for share;
  if not v_es_admin and exists (
    select 1
    from public.sesion_caja s
    where s.id in (select p.sesion_id from public.pago p
                   where p.orden_id = p_orden_id and p.anulado_at is null)
      and (s.estado = 'CERRADA' or s.jornada <> app.hoy())
  ) then
    raise exception using errcode = 'P0001', hint = 'CAJA_CERRADA',
      message = 'No se puede anular: el cobro de esta orden está en una caja ya cerrada. Pida al administrador que la anule.';
  end if;

  -- Bloquea los estudios: un técnico no puede iniciar uno a mitad de la anulación.
  perform 1 from public.estudio e where e.orden_id = p_orden_id order by e.id for update;
  if not v_es_admin and exists (
    select 1 from public.estudio e
    where e.orden_id = p_orden_id and e.estado not in ('PENDIENTE', 'ANULADO')
  ) then
    raise exception using errcode = 'P0001', hint = 'ESTUDIO_INICIADO',
      message = 'No se puede anular: la orden tiene estudios en proceso o terminados. Pida al administrador que la anule.';
  end if;

  if v_sesion_id is null and exists (
    select 1 from public.pago p where p.orden_id = p_orden_id and p.anulado_at is null
  ) then
    raise exception using errcode = 'P0001', hint = 'CAJA_NO_ABIERTA',
      message = 'Abra la caja primero: la orden tiene pagos que se deben devolver.';
  end if;

  -- Devoluciones: una por pago vigente sin devolver, en la sesión de quien anula.
  with nuevas as (
    insert into public.devolucion (orden_id, pago_id, sesion_id, metodo, monto, motivo, created_at, created_by)
    select p.orden_id, p.id, v_sesion_id, p.metodo, p.monto, v_motivo, v_ahora, v_actor
    from public.pago p
    where p.orden_id = p_orden_id
      and p.anulado_at is null
      and not exists (select 1 from public.devolucion d where d.pago_id = p.id)
    order by p.id
    returning id, pago_id, metodo, monto
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', n.id, 'pago_id', n.pago_id, 'metodo', n.metodo, 'monto', n.monto) order by n.id), '[]'::jsonb)
  into v_devueltas
  from nuevas n;

  -- Recibo vigente: se anula y conserva su número (P-15).
  update public.recibo r
  set anulado_at = v_ahora, anulado_por = v_actor, motivo_anulacion = v_motivo
  where r.orden_id = p_orden_id and r.anulado_at is null
  returning * into v_recibo;

  update public.estudio e
  set estado = 'ANULADO'
  where e.orden_id = p_orden_id and e.estado <> 'ANULADO';

  update public.orden o
  set estado_pago = 'ANULADO', anulado_at = v_ahora, anulado_por = v_actor, motivo_anulacion = v_motivo
  where o.id = p_orden_id
  returning * into v_orden;

  return jsonb_build_object(
    'orden_id', v_orden.id,
    'codigo', v_orden.codigo,
    'estado_pago', v_orden.estado_pago,
    'anulado_at', v_orden.anulado_at,
    'motivo_anulacion', v_orden.motivo_anulacion,
    'recibo_anulado', v_recibo.numero,
    'devoluciones', v_devueltas,
    'total_devuelto', coalesce((select sum((d ->> 'monto')::numeric) from jsonb_array_elements(v_devueltas) d), 0)
  );
end;
$$;
comment on function public.anular_orden(bigint, text) is 'Anula una orden con motivo (P-11) en una transacción: orden y estudios a ANULADO, recibo vigente anulado (conserva su número) y una devolución por cada pago en la sesión de caja de quien anula. Recepción: con su caja abierta, solo órdenes del día (ANULACION_SOLO_ADMIN), sin cobros en una caja cerrada o de otro día (CAJA_CERRADA) y con estudios sin iniciar (ESTUDIO_INICIADO). Admin: siempre (caja abierta solo si hay pagos). Devuelve {orden_id, codigo, estado_pago, anulado_at, motivo_anulacion, recibo_anulado, devoluciones: [{id, pago_id, metodo, monto}], total_devuelto}.';

commit;
