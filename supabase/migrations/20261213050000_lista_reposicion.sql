-- =============================================================================
-- M4-03 — Stock mínimo y lista de reposición automática (RF-33).
--   * public.lista_reposicion: un insumo entra en PENDIENTE cuando su stock
--     utilizable (sin lotes vencidos, igual que v_stock_insumo) queda por
--     debajo de insumo.stock_minimo. Estados PENDIENTE → PEDIDO → RECIBIDO
--     (también PENDIENTE → RECIBIDO). Como mucho una fila abierta
--     (PENDIENTE o PEDIDO) por insumo: no se duplica.
--   * Trigger AFTER INSERT en movimiento_inventario: tras cada movimiento
--     (salida manual, merma, consumo de M4-02, ...) revisa el insumo. Una
--     ENTRADA (ingresar_lote) marca RECIBIDO la fila abierta del insumo; si
--     el stock sigue bajo el mínimo, entra una PENDIENTE nueva.
--   * Trigger AFTER UPDATE en insumo: subir stock_minimo (o reactivar el
--     insumo) también puede dejarlo bajo el mínimo.
--   * RPC public.marcar_reposicion_pedida (admin) y
--     public.revisar_lista_reposicion (admin; recoge los insumos que quedaron
--     bajo el mínimo porque un lote venció, algo que ningún movimiento avisa).
--   * Vista public.v_lista_reposicion con stock y mínimo actuales (M4-06).
-- Ver docs/convenciones-bd.md §20 y docs/contratos.md §6.
-- Reversión: supabase/rollbacks/20261213050000_lista_reposicion.down.sql
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Tabla
-- -----------------------------------------------------------------------------
create table public.lista_reposicion (
  id                      bigint generated always as identity primary key,
  insumo_id               bigint not null
                          references public.insumo (id) on delete restrict,
  estado                  text not null default 'PENDIENTE'
                          constraint lista_reposicion_estado_valido check (estado in ('PENDIENTE', 'PEDIDO', 'RECIBIDO')),
  stock_detectado         numeric(12,3) not null
                          constraint lista_reposicion_stock_no_negativo check (stock_detectado >= 0),
  stock_minimo            numeric(12,3) not null
                          constraint lista_reposicion_minimo_positivo check (stock_minimo > 0),
  movimiento_id           bigint
                          references public.movimiento_inventario (id) on delete restrict,
  created_at              timestamptz not null default now(),
  pedido_at               timestamptz,
  pedido_por              uuid
                          references auth.users (id) on delete restrict,
  recibido_at             timestamptz,
  recibido_movimiento_id  bigint
                          references public.movimiento_inventario (id) on delete restrict,
  constraint lista_reposicion_bajo_minimo check (stock_detectado < stock_minimo),
  constraint lista_reposicion_estado_coherente check (
    (estado = 'PENDIENTE' and pedido_at is null and pedido_por is null
       and recibido_at is null and recibido_movimiento_id is null)
    or (estado = 'PEDIDO' and pedido_at is not null
       and recibido_at is null and recibido_movimiento_id is null)
    or (estado = 'RECIBIDO' and recibido_at is not null and recibido_movimiento_id is not null)
  )
);
comment on table public.lista_reposicion is 'Lista de reposición (RF-33). Una fila por vez que un insumo queda bajo su stock mínimo. Como mucho una abierta (PENDIENTE o PEDIDO) por insumo. Solo la escriben los triggers del kardex y las RPC.';
comment on column public.lista_reposicion.estado is 'PENDIENTE (detectado) → PEDIDO (el admin hizo el pedido) → RECIBIDO (entró un lote del insumo). PENDIENTE → RECIBIDO también vale.';
comment on column public.lista_reposicion.stock_detectado is 'Stock utilizable (sin vencidos) del insumo cuando entró en la lista.';
comment on column public.lista_reposicion.stock_minimo is 'stock_minimo del insumo cuando entró en la lista.';
comment on column public.lista_reposicion.movimiento_id is 'Movimiento del kardex que lo dejó bajo el mínimo; NULL si lo detectó la revisión o un cambio del mínimo.';
comment on column public.lista_reposicion.pedido_por is 'Quién lo marcó PEDIDO (app.actor_actual()).';
comment on column public.lista_reposicion.recibido_movimiento_id is 'ENTRADA del kardex (ingresar_lote) que lo marcó RECIBIDO.';

