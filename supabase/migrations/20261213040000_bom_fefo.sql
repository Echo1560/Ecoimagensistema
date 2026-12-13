-- =============================================================================
-- M4-02 — Receta de insumos (BOM), consumo FEFO, faltantes, autorización de
--         lotes 🔴 y reversión o merma al anular (RF-29, RF-30, RF-31, RF-42,
--         RNF-04; P-11, P-22, P-23).
--   * public.receta_servicio: insumos y cantidad que consume cada servicio.
--     La escribe el admin (directo, como el catálogo); sin borrar: activo.
--   * Consumo: al pasar un estudio de PENDIENTE a EN_PROCESO (P-23), el
--     trigger AFTER UPDATE app.tg_estudio_consumir_bom descuenta cada insumo
--     de la receta en la MISMA transacción (RNF-04), con FEFO: primero el lote
--     que vence antes, bloqueado FOR UPDATE. Entran los lotes 🟢/🟡, el lote
--     genérico y los 🔴 autorizados; nunca los vencidos.
--   * public.faltante_consumo: si no alcanza, se consume lo que hay y se
--     registra el faltante (alerta). La atención no se bloquea (P-22).
--   * public.autorizacion_lote_rojo + RPC autorizar_lote_rojo (admin).
--   * public.anular_orden(orden, motivo, insumos_usados): al anular un estudio iniciado,
--     cada insumo vuelve a su mismo lote (REVERSION), salvo los marcados como
--     usados, que quedan como MERMA (P-11).
--   * RPC resolver_faltante (admin) y vistas v_consumo_estudio y
--     v_faltante_consumo.
-- Ver docs/convenciones-bd.md §19 y docs/contratos.md §6.
-- Reversión: supabase/rollbacks/20261213040000_bom_fefo.down.sql
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Receta de insumos por servicio (BOM)
-- -----------------------------------------------------------------------------
create table public.receta_servicio (
  id          bigint generated always as identity primary key,
  servicio_id bigint not null
              references public.servicio (id) on delete restrict,
  insumo_id   bigint not null
              references public.insumo (id) on delete restrict,
  cantidad    numeric(12,3) not null
              constraint receta_servicio_cantidad_valida check (cantidad > 0 and cantidad = round(cantidad, 3)),
  activo      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint receta_servicio_servicio_insumo_unico unique (servicio_id, insumo_id)
);
comment on table public.receta_servicio is 'Receta (BOM) de un servicio (RF-29): cuánto de cada insumo consume un estudio al pasar a EN_PROCESO. Solo admin. No se borra: activo = false la saca del consumo.';
comment on column public.receta_servicio.cantidad is 'Cantidad del insumo, en su unidad, que consume UN estudio del servicio.';
comment on column public.receta_servicio.activo is 'false: la línea no se consume (se conserva por historial y auditoría).';

create index receta_servicio_insumo_idx on public.receta_servicio (insumo_id);

create trigger receta_servicio_set_updated_at
  before update on public.receta_servicio
  for each row execute function app.tg_set_updated_at();
create trigger receta_servicio_solo_admin
  before insert or update on public.receta_servicio
  for each statement execute function app.tg_exigir_rol('admin');

-- Una línea nueva (o reactivada) exige un insumo activo. Servicio e insumo no
-- cambian (para eso se desactiva la línea y se crea otra).
create function app.tg_receta_servicio_validar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and (new.servicio_id is distinct from old.servicio_id
                           or new.insumo_id is distinct from old.insumo_id) then
    raise exception using errcode = '42501', hint = 'REGISTRO_INMUTABLE',
      message = 'El servicio y el insumo de una receta no se cambian. Desactive la línea y agregue otra.';
  end if;
  if new.activo and (tg_op = 'INSERT' or not old.activo)
     and not exists (select 1 from public.insumo i where i.id = new.insumo_id and i.activo) then
    raise exception using errcode = 'P0001', hint = 'INSUMO_NO_DISPONIBLE',
      message = 'El insumo no existe o está desactivado.';
  end if;
  return new;
