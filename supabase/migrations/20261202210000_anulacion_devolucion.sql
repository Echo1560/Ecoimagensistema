-- =============================================================================
-- M1-09 — Anulación de orden y cobro con devolución (RF-17, RNF-07, P-11, P-15).
--   * public.devolucion: una por pago vigente de la orden anulada, en la sesión
--     de caja abierta de quien anula (mismo método y monto que el pago). Entra
--     en el arqueo de M2-01: efectivo esperado = ... − devoluciones en efectivo.
--   * RPC public.anular_orden(orden, motivo): todo en una transacción.
--       - Recepción: solo con su caja abierta y con todos los estudios sin
--         iniciar (PENDIENTE). Admin: siempre; necesita su caja abierta solo si
--         hay pagos que devolver (el dinero sale de una caja).
--       - La orden pasa a ANULADO (motivo, usuario, fecha), sus estudios a
--         ANULADO y el recibo vigente se anula conservando su número (P-15).
--       - Los pagos NO se anulan: siguen siendo lo que se cobró; la devolución
--         es el movimiento que los compensa (así el arqueo no los resta dos veces).
--   * RPC public.ordenes_paciente(paciente): órdenes del paciente con estudios,
--     recibo, devoluciones y quién anuló (nombre), para la ficha de Recepción.
--   * RLS: nadie escribe directo, solo por RPC. Auditoría y sin DELETE.
-- Fuera de alcance: reversión de insumos (M4-02), bloqueo post-cierre (M2-01).
-- Ver docs/convenciones-bd.md §13 y docs/contratos.md §6.
-- Reversión: supabase/rollbacks/20261202210000_anulacion_devolucion.down.sql
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Devolución
-- -----------------------------------------------------------------------------
create table public.devolucion (
  id         bigint generated always as identity primary key,
  orden_id   bigint not null
             references public.orden (id) on delete restrict,
  pago_id    bigint not null
             references public.pago (id) on delete restrict,
  sesion_id  bigint not null
             references public.sesion_caja (id) on delete restrict,
  metodo     text not null
             constraint devolucion_metodo_valido check (metodo in ('EFECTIVO', 'TRANSFERENCIA')),
  monto      numeric(12,2) not null
             constraint devolucion_monto_positivo check (monto > 0),
  motivo     text not null
             constraint devolucion_motivo_valido check (btrim(motivo) <> '' and length(motivo) <= 300),
  created_at timestamptz not null default now(),
  created_by uuid
             references auth.users (id) on delete restrict,
  updated_at timestamptz not null default now(),
  constraint devolucion_pago_unico unique (pago_id)
);
comment on table public.devolucion is 'Devolución de un pago al anular su orden (P-11). Una por pago, con su mismo método y monto, en la sesión de caja de quien anula. Se crea con public.anular_orden(); no se borra.';
comment on column public.devolucion.pago_id is 'Pago que se devuelve (uno a uno).';
comment on column public.devolucion.sesion_id is 'Sesión de caja de la que sale el dinero (la abierta de quien anula).';
comment on column public.devolucion.metodo is 'EFECTIVO | TRANSFERENCIA (el del pago original). Solo EFECTIVO resta del efectivo esperado del arqueo.';
comment on column public.devolucion.monto is 'Monto devuelto (USD, > 0) = monto del pago.';
comment on column public.devolucion.motivo is 'Motivo de la anulación de la orden.';

create index devolucion_orden_id_idx on public.devolucion (orden_id);
create index devolucion_sesion_id_idx on public.devolucion (sesion_id, metodo);
create index devolucion_created_by_idx on public.devolucion (created_by) where created_by is not null;

create trigger devolucion_set_updated_at
  before update on public.devolucion
  for each row execute function app.tg_set_updated_at();

-- -----------------------------------------------------------------------------
-- RPC anular_orden
-- -----------------------------------------------------------------------------
create function public.anular_orden(p_orden_id bigint, p_motivo text)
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
comment on function public.anular_orden(bigint, text) is 'Anula una orden con motivo (P-11) en una transacción: orden y estudios a ANULADO, recibo vigente anulado (conserva su número) y una devolución por cada pago en la sesión de caja de quien anula. Recepción: con caja abierta y estudios sin iniciar. Admin: siempre (caja abierta solo si hay pagos). Devuelve {orden_id, codigo, estado_pago, anulado_at, motivo_anulacion, recibo_anulado, devoluciones: [{id, pago_id, metodo, monto}], total_devuelto}.';

-- -----------------------------------------------------------------------------
-- RPC ordenes_paciente (lectura para la ficha de Recepción)
-- -----------------------------------------------------------------------------
create function public.ordenes_paciente(p_paciente_id bigint, p_limite int default 20)
returns jsonb
language plpgsql
volatile -- exigir_rol lanza excepciones (convenciones §5)
security definer
set search_path = ''
as $$
begin
  perform app.exigir_rol('admin', 'recepcion');

  if p_limite is null or p_limite < 1 or p_limite > 100 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El límite debe estar entre 1 y 100.';
  end if;

  return coalesce((
    select jsonb_agg(x.fila order by x.created_at desc, x.id desc)
    from (
      select o.id, o.created_at, jsonb_build_object(
        'orden_id', o.id,
        'codigo', o.codigo,
        'fecha', o.fecha,
        'created_at', o.created_at,
        'total', o.total,
        'estado_pago', o.estado_pago,
        'pagado', coalesce((select sum(p.monto) from public.pago p
                            where p.orden_id = o.id and p.anulado_at is null), 0),
        'devuelto', coalesce((select sum(d.monto) from public.devolucion d where d.orden_id = o.id), 0),
        'recibo', (select r.numero from public.recibo r where r.orden_id = o.id
                   order by (r.anulado_at is null) desc, r.id desc limit 1),
        'estudios', coalesce((
          select jsonb_agg(jsonb_build_object(
                   'id', e.id, 'servicio', s.nombre, 'area', e.area, 'estado', e.estado) order by e.id)
          from public.estudio e join public.servicio s on s.id = e.servicio_id
          where e.orden_id = o.id), '[]'::jsonb),
        'anulacion', case when o.anulado_at is null then null else jsonb_build_object(
          'anulado_at', o.anulado_at,
          'motivo', o.motivo_anulacion,
          'anulado_por', (select u.nombre from public.perfil_usuario u where u.id = o.anulado_por)
        ) end
      ) as fila
      from public.orden o
      where o.paciente_id = p_paciente_id
      order by o.created_at desc, o.id desc
      limit p_limite
    ) x
  ), '[]'::jsonb);
end;
$$;
comment on function public.ordenes_paciente(bigint, int) is 'Órdenes más recientes de un paciente (incluidas las anuladas, RNF-07) con total, pagado, devuelto, recibo, estudios y anulación {anulado_at, motivo, anulado_por (nombre)}. Roles: admin, recepción.';

-- -----------------------------------------------------------------------------
-- Permisos y RLS. Nadie escribe directo: solo las RPC.
-- -----------------------------------------------------------------------------
revoke execute on function
  public.anular_orden(bigint, text),
  public.ordenes_paciente(bigint, int)
from public, anon;
grant execute on function
  public.anular_orden(bigint, text),
  public.ordenes_paciente(bigint, int)
to authenticated;

revoke all on public.devolucion from anon, authenticated;
grant select on public.devolucion to authenticated;

alter table public.devolucion enable row level security;

-- devolucion: admin y recepción (igual que pago y recibo).
create policy devolucion_select on public.devolucion
  for select to authenticated
  using ((select app.tiene_rol('admin', 'recepcion')));

select app.habilitar_auditoria('public.devolucion');