-- Sin duplicados: una sola fila abierta por insumo.
create unique index lista_reposicion_abierta_unica_idx
  on public.lista_reposicion (insumo_id) where estado in ('PENDIENTE', 'PEDIDO');
create index lista_reposicion_estado_idx on public.lista_reposicion (estado, created_at);
create index lista_reposicion_insumo_idx on public.lista_reposicion (insumo_id, id);
create index lista_reposicion_movimiento_idx on public.lista_reposicion (movimiento_id) where movimiento_id is not null;
create index lista_reposicion_recibido_mov_idx on public.lista_reposicion (recibido_movimiento_id) where recibido_movimiento_id is not null;
create index lista_reposicion_pedido_por_idx on public.lista_reposicion (pedido_por) where pedido_por is not null;

-- -----------------------------------------------------------------------------
-- 2. Transiciones: solo hacia adelante; RECIBIDO es final. Para todos los
--    roles (también postgres y service_role). Una fila nace PENDIENTE.
-- -----------------------------------------------------------------------------
create function app.tg_lista_reposicion_proteger()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.estado <> 'PENDIENTE' then
      raise exception using errcode = 'P0001', hint = 'TRANSICION_INVALIDA',
        message = 'Un insumo entra en la lista de reposición como PENDIENTE.';
    end if;
    new.created_at := now();
    return new;
  end if;

  if new.insumo_id is distinct from old.insumo_id
     or new.stock_detectado is distinct from old.stock_detectado
     or new.stock_minimo is distinct from old.stock_minimo
     or new.movimiento_id is distinct from old.movimiento_id
     or new.created_at is distinct from old.created_at
     or (old.estado <> 'PENDIENTE' and (new.pedido_at is distinct from old.pedido_at
                                        or new.pedido_por is distinct from old.pedido_por)) then
    raise exception using errcode = '42501', hint = 'REGISTRO_INMUTABLE',
      message = 'Los datos de la lista de reposición no se pueden modificar.';
  end if;

  if new.estado is distinct from old.estado
     and not (old.estado = 'PENDIENTE' and new.estado in ('PEDIDO', 'RECIBIDO')
              or old.estado = 'PEDIDO' and new.estado = 'RECIBIDO') then
    raise exception using errcode = 'P0001', hint = 'TRANSICION_INVALIDA',
      message = format('El insumo de la lista de reposición no puede pasar de %s a %s.', old.estado, new.estado);
  end if;
  if old.estado = 'RECIBIDO' and new is distinct from old then
    raise exception using errcode = '42501', hint = 'REGISTRO_INMUTABLE',
      message = 'Un insumo ya recibido de la lista de reposición no se puede modificar.';
  end if;
  return new;
end;
$$;
comment on function app.tg_lista_reposicion_proteger() is 'Trigger BEFORE INSERT/UPDATE de lista_reposicion: nace PENDIENTE; PENDIENTE → PEDIDO | RECIBIDO, PEDIDO → RECIBIDO (TRANSICION_INVALIDA); el resto de columnas no cambia (REGISTRO_INMUTABLE).';
revoke execute on function app.tg_lista_reposicion_proteger() from public, anon, authenticated;

create trigger lista_reposicion_proteger
  before insert or update on public.lista_reposicion
  for each row execute function app.tg_lista_reposicion_proteger();

-- -----------------------------------------------------------------------------
-- 3. Detección
-- -----------------------------------------------------------------------------

-- Stock utilizable de un insumo: misma regla que v_stock_insumo (lote
-- genérico o que vence después de hoy).
create function app.stock_utilizable_insumo(p_insumo_id bigint)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(l.cantidad_disponible) filter (
           where l.generico or l.fecha_caducidad > app.hoy()), 0)::numeric(12,3)
  from public.lote l
  where l.insumo_id = p_insumo_id