end;
$$;
comment on function app.tg_receta_servicio_validar() is 'Trigger BEFORE INSERT/UPDATE de receta_servicio: servicio e insumo inmutables (REGISTRO_INMUTABLE); una línea activa nueva o reactivada exige insumo activo (INSUMO_NO_DISPONIBLE).';
revoke execute on function app.tg_receta_servicio_validar() from public, anon, authenticated;

create trigger receta_servicio_validar
  before insert or update on public.receta_servicio
  for each row execute function app.tg_receta_servicio_validar();

-- -----------------------------------------------------------------------------
-- 2. Autorización de lotes 🔴 (P-22)
-- -----------------------------------------------------------------------------
create table public.autorizacion_lote_rojo (
  id             bigint generated always as identity primary key,
  lote_id        bigint not null
                 references public.lote (id) on delete restrict,
  motivo         text not null
                 constraint autorizacion_lote_rojo_motivo_valido check (btrim(motivo) <> '' and length(motivo) <= 300),
  autorizado_por uuid not null
                 references auth.users (id) on delete restrict,
  created_at     timestamptz not null default now(),
  constraint autorizacion_lote_rojo_lote_unico unique (lote_id)
);
comment on table public.autorizacion_lote_rojo is 'Lotes 🔴 (vencen en menos de 15 días) que el admin autorizó para el consumo automático, con motivo (P-22). Un vencido no se consume nunca, aunque esté autorizado. Solo-agregar; se escribe con autorizar_lote_rojo().';

create index autorizacion_lote_rojo_autorizado_por_idx on public.autorizacion_lote_rojo (autorizado_por);

create trigger autorizacion_lote_rojo_sin_update
  before update on public.autorizacion_lote_rojo
  for each statement execute function app.tg_bloquear_modificacion();

-- -----------------------------------------------------------------------------
-- 3. Faltantes de consumo
-- -----------------------------------------------------------------------------
create table public.faltante_consumo (
  id                 bigint generated always as identity primary key,
  estudio_id         bigint not null
                     references public.estudio (id) on delete restrict,
  insumo_id          bigint not null
                     references public.insumo (id) on delete restrict,
  cantidad_requerida numeric(12,3) not null
                     constraint faltante_consumo_requerida_positiva check (cantidad_requerida > 0),
  cantidad           numeric(12,3) not null
                     constraint faltante_consumo_cantidad_valida check (cantidad > 0),
  causa              text not null
                     constraint faltante_consumo_causa_valida check (causa in ('SIN_STOCK', 'LOTE_ROJO_SIN_AUTORIZAR')),
  resuelto           boolean not null default false,
  resuelto_at        timestamptz,
  resuelto_por       uuid
                     references auth.users (id) on delete restrict,
  nota_resolucion    text
                     constraint faltante_consumo_nota_valida check (btrim(nota_resolucion) <> '' and length(nota_resolucion) <= 300),
  created_at         timestamptz not null default now(),
  constraint faltante_consumo_estudio_insumo_unico unique (estudio_id, insumo_id),
  constraint faltante_consumo_no_supera_requerida check (cantidad <= cantidad_requerida),
  constraint faltante_consumo_resolucion_completa check (
    (not resuelto and resuelto_at is null and resuelto_por is null and nota_resolucion is null)
    or (resuelto and resuelto_at is not null and nota_resolucion is not null)
  )
);
comment on table public.faltante_consumo is 'Insumo que no alcanzó al iniciar un estudio (P-22): se consumió lo que había y aquí queda lo que faltó. Es una alerta: la atención no se bloquea. Se resuelve con resolver_faltante() o al anular el estudio.';
comment on column public.faltante_consumo.cantidad_requerida is 'Lo que pedía la receta para el estudio.';
comment on column public.faltante_consumo.cantidad is 'Lo que faltó (no se descontó de ningún lote).';
comment on column public.faltante_consumo.causa is 'SIN_STOCK: no había lotes utilizables. LOTE_ROJO_SIN_AUTORIZAR: había stock en lotes 🔴 que el admin no autorizó.';
comment on column public.faltante_consumo.resuelto_por is 'Quién lo resolvió; NULL si lo resolvió el sistema (estudio anulado).';

