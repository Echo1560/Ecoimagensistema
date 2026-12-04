-- Reversión manual de 20261203010000_cierre_caja.sql.
-- Uso (solo desarrollo): psql "$DB_URL" -f supabase/rollbacks/20261203010000_cierre_caja.down.sql
-- y luego borrar la fila de supabase_migrations.schema_migrations con version = '20261203010000'.
-- Las sesiones CERRADAS o REABIERTAS conservan ese estado; anular_orden vuelve
-- a la versión de M1-09 (sin las reglas de anulación del día).
begin;

-- anular_orden como en 20261202210000_anulacion_devolucion.sql.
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

drop function if exists public.reabrir_caja(bigint, text);
drop function if exists public.cerrar_caja(bigint, jsonb, text);
drop function if exists public.cuadre_caja(bigint);
drop function if exists app.cuadre_json(public.sesion_caja);
drop function if exists app.sesion_caja_del_usuario(bigint, boolean);
drop function if exists app.cuadre_caja(bigint);
drop function if exists app.ingresos_efectivo_sesion(bigint);
drop function if exists app.egresos_efectivo_sesion(bigint);

drop trigger if exists pago_bloquear_sesion_cerrada on public.pago;
drop trigger if exists devolucion_bloquear_sesion_cerrada on public.devolucion;
drop function if exists app.tg_bloquear_sesion_cerrada();

drop table if exists public.reapertura_caja;
drop table if exists public.conteo_denominacion;
drop table if exists public.cierre_caja;

-- Una sesión REABIERTA o CERRADA sigue siendo válida sin cerrada_por.
drop index if exists public.sesion_caja_cerrada_por_idx;
alter table public.sesion_caja drop column if exists cerrada_por;

commit;