$$;
comment on function app.stock_utilizable_insumo(bigint) is 'Stock utilizable del insumo (sin lotes vencidos), igual que v_stock_insumo.stock_utilizable.';
revoke execute on function app.stock_utilizable_insumo(bigint) from public, anon, authenticated;

-- Si el insumo (activo, con mínimo > 0) está bajo el mínimo y no tiene fila
-- abierta, la crea en PENDIENTE. Devuelve el id creado o NULL. ON CONFLICT:
-- dos movimientos simultáneos del mismo insumo no la duplican.
create function app.revisar_reposicion_insumo(p_insumo_id bigint, p_movimiento_id bigint default null)
returns bigint
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_insumo public.insumo;
  v_stock  numeric(12,3);
  v_id     bigint;
begin
  select i.* into v_insumo from public.insumo i where i.id = p_insumo_id;
  if v_insumo.id is null or not v_insumo.activo or v_insumo.stock_minimo <= 0 then
    return null;
  end if;

  v_stock := app.stock_utilizable_insumo(p_insumo_id);
  if v_stock >= v_insumo.stock_minimo then
    return null;
  end if;

  insert into public.lista_reposicion (insumo_id, stock_detectado, stock_minimo, movimiento_id)
  values (p_insumo_id, v_stock, v_insumo.stock_minimo, p_movimiento_id)
  on conflict (insumo_id) where estado in ('PENDIENTE', 'PEDIDO') do nothing
  returning id into v_id;
  return v_id;
end;
$$;
comment on function app.revisar_reposicion_insumo(bigint, bigint) is 'Agrega el insumo a lista_reposicion (PENDIENTE) si está activo, bajo su stock mínimo y sin fila abierta. Devuelve el id nuevo o NULL.';
revoke execute on function app.revisar_reposicion_insumo(bigint, bigint) from public, anon, authenticated;

-- AFTER INSERT en movimiento_inventario: el lote ya tiene el saldo nuevo.
create function app.tg_movimiento_inventario_reposicion()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.tipo = 'ENTRADA' then
    update public.lista_reposicion
       set estado = 'RECIBIDO',
           recibido_at = now(),
           recibido_movimiento_id = new.id
     where insumo_id = new.insumo_id
       and estado in ('PENDIENTE', 'PEDIDO');
  end if;
  perform app.revisar_reposicion_insumo(new.insumo_id, new.id);
  return null;
end;
$$;
comment on function app.tg_movimiento_inventario_reposicion() is 'Trigger AFTER INSERT de movimiento_inventario: una ENTRADA marca RECIBIDO la fila abierta del insumo; luego, si el insumo quedó bajo el mínimo, lo agrega a lista_reposicion.';
revoke execute on function app.tg_movimiento_inventario_reposicion() from public, anon, authenticated;

create trigger movimiento_inventario_reposicion
  after insert on public.movimiento_inventario
  for each row execute function app.tg_movimiento_inventario_reposicion();

-- AFTER UPDATE en insumo: subir el mínimo o reactivar el insumo.
create function app.tg_insumo_reposicion()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.revisar_reposicion_insumo(new.id, null);
  return null;
end;
$$;
comment on function app.tg_insumo_reposicion() is 'Trigger AFTER UPDATE OF stock_minimo, activo de insumo: lo agrega a lista_reposicion si quedó bajo el mínimo.';
revoke execute on function app.tg_insumo_reposicion() from public, anon, authenticated;

create trigger insumo_reposicion
  after update of stock_minimo, activo on public.insumo
  for each row
  when (new.stock_minimo is distinct from old.stock_minimo or new.activo is distinct from old.activo)
  execute function app.tg_insumo_reposicion();

-- -----------------------------------------------------------------------------
-- 4. Permisos y RLS: todos los usuarios activos ven la lista; nadie la
--    escribe directo.
-- -----------------------------------------------------------------------------
revoke all on public.lista_reposicion from anon, authenticated;
grant select on public.lista_reposicion to authenticated;

alter table public.lista_reposicion enable row level security;
create policy lista_reposicion_select on public.lista_reposicion
  for select to authenticated using ((select app.rol_actual()) is not null);