create index faltante_consumo_insumo_idx on public.faltante_consumo (insumo_id);
create index faltante_consumo_pendiente_idx on public.faltante_consumo (created_at) where not resuelto;
create index faltante_consumo_resuelto_por_idx on public.faltante_consumo (resuelto_por) where resuelto_por is not null;

-- Solo cambia la resolución, una vez. El resto es inmutable.
create function app.tg_faltante_consumo_proteger()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.resuelto
     or (new.estudio_id, new.insumo_id, new.cantidad_requerida, new.cantidad, new.causa, new.created_at)
        is distinct from (old.estudio_id, old.insumo_id, old.cantidad_requerida, old.cantidad, old.causa, old.created_at) then
    raise exception using errcode = '42501', hint = 'REGISTRO_INMUTABLE',
      message = 'El faltante ya está resuelto o sus datos no se pueden modificar.';
  end if;
  return new;
end;
$$;
comment on function app.tg_faltante_consumo_proteger() is 'Trigger BEFORE UPDATE de faltante_consumo: solo se resuelve una vez; el resto no cambia (REGISTRO_INMUTABLE).';
revoke execute on function app.tg_faltante_consumo_proteger() from public, anon, authenticated;

create trigger faltante_consumo_proteger
  before update on public.faltante_consumo
  for each row execute function app.tg_faltante_consumo_proteger();

-- -----------------------------------------------------------------------------
-- 4. Permisos y RLS. Todos los usuarios activos leen; la receta la escribe el
--    admin; autorizaciones y faltantes, solo las RPC y el trigger de consumo.
-- -----------------------------------------------------------------------------
revoke all on public.receta_servicio, public.autorizacion_lote_rojo, public.faltante_consumo from anon, authenticated;
grant select on public.receta_servicio, public.autorizacion_lote_rojo, public.faltante_consumo to authenticated;
grant insert (servicio_id, insumo_id, cantidad, activo),
      update (cantidad, activo)
  on public.receta_servicio to authenticated;

alter table public.receta_servicio enable row level security;
alter table public.autorizacion_lote_rojo enable row level security;
alter table public.faltante_consumo enable row level security;

create policy receta_servicio_select on public.receta_servicio
  for select to authenticated using ((select app.rol_actual()) is not null);
create policy receta_servicio_insert_admin on public.receta_servicio
  for insert to authenticated with check ((select app.es_admin()));
create policy receta_servicio_update_admin on public.receta_servicio
  for update to authenticated using ((select app.es_admin())) with check ((select app.es_admin()));

create policy autorizacion_lote_rojo_select on public.autorizacion_lote_rojo
  for select to authenticated using ((select app.rol_actual()) is not null);

create policy faltante_consumo_select on public.faltante_consumo
  for select to authenticated using ((select app.rol_actual()) is not null);

select app.habilitar_auditoria('public.receta_servicio');
select app.habilitar_auditoria('public.autorizacion_lote_rojo');
select app.habilitar_auditoria('public.faltante_consumo');

-- -----------------------------------------------------------------------------
-- 5. Consumo por BOM con FEFO
-- -----------------------------------------------------------------------------
create function app.lote_consumible(p_lote_id bigint, p_fecha_caducidad date, p_generico boolean, p_hoy date)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_generico
      or app.semaforo_lote(p_fecha_caducidad, p_hoy) in ('VERDE', 'AMARILLO')
      or (app.semaforo_lote(p_fecha_caducidad, p_hoy) = 'ROJO'
          and exists (select 1 from public.autorizacion_lote_rojo a where a.lote_id = p_lote_id))
$$;
comment on function app.lote_consumible(bigint, date, boolean, date) is 'Si el consumo automático puede usar el lote (P-22): genérico, 🟢 o 🟡 siempre; 🔴 solo autorizado; vencido nunca. El "hoy" es parámetro (M4-07).';
revoke execute on function app.lote_consumible(bigint, date, boolean, date) from public, anon;
grant execute on function app.lote_consumible(bigint, date, boolean, date) to authenticated;

-- Consume la receta del servicio para un estudio. Por insumo (en orden de id),
-- recorre los lotes consumibles con stock en orden FEFO (vence antes primero;
-- el genérico, sin fecha, al final), bloqueándolos FOR UPDATE, y descuenta
-- hasta cubrir la cantidad. Lo que no alcanza queda en faltante_consumo.
-- El orden fijo de bloqueo (insumo → caducidad → lote) es el mismo que usa la
-- reversión: dos transacciones no se cruzan.
create function app.consumir_bom(p_estudio_id bigint, p_hoy date default app.hoy())
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_servicio_id bigint;
  v_linea       record;
  v_lote        record;
  v_restante    numeric(12,3);
  v_toma        numeric(12,3);
  v_consumos    jsonb := '[]'::jsonb;
  v_faltantes   jsonb := '[]'::jsonb;
  v_causa       text;
begin
  select e.servicio_id into v_servicio_id from public.estudio e where e.id = p_estudio_id;
  if v_servicio_id is null then
    raise exception using errcode = 'P0002', hint = 'NO_ENCONTRADO',
      message = 'No se encontró el estudio.';
  end if;

  for v_linea in
    select r.insumo_id, r.cantidad
    from public.receta_servicio r
    join public.insumo i on i.id = r.insumo_id
    where r.servicio_id = v_servicio_id and r.activo and i.activo
    order by r.insumo_id
  loop
    v_restante := v_linea.cantidad;

    for v_lote in
      select l.id, l.cantidad_disponible
      from public.lote l
      where l.insumo_id = v_linea.insumo_id
        and l.cantidad_disponible > 0
        and app.lote_consumible(l.id, l.fecha_caducidad, l.generico, p_hoy)
      order by l.fecha_caducidad nulls last, l.id
      for update of l
    loop
      exit when v_restante <= 0;
      v_toma := least(v_restante, v_lote.cantidad_disponible);
      insert into public.movimiento_inventario (lote_id, insumo_id, tipo, cantidad, saldo_lote, estudio_id)
      values (v_lote.id, v_linea.insumo_id, 'CONSUMO', -v_toma, 0, p_estudio_id);
      v_restante := v_restante - v_toma;
      v_consumos := v_consumos || jsonb_build_object(
        'insumo_id', v_linea.insumo_id, 'lote_id', v_lote.id, 'cantidad', v_toma);
    end loop;

    if v_restante > 0 then
      v_causa := case
        when exists (
          select 1 from public.lote l
          where l.insumo_id = v_linea.insumo_id
            and l.cantidad_disponible > 0
            and app.semaforo_lote(l.fecha_caducidad, p_hoy) = 'ROJO'
            and not app.lote_consumible(l.id, l.fecha_caducidad, l.generico, p_hoy))
        then 'LOTE_ROJO_SIN_AUTORIZAR'
        else 'SIN_STOCK'
      end;
      insert into public.faltante_consumo (estudio_id, insumo_id, cantidad_requerida, cantidad, causa)
      values (p_estudio_id, v_linea.insumo_id, v_linea.cantidad, v_restante, v_causa);
      v_faltantes := v_faltantes || jsonb_build_object(
        'insumo_id', v_linea.insumo_id, 'cantidad', v_restante, 'causa', v_causa);
    end if;
  end loop;

  return jsonb_build_object('consumos', v_consumos, 'faltantes', v_faltantes);
end;
$$;
comment on function app.consumir_bom(bigint, date) is 'Consume la receta de un estudio con FEFO (RF-30, RF-31): lotes consumibles con stock, el que vence antes primero, bloqueados FOR UPDATE; lo que falta va a faltante_consumo (P-22). Devuelve {consumos: [{insumo_id, lote_id, cantidad}], faltantes: [{insumo_id, cantidad, causa}]}. Solo la llama el trigger de estudio (y los tests con un "hoy" fijo).';
revoke execute on function app.consumir_bom(bigint, date) from public, anon, authenticated;