select app.habilitar_auditoria('public.lista_reposicion');

-- -----------------------------------------------------------------------------
-- 5. Vista para el panel y la impresión (M4-06)
-- -----------------------------------------------------------------------------
create view public.v_lista_reposicion
with (security_invoker = true)
as
select
  r.id,
  r.insumo_id,
  i.codigo,
  i.nombre,
  i.categoria,
  i.unidad,
  i.area,
  r.estado,
  r.stock_detectado,
  r.stock_minimo         as stock_minimo_detectado,
  s.stock_utilizable     as stock_actual,
  i.stock_minimo         as stock_minimo_actual,
  greatest(i.stock_minimo - s.stock_utilizable, 0)::numeric(12,3) as faltante,
  r.created_at,
  r.pedido_at,
  r.pedido_por,
  r.recibido_at,
  r.recibido_movimiento_id
from public.lista_reposicion r
join public.insumo i on i.id = r.insumo_id
join public.v_stock_insumo s on s.insumo_id = r.insumo_id;
comment on view public.v_lista_reposicion is 'Lista de reposición con el stock y el mínimo actuales del insumo. Abiertos: estado=in.(PENDIENTE,PEDIDO).';

grant select on public.v_lista_reposicion to authenticated;

-- -----------------------------------------------------------------------------
-- 6. RPC: marcar_reposicion_pedida (admin)
-- -----------------------------------------------------------------------------
create function public.marcar_reposicion_pedida(p_id bigint)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_fila public.lista_reposicion;
begin
  perform app.exigir_rol('admin');

  select r.* into v_fila from public.lista_reposicion r where r.id = p_id for update;
  if v_fila.id is null then
    raise exception using errcode = 'P0002', hint = 'NO_ENCONTRADO',
      message = 'El insumo no está en la lista de reposición.';
  end if;
  if v_fila.estado <> 'PENDIENTE' then
    raise exception using errcode = 'P0001', hint = 'TRANSICION_INVALIDA',
      message = format('Solo un insumo PENDIENTE se puede marcar como pedido (está %s). Actualice la lista.', v_fila.estado);
  end if;

  update public.lista_reposicion
     set estado = 'PEDIDO', pedido_at = now(), pedido_por = app.actor_actual()
   where id = p_id
  returning * into v_fila;

  return jsonb_build_object('id', v_fila.id, 'insumo_id', v_fila.insumo_id,
                            'estado', v_fila.estado, 'pedido_at', v_fila.pedido_at);
end;
$$;
comment on function public.marcar_reposicion_pedida(bigint) is 'Admin: pasa una fila de lista_reposicion de PENDIENTE a PEDIDO. Pasa a RECIBIDO sola al ingresar un lote del insumo.';
revoke execute on function public.marcar_reposicion_pedida(bigint) from public, anon;
grant execute on function public.marcar_reposicion_pedida(bigint) to authenticated;

-- -----------------------------------------------------------------------------
-- 7. RPC: revisar_lista_reposicion (admin). Recorre los insumos activos y
--    agrega los que están bajo el mínimo (p. ej. porque un lote venció hoy).
--    Idempotente. M4-06 la llama al abrir el panel de alertas.
-- -----------------------------------------------------------------------------
create function public.revisar_lista_reposicion()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_agregados integer := 0;
  v_insumo    bigint;
begin
  perform app.exigir_rol('admin');

  for v_insumo in
    select i.id from public.insumo i
    where i.activo and i.stock_minimo > 0
    order by i.id
  loop
    if app.revisar_reposicion_insumo(v_insumo, null) is not null then
      v_agregados := v_agregados + 1;
    end if;
  end loop;
  return v_agregados;
end;
$$;
comment on function public.revisar_lista_reposicion() is 'Admin: agrega a lista_reposicion los insumos activos bajo su mínimo sin fila abierta (cubre lotes que vencieron sin movimiento). Devuelve cuántos agregó.';
revoke execute on function public.revisar_lista_reposicion() from public, anon;
grant execute on function public.revisar_lista_reposicion() to authenticated;