-- AFTER UPDATE de estudio: PENDIENTE → EN_PROCESO consume la receta (P-23).
-- Esa transición ocurre una sola vez por estudio (no se vuelve a PENDIENTE), así
-- que devolver un estudio de POR_VALIDAR a EN_PROCESO no consume otra vez.
create function app.tg_estudio_consumir_bom()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.consumir_bom(new.id);
  return null;
end;
$$;
comment on function app.tg_estudio_consumir_bom() is 'Trigger AFTER UPDATE de estudio (PENDIENTE → EN_PROCESO): consume la receta con app.consumir_bom en la misma transacción (RNF-04).';
revoke execute on function app.tg_estudio_consumir_bom() from public, anon, authenticated;

create trigger estudio_consumir_bom
  after update of estado on public.estudio
  for each row
  when (old.estado = 'PENDIENTE' and new.estado = 'EN_PROCESO')
  execute function app.tg_estudio_consumir_bom();

-- -----------------------------------------------------------------------------
-- 6. Reversión o merma al anular (P-11, RF-42)
-- -----------------------------------------------------------------------------
-- Para cada estudio de la orden con consumo neto (CONSUMO − REVERSION) en un
-- lote: REVERSION al mismo lote; si el par (estudio, insumo) está en
-- p_usados, además una MERMA por la misma cantidad (el insumo se perdió). Así
-- el CONSUMO del estudio anulado queda en cero y la pérdida queda como MERMA.
-- Bloquea los lotes en el mismo orden que el consumo. Los faltantes pendientes
-- de esos estudios se resuelven (ya no hacen falta).
create function app.revertir_consumo_orden(p_orden_id bigint, p_usados jsonb, p_motivo text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_fila      record;
  v_usado     boolean;
  v_revertido jsonb := '[]'::jsonb;
  v_merma     jsonb := '[]'::jsonb;
begin
  for v_fila in
    select m.estudio_id, m.insumo_id, m.lote_id, -sum(m.cantidad) as neto
    from public.movimiento_inventario m
    join public.estudio e on e.id = m.estudio_id
    join public.lote l on l.id = m.lote_id
    where e.orden_id = p_orden_id
      and e.estado <> 'ANULADO'
      and m.tipo in ('CONSUMO', 'REVERSION')
    group by m.estudio_id, m.insumo_id, m.lote_id, l.fecha_caducidad
    having -sum(m.cantidad) > 0
    order by m.insumo_id, l.fecha_caducidad nulls last, m.lote_id, m.estudio_id
  loop
    v_usado := p_usados @> jsonb_build_array(jsonb_build_object(
                 'estudio_id', v_fila.estudio_id, 'insumo_id', v_fila.insumo_id));

    insert into public.movimiento_inventario (lote_id, insumo_id, tipo, cantidad, saldo_lote, estudio_id, motivo)
    values (v_fila.lote_id, v_fila.insumo_id, 'REVERSION', v_fila.neto, 0, v_fila.estudio_id,
            left('Estudio anulado: ' || p_motivo, 300));

    if v_usado then
      insert into public.movimiento_inventario (lote_id, insumo_id, tipo, cantidad, saldo_lote, estudio_id, motivo)
      values (v_fila.lote_id, v_fila.insumo_id, 'MERMA', -v_fila.neto, 0, v_fila.estudio_id,
              left('Insumo usado en estudio anulado: ' || p_motivo, 300));
      v_merma := v_merma || jsonb_build_object(
        'estudio_id', v_fila.estudio_id, 'insumo_id', v_fila.insumo_id, 'lote_id', v_fila.lote_id, 'cantidad', v_fila.neto);
    else
      v_revertido := v_revertido || jsonb_build_object(
        'estudio_id', v_fila.estudio_id, 'insumo_id', v_fila.insumo_id, 'lote_id', v_fila.lote_id, 'cantidad', v_fila.neto);
    end if;
  end loop;

  update public.faltante_consumo f
  set resuelto = true, resuelto_at = now(), resuelto_por = null,
      nota_resolucion = 'Estudio anulado'
  where not f.resuelto
    and f.estudio_id in (select e.id from public.estudio e where e.orden_id = p_orden_id and e.estado <> 'ANULADO');

  return jsonb_build_object('revertidos', v_revertido, 'mermas', v_merma);
end;
$$;
comment on function app.revertir_consumo_orden(bigint, jsonb, text) is 'Al anular una orden (P-11): devuelve al mismo lote lo consumido por sus estudios (REVERSION) y registra MERMA de lo marcado como usado. Resuelve los faltantes pendientes. Devuelve {revertidos, mermas}: [{estudio_id, insumo_id, lote_id, cantidad}].';
revoke execute on function app.revertir_consumo_orden(bigint, jsonb, text) from public, anon, authenticated;

-- anular_orden(orden, motivo, insumos_usados): mismo cuerpo que en
-- 20261203010000_cierre_caja.sql más los bloques marcados [M4-02]. La versión
-- de dos parámetros se conserva (sin cambiar su firma ni sus permisos) y
-- delega en esta con la lista vacía: todo vuelve a su lote.
create function public.anular_orden(p_orden_id bigint, p_motivo text, p_insumos_usados jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_motivo     text := nullif(btrim(regexp_replace(p_motivo, '\s+', ' ', 'g')), '');
  v_usados     jsonb := coalesce(p_insumos_usados, '[]'::jsonb);
  v_es_admin   boolean;
  v_sesion_id  bigint;
  v_orden      public.orden;
  v_recibo     public.recibo;
  v_ahora      timestamptz := now();
  v_actor      uuid := app.actor_actual();
  v_devueltas  jsonb;
  v_insumos    jsonb;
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

  -- [M4-02] p_insumos_usados: [{estudio_id, insumo_id}], sin otras claves.
  if jsonb_typeof(v_usados) <> 'array' or exists (
    select 1 from jsonb_array_elements(v_usados) u
    where case
      when jsonb_typeof(u) <> 'object' then true
      else jsonb_typeof(u -> 'estudio_id') is distinct from 'number'
        or jsonb_typeof(u -> 'insumo_id') is distinct from 'number'
        or (u ->> 'estudio_id') !~ '^[0-9]{1,18}$'
        or (u ->> 'insumo_id') !~ '^[0-9]{1,18}$'
        or (select count(*) from jsonb_object_keys(u)) <> 2
    end
  ) then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Los insumos usados deben ser una lista de {estudio_id, insumo_id}.';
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

  -- [M4-02] Cada insumo marcado como usado tiene que haber sido consumido por
  -- un estudio de esta orden.
  if exists (
    select 1 from jsonb_array_elements(v_usados) u
    where not exists (
      select 1
      from public.movimiento_inventario m
      join public.estudio e on e.id = m.estudio_id
      where e.orden_id = p_orden_id
        and m.tipo = 'CONSUMO'
        and m.estudio_id = (u ->> 'estudio_id')::bigint
        and m.insumo_id = (u ->> 'insumo_id')::bigint)
  ) then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Un insumo marcado como usado no fue consumido por un estudio de esta orden.';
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

  -- [M4-02] Insumos de los estudios iniciados: al mismo lote o merma (P-11).
  v_insumos := app.revertir_consumo_orden(p_orden_id, v_usados, v_motivo);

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
    'total_devuelto', coalesce((select sum((d ->> 'monto')::numeric) from jsonb_array_elements(v_devueltas) d), 0),
    'insumos', v_insumos
  );
end;
$$;
comment on function public.anular_orden(bigint, text, jsonb) is 'Anula una orden con motivo (P-11) en una transacción: orden y estudios a ANULADO, recibo vigente anulado (conserva su número), una devolución por cada pago en la sesión de caja de quien anula, y los insumos consumidos vuelven a su lote (REVERSION) salvo los de p_insumos_usados [{estudio_id, insumo_id}], que quedan como MERMA. Recepción: con su caja abierta, solo órdenes del día (ANULACION_SOLO_ADMIN), sin cobros en una caja cerrada o de otro día (CAJA_CERRADA) y con estudios sin iniciar (ESTUDIO_INICIADO). Admin: siempre (caja abierta solo si hay pagos). Devuelve {orden_id, codigo, estado_pago, anulado_at, motivo_anulacion, recibo_anulado, devoluciones: [{id, pago_id, metodo, monto}], total_devuelto, insumos: {revertidos, mermas}}.';
revoke execute on function public.anular_orden(bigint, text, jsonb) from public, anon;
grant execute on function public.anular_orden(bigint, text, jsonb) to authenticated;

create or replace function public.anular_orden(p_orden_id bigint, p_motivo text)
returns jsonb
language sql
volatile
security definer
set search_path = ''
as $$
  select public.anular_orden(p_orden_id, p_motivo, '[]'::jsonb)
$$;
comment on function public.anular_orden(bigint, text) is 'Igual que anular_orden(orden, motivo, insumos_usados) con la lista vacía: todos los insumos consumidos vuelven a su lote (P-11).';

-- -----------------------------------------------------------------------------
-- 7. RPC autorizar_lote_rojo (admin)
-- -----------------------------------------------------------------------------
create function public.autorizar_lote_rojo(p_lote_id bigint, p_motivo text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_motivo   text := nullif(btrim(regexp_replace(p_motivo, '\s+', ' ', 'g')), '');
  v_lote     public.lote;
  v_semaforo text;
  v_aut      public.autorizacion_lote_rojo;
begin
  perform app.exigir_rol('admin');

  if v_motivo is null or length(v_motivo) > 300 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Ingrese el motivo de la autorización (hasta 300 caracteres).';
  end if;

  select l.* into v_lote from public.lote l where l.id = p_lote_id for update;
  if v_lote.id is null then
    raise exception using errcode = 'P0002', hint = 'NO_ENCONTRADO',
      message = 'El lote no existe.';
  end if;

  v_semaforo := app.semaforo_lote(v_lote.fecha_caducidad, app.hoy());
  if v_semaforo = 'VENCIDO' then
    raise exception using errcode = 'P0001', hint = 'LOTE_VENCIDO',
      message = 'El lote está vencido y no se puede usar.';
  end if;
  if v_semaforo is distinct from 'ROJO' then
    raise exception using errcode = 'P0001', hint = 'LOTE_NO_ROJO',
      message = 'Solo se autorizan lotes en rojo (vencen en menos de 15 días). Este lote ya se consume normalmente.';
  end if;
  if exists (select 1 from public.autorizacion_lote_rojo a where a.lote_id = v_lote.id) then
    raise exception using errcode = 'P0001', hint = 'LOTE_YA_AUTORIZADO',
      message = 'El lote ya está autorizado.';
  end if;

  insert into public.autorizacion_lote_rojo (lote_id, motivo, autorizado_por)
  values (v_lote.id, v_motivo, app.actor_actual())
  returning * into v_aut;

  return jsonb_build_object(
    'autorizacion_id', v_aut.id,
    'lote_id', v_lote.id,
    'insumo_id', v_lote.insumo_id,
    'numero_lote', v_lote.numero_lote,
    'fecha_caducidad', v_lote.fecha_caducidad,
    'motivo', v_aut.motivo,
    'autorizado_at', v_aut.created_at
  );
end;
$$;
comment on function public.autorizar_lote_rojo(bigint, text) is 'Admin: autoriza con motivo que el consumo automático use un lote 🔴 (P-22). Rechaza vencidos (LOTE_VENCIDO), lotes que no están en rojo (LOTE_NO_ROJO) y los ya autorizados (LOTE_YA_AUTORIZADO).';
revoke execute on function public.autorizar_lote_rojo(bigint, text) from public, anon;
grant execute on function public.autorizar_lote_rojo(bigint, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 8. RPC resolver_faltante (admin)
-- -----------------------------------------------------------------------------
create function public.resolver_faltante(p_faltante_id bigint, p_nota text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_nota     text := nullif(btrim(regexp_replace(p_nota, '\s+', ' ', 'g')), '');
  v_faltante public.faltante_consumo;
begin
  perform app.exigir_rol('admin');

  if v_nota is null or length(v_nota) > 300 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Indique cómo se resolvió el faltante (hasta 300 caracteres).';
  end if;

  select f.* into v_faltante from public.faltante_consumo f where f.id = p_faltante_id for update;
  if v_faltante.id is null then
    raise exception using errcode = 'P0002', hint = 'NO_ENCONTRADO',
      message = 'El faltante no existe.';
  end if;
  if v_faltante.resuelto then
    raise exception using errcode = 'P0001', hint = 'FALTANTE_RESUELTO',
      message = 'El faltante ya está resuelto.';
  end if;

  update public.faltante_consumo f
  set resuelto = true, resuelto_at = now(), resuelto_por = app.actor_actual(), nota_resolucion = v_nota
  where f.id = v_faltante.id
  returning * into v_faltante;

  return jsonb_build_object(
    'faltante_id', v_faltante.id,
    'resuelto', v_faltante.resuelto,
    'resuelto_at', v_faltante.resuelto_at,
    'nota_resolucion', v_faltante.nota_resolucion
  );
end;
$$;
comment on function public.resolver_faltante(bigint, text) is 'Admin: marca un faltante de consumo como resuelto, con una nota (p. ej. "se usó insumo prestado" o "se registró salida manual"). No mueve stock. FALTANTE_RESUELTO si ya lo estaba.';
revoke execute on function public.resolver_faltante(bigint, text) from public, anon;
grant execute on function public.resolver_faltante(bigint, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 9. Vistas (security_invoker: aplican la RLS de quien consulta)
-- -----------------------------------------------------------------------------
create view public.v_consumo_estudio
with (security_invoker = true)
as
select
  m.estudio_id,
  e.orden_id,
  m.insumo_id,
  i.codigo                                                            as insumo_codigo,
  i.nombre                                                            as insumo_nombre,
  i.unidad,
  (-sum(m.cantidad) filter (where m.tipo in ('CONSUMO', 'REVERSION')))::numeric(12,3) as cantidad_consumida,
  coalesce(-sum(m.cantidad) filter (where m.tipo = 'MERMA'), 0)::numeric(12,3)       as cantidad_merma
from public.movimiento_inventario m
join public.estudio e on e.id = m.estudio_id
join public.insumo i on i.id = m.insumo_id
where m.estudio_id is not null
group by m.estudio_id, e.orden_id, m.insumo_id, i.codigo, i.nombre, i.unidad;
comment on view public.v_consumo_estudio is 'Insumos por estudio: cantidad_consumida neta (CONSUMO − REVERSION) y cantidad_merma. Sirve para marcar los usados al anular (anular_orden.p_insumos_usados) y para el costo de consumo (M5-02).';

create view public.v_faltante_consumo
with (security_invoker = true)
as
select
  f.id               as faltante_id,
  f.estudio_id,
  e.orden_id,
  o.codigo           as orden_codigo,
  e.area,
  s.nombre           as servicio_nombre,
  f.insumo_id,
  i.codigo           as insumo_codigo,
  i.nombre           as insumo_nombre,
  i.unidad,
  f.cantidad_requerida,
  f.cantidad,
  f.causa,
  f.resuelto,
  f.resuelto_at,
  f.nota_resolucion,
  f.created_at
from public.faltante_consumo f
join public.estudio e on e.id = f.estudio_id
join public.orden o on o.id = e.orden_id
join public.servicio s on s.id = e.servicio_id
join public.insumo i on i.id = f.insumo_id;
comment on view public.v_faltante_consumo is 'Faltantes de consumo con orden, servicio e insumo, para el panel de alertas (M4-06). Filtre resuelto = false para los pendientes.';

grant select on public.v_consumo_estudio, public.v_faltante_consumo to authenticated;
