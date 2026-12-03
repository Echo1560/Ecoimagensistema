-- =============================================================================
-- M2-01 — Arqueo por denominación, cuadre, cierre, bloqueo post-cierre y
-- reapertura de caja (RF-19, RF-20, RF-21, RF-24, RNF-04).
--   * public.cierre_caja: una fila por cada cierre de una sesión (una sesión
--     reabierta se vuelve a cerrar y conserva el historial). Guarda el cuadre:
--     fondo, cobros, devoluciones, egresos, ingresos, esperado, contado y
--     diferencia (negativa = faltante, positiva = sobrante).
--   * public.conteo_denominacion: el arqueo por billete y moneda de cada
--     cierre (USD: billetes 100/50/20/10/5/2/1, monedas 1/0.50/0.25/0.10/0.05/0.01).
--   * public.reapertura_caja: cada reapertura del admin con su motivo.
--   * app.cuadre_caja(sesion): la fórmula del efectivo esperado
--       fondo + pagos en efectivo − devoluciones en efectivo
--       − egresos de caja chica + ingresos extraordinarios en efectivo.
--     Egresos e ingresos salen de app.egresos_efectivo_sesion() y
--     app.ingresos_efectivo_sesion(), que hoy devuelven 0: M5-01 las reemplaza
--     (CREATE OR REPLACE) cuando existan sus tablas.
--   * RPC public.cuadre_caja(sesion), public.cerrar_caja(sesion, conteo) y
--     public.reabrir_caja(sesion, motivo) (solo admin).
--   * Bloqueo post-cierre: app.tg_bloquear_sesion_cerrada() rechaza insertar o
--     modificar pagos y devoluciones de una sesión CERRADA (M5-01 lo agrega a
--     egresos e ingresos).
--   * anular_orden (requisito de la revisión de M1-09): Recepción solo anula
--     órdenes del día y cuyos cobros estén en una caja sin cerrar; lo demás lo
--     anula el admin.
--   * RLS: nadie escribe directo, solo por RPC. Auditoría y sin DELETE.
-- Ver docs/convenciones-bd.md §14 y docs/contratos.md §6.
-- Reversión: supabase/rollbacks/20261203010000_cierre_caja.down.sql
-- =============================================================================

-- -----------------------------------------------------------------------------
-- sesion_caja: quién la cerró
-- -----------------------------------------------------------------------------
alter table public.sesion_caja
  add column cerrada_por uuid references auth.users (id) on delete restrict;
comment on column public.sesion_caja.cerrada_por is 'Usuario que hizo el último cierre (el cajero o el admin). NULL si nunca se cerró o si está REABIERTA.';
comment on column public.sesion_caja.estado is 'ABIERTA | CERRADA | REABIERTA. Se cierra con public.cerrar_caja() y el admin la reabre con public.reabrir_caja(). Solo se cobra con la sesión ABIERTA o REABIERTA de hoy.';
comment on table public.sesion_caja is 'Sesión de caja de un cajero en una jornada (una por cajero y día, P-14). Se abre con public.abrir_caja(), se cierra con public.cerrar_caja() y el admin la reabre con public.reabrir_caja().';
create index sesion_caja_cerrada_por_idx on public.sesion_caja (cerrada_por) where cerrada_por is not null;

-- -----------------------------------------------------------------------------
-- Cierre de caja (cuadre)
-- -----------------------------------------------------------------------------
create table public.cierre_caja (
  id                         bigint generated always as identity primary key,
  sesion_id                  bigint not null
                             references public.sesion_caja (id) on delete restrict,
  numero                     smallint not null
                             constraint cierre_caja_numero_positivo check (numero > 0),
  fondo_inicial              numeric(12,2) not null
                             constraint cierre_caja_fondo_no_negativo check (fondo_inicial >= 0),
  pagos_efectivo             numeric(12,2) not null
                             constraint cierre_caja_pagos_efectivo_no_negativo check (pagos_efectivo >= 0),
  pagos_transferencia        numeric(12,2) not null
                             constraint cierre_caja_pagos_transferencia_no_negativo check (pagos_transferencia >= 0),
  devoluciones_efectivo      numeric(12,2) not null
                             constraint cierre_caja_devoluciones_efectivo_no_negativo check (devoluciones_efectivo >= 0),
  devoluciones_transferencia numeric(12,2) not null
                             constraint cierre_caja_devoluciones_transferencia_no_negativo check (devoluciones_transferencia >= 0),
  egresos_efectivo           numeric(12,2) not null
                             constraint cierre_caja_egresos_no_negativo check (egresos_efectivo >= 0),
  ingresos_efectivo          numeric(12,2) not null
                             constraint cierre_caja_ingresos_no_negativo check (ingresos_efectivo >= 0),
  -- Puede ser negativo si se devolvió más efectivo del que había (se reporta tal cual).
  efectivo_esperado          numeric(12,2) not null,
  efectivo_contado           numeric(12,2) not null
                             constraint cierre_caja_contado_no_negativo check (efectivo_contado >= 0),
  diferencia                 numeric(12,2) not null,
  observacion                text
                             constraint cierre_caja_observacion_valida
                             check (btrim(observacion) <> '' and length(observacion) <= 300),
  created_at                 timestamptz not null default now(),
  created_by                 uuid
                             references auth.users (id) on delete restrict,
  updated_at                 timestamptz not null default now(),
  constraint cierre_caja_sesion_numero_unico unique (sesion_id, numero),
  constraint cierre_caja_esperado_cuadra check (
    efectivo_esperado = fondo_inicial + pagos_efectivo - devoluciones_efectivo - egresos_efectivo + ingresos_efectivo
  ),
  constraint cierre_caja_diferencia_cuadra check (diferencia = efectivo_contado - efectivo_esperado)
);
comment on table public.cierre_caja is 'Cuadre de cada cierre de una sesión de caja (RF-19, RF-20). Una sesión reabierta y vuelta a cerrar tiene varios (numero 1, 2, ...); el vigente es el de mayor numero. Se crea con public.cerrar_caja(); es histórico: no se edita ni se borra.';
comment on column public.cierre_caja.numero is 'Ordinal del cierre dentro de la sesión (1 = primer cierre; sube con cada reapertura y nuevo cierre).';
comment on column public.cierre_caja.pagos_efectivo is 'Suma de los pagos en EFECTIVO vigentes de la sesión (USD).';
comment on column public.cierre_caja.pagos_transferencia is 'Suma de los pagos por TRANSFERENCIA vigentes de la sesión (USD). No entra en el efectivo esperado; va en el reporte por método.';
comment on column public.cierre_caja.devoluciones_efectivo is 'Suma de las devoluciones en EFECTIVO de la sesión (USD).';
comment on column public.cierre_caja.devoluciones_transferencia is 'Suma de las devoluciones por TRANSFERENCIA de la sesión (USD). No entra en el efectivo esperado.';
comment on column public.cierre_caja.egresos_efectivo is 'Egresos de caja chica en efectivo de la sesión (M5-01; 0 hasta entonces).';
comment on column public.cierre_caja.ingresos_efectivo is 'Ingresos extraordinarios en efectivo de la sesión (M5-01; 0 hasta entonces).';
comment on column public.cierre_caja.efectivo_esperado is 'fondo_inicial + pagos_efectivo − devoluciones_efectivo − egresos_efectivo + ingresos_efectivo.';
comment on column public.cierre_caja.efectivo_contado is 'Suma del arqueo por denominación (conteo_denominacion).';
comment on column public.cierre_caja.diferencia is 'efectivo_contado − efectivo_esperado: negativa = faltante, positiva = sobrante, 0 = cuadra.';
comment on column public.cierre_caja.observacion is 'Comentario opcional del cajero al cerrar (p. ej. explicación del faltante).';

create index cierre_caja_created_by_idx on public.cierre_caja (created_by) where created_by is not null;
create index cierre_caja_created_at_idx on public.cierre_caja (created_at);

create trigger cierre_caja_set_updated_at
  before update on public.cierre_caja
  for each row execute function app.tg_set_updated_at();

-- -----------------------------------------------------------------------------
-- Conteo por denominación (arqueo)
-- -----------------------------------------------------------------------------
create table public.conteo_denominacion (
  id           bigint generated always as identity primary key,
  cierre_id    bigint not null
               references public.cierre_caja (id) on delete restrict,
  tipo         text not null
               constraint conteo_denominacion_tipo_valido check (tipo in ('BILLETE', 'MONEDA')),
  denominacion numeric(12,2) not null,
  cantidad     integer not null
               constraint conteo_denominacion_cantidad_valida check (cantidad between 0 and 100000),
  subtotal     numeric(12,2) generated always as (denominacion * cantidad) stored,
  created_at   timestamptz not null default now(),
  created_by   uuid
               references auth.users (id) on delete restrict,
  updated_at   timestamptz not null default now(),
  constraint conteo_denominacion_valida check (
    (tipo = 'BILLETE' and denominacion in (100, 50, 20, 10, 5, 2, 1))
    or (tipo = 'MONEDA' and denominacion in (1, 0.50, 0.25, 0.10, 0.05, 0.01))
  ),
  constraint conteo_denominacion_unica unique (cierre_id, tipo, denominacion)
);
comment on table public.conteo_denominacion is 'Arqueo de un cierre de caja: cuántos billetes y monedas de cada denominación se contaron (RF-19). Siempre las 13 denominaciones (las no contadas con cantidad 0). Histórico: no se edita ni se borra.';
comment on column public.conteo_denominacion.tipo is 'BILLETE | MONEDA (el dólar existe en billete y en moneda).';
comment on column public.conteo_denominacion.denominacion is 'Valor nominal en USD: billetes 100, 50, 20, 10, 5, 2, 1; monedas 1, 0.50, 0.25, 0.10, 0.05, 0.01.';
comment on column public.conteo_denominacion.subtotal is 'denominacion × cantidad (USD).';

create index conteo_denominacion_created_by_idx on public.conteo_denominacion (created_by) where created_by is not null;

create trigger conteo_denominacion_set_updated_at
  before update on public.conteo_denominacion
  for each row execute function app.tg_set_updated_at();

-- -----------------------------------------------------------------------------
-- Reapertura de caja (solo admin, con motivo)
-- -----------------------------------------------------------------------------
create table public.reapertura_caja (
  id         bigint generated always as identity primary key,
  sesion_id  bigint not null
             references public.sesion_caja (id) on delete restrict,
  cierre_id  bigint not null
             references public.cierre_caja (id) on delete restrict,
  motivo     text not null
             constraint reapertura_caja_motivo_valido check (btrim(motivo) <> '' and length(motivo) <= 300),
  created_at timestamptz not null default now(),
  created_by uuid
             references auth.users (id) on delete restrict,
  updated_at timestamptz not null default now(),
  constraint reapertura_caja_cierre_unico unique (cierre_id)
);
comment on table public.reapertura_caja is 'Reapertura de una sesión de caja CERRADA por el admin, con motivo (RF-21). Una por cierre (el cierre que se deja sin efecto). Se crea con public.reabrir_caja(); histórica.';
comment on column public.reapertura_caja.cierre_id is 'Cierre que se reabre (el vigente de la sesión en ese momento).';
comment on column public.reapertura_caja.motivo is 'Motivo de la reapertura (obligatorio).';

create index reapertura_caja_sesion_id_idx on public.reapertura_caja (sesion_id);
create index reapertura_caja_created_by_idx on public.reapertura_caja (created_by) where created_by is not null;

create trigger reapertura_caja_set_updated_at
  before update on public.reapertura_caja
  for each row execute function app.tg_set_updated_at();

-- Los tres son registros históricos: tampoco se editan (ni con service_role).
create trigger cierre_caja_sin_update
  before update on public.cierre_caja
  for each statement execute function app.tg_bloquear_modificacion();
create trigger conteo_denominacion_sin_update
  before update on public.conteo_denominacion
  for each statement execute function app.tg_bloquear_modificacion();
create trigger reapertura_caja_sin_update
  before update on public.reapertura_caja
  for each statement execute function app.tg_bloquear_modificacion();

-- -----------------------------------------------------------------------------
-- Bloqueo post-cierre
-- -----------------------------------------------------------------------------
-- Rechaza insertar o modificar un movimiento (pago, devolución; en M5-01
-- egreso e ingreso) de una sesión CERRADA. Es la red de seguridad: las RPC de
-- cobro y anulación ya exigen una sesión ABIERTA/REABIERTA de hoy.
-- SECURITY DEFINER: lee sesion_caja sin depender de la RLS del que escribe
-- (Recepción solo ve sus sesiones; un movimiento siempre debe validarse).
create function app.tg_bloquear_sesion_cerrada()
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
comment on function app.tg_bloquear_sesion_cerrada() is 'Trigger BEFORE INSERT OR UPDATE FOR EACH ROW de los movimientos de caja (pago, devolucion; M5-01: egresos e ingresos). Rechaza con P0001 CAJA_CERRADA si la sesión (nueva o anterior) está CERRADA.';

create trigger pago_bloquear_sesion_cerrada
  before insert or update on public.pago
  for each row execute function app.tg_bloquear_sesion_cerrada();
create trigger devolucion_bloquear_sesion_cerrada
  before insert or update on public.devolucion
  for each row execute function app.tg_bloquear_sesion_cerrada();

-- -----------------------------------------------------------------------------
-- Fórmula del cuadre
-- -----------------------------------------------------------------------------
-- Puntos de extensión para M5-01 (egresos de caja chica e ingresos
-- extraordinarios). Hasta entonces suman 0.
create function app.egresos_efectivo_sesion(p_sesion_id bigint)
returns numeric
language sql
stable
set search_path = ''
as $$ select 0::numeric(12,2) $$;
comment on function app.egresos_efectivo_sesion(bigint) is 'Egresos de caja chica en efectivo de la sesión. Hoy 0; M5-01 la reemplaza (CREATE OR REPLACE) con la suma de su tabla de egresos.';

create function app.ingresos_efectivo_sesion(p_sesion_id bigint)
returns numeric
language sql
stable
set search_path = ''
as $$ select 0::numeric(12,2) $$;
comment on function app.ingresos_efectivo_sesion(bigint) is 'Ingresos extraordinarios en efectivo de la sesión. Hoy 0; M5-01 la reemplaza (CREATE OR REPLACE) con la suma de su tabla de ingresos.';

create function app.cuadre_caja(p_sesion_id bigint)
returns table (
  fondo_inicial              numeric(12,2),
  pagos_efectivo             numeric(12,2),
  pagos_transferencia        numeric(12,2),
  devoluciones_efectivo      numeric(12,2),
  devoluciones_transferencia numeric(12,2),
  egresos_efectivo           numeric(12,2),
  ingresos_efectivo          numeric(12,2),
  efectivo_esperado          numeric(12,2),
  cantidad_pagos             integer,
  cantidad_devoluciones      integer
)
language sql
stable
security definer
set search_path = ''
as $$
  with p as (
    select coalesce(sum(monto) filter (where metodo = 'EFECTIVO'), 0)      as ef,
           coalesce(sum(monto) filter (where metodo = 'TRANSFERENCIA'), 0) as tr,
           count(*)::int                                                   as n
    from public.pago
    where sesion_id = p_sesion_id and anulado_at is null
  ), d as (
    select coalesce(sum(monto) filter (where metodo = 'EFECTIVO'), 0)      as ef,
           coalesce(sum(monto) filter (where metodo = 'TRANSFERENCIA'), 0) as tr,
           count(*)::int                                                   as n
    from public.devolucion
    where sesion_id = p_sesion_id
  ), x as (
    select app.egresos_efectivo_sesion(p_sesion_id)  as egr,
           app.ingresos_efectivo_sesion(p_sesion_id) as ing
  )
  select s.fondo_inicial, p.ef, p.tr, d.ef, d.tr, x.egr, x.ing,
         s.fondo_inicial + p.ef - d.ef - x.egr + x.ing,
         p.n, d.n
  from public.sesion_caja s cross join p cross join d cross join x
  where s.id = p_sesion_id
$$;
comment on function app.cuadre_caja(bigint) is 'Cuadre de una sesión de caja: efectivo esperado = fondo + pagos en efectivo − devoluciones en efectivo − egresos de caja chica + ingresos extraordinarios en efectivo (RF-20). Pagos anulados no cuentan. Sin filas si la sesión no existe.';

-- Sesión visible para quien llama: el admin cualquiera; Recepción solo la suya.
-- Lanza NO_ENCONTRADO si no existe o no es suya (no revela sesiones ajenas).
create function app.sesion_caja_del_usuario(p_sesion_id bigint, p_bloquear boolean default false)
returns public.sesion_caja
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_sesion public.sesion_caja;
begin
  if p_bloquear then
    select s.* into v_sesion from public.sesion_caja s where s.id = p_sesion_id for update;
  else
    select s.* into v_sesion from public.sesion_caja s where s.id = p_sesion_id;
  end if;

  if v_sesion.id is null or (not app.es_admin() and v_sesion.cajero_id is distinct from auth.uid()) then
    raise exception using errcode = 'P0002', hint = 'NO_ENCONTRADO',
      message = 'No se encontró la sesión de caja.';
  end if;
  return v_sesion;
end;
$$;
comment on function app.sesion_caja_del_usuario(bigint, boolean) is 'Sesión de caja si quien llama puede verla (admin: todas; recepción: las suyas), opcionalmente bloqueada FOR UPDATE. Lanza P0002 NO_ENCONTRADO en otro caso.';

create function app.cuadre_json(p_sesion public.sesion_caja)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'sesion_id', p_sesion.id,
    'cajero_id', p_sesion.cajero_id,
    'cajero', (select u.nombre from public.perfil_usuario u where u.id = p_sesion.cajero_id),
    'jornada', p_sesion.jornada,
    'estado', p_sesion.estado,
    'abierta_at', p_sesion.abierta_at,
    'cerrada_at', p_sesion.cerrada_at,
    'fondo_inicial', c.fondo_inicial,
    'pagos_efectivo', c.pagos_efectivo,
    'pagos_transferencia', c.pagos_transferencia,
    'devoluciones_efectivo', c.devoluciones_efectivo,
    'devoluciones_transferencia', c.devoluciones_transferencia,
    'egresos_efectivo', c.egresos_efectivo,
    'ingresos_efectivo', c.ingresos_efectivo,
    'efectivo_esperado', c.efectivo_esperado,
    'cantidad_pagos', c.cantidad_pagos,
    'cantidad_devoluciones', c.cantidad_devoluciones
  )
  from app.cuadre_caja(p_sesion.id) c
$$;
comment on function app.cuadre_json(public.sesion_caja) is 'Cuadre de la sesión en jsonb (lo devuelven cuadre_caja y cerrar_caja).';

-- -----------------------------------------------------------------------------
-- RPC cuadre_caja (vista previa para la pantalla de arqueo)
-- -----------------------------------------------------------------------------
create function public.cuadre_caja(p_sesion_id bigint)
returns jsonb
language plpgsql
volatile -- exigir_rol lanza excepciones (convenciones §5)
security definer
set search_path = ''
as $$
declare
  v_sesion public.sesion_caja;
begin
  perform app.exigir_rol('admin', 'recepcion');
  v_sesion := app.sesion_caja_del_usuario(p_sesion_id);
  return app.cuadre_json(v_sesion);
end;
$$;
comment on function public.cuadre_caja(bigint) is 'Cuadre en vivo de una sesión de caja (efectivo esperado y resumen por método), para la pantalla de arqueo. Roles: admin (cualquier sesión), recepción (las suyas). Devuelve {sesion_id, cajero_id, cajero, jornada, estado, abierta_at, cerrada_at, fondo_inicial, pagos_efectivo, pagos_transferencia, devoluciones_efectivo, devoluciones_transferencia, egresos_efectivo, ingresos_efectivo, efectivo_esperado, cantidad_pagos, cantidad_devoluciones}.';

-- -----------------------------------------------------------------------------
-- RPC cerrar_caja
-- -----------------------------------------------------------------------------
create function public.cerrar_caja(p_sesion_id bigint, p_conteo jsonb, p_observacion text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_obs      text := nullif(btrim(regexp_replace(p_observacion, '\s+', ' ', 'g')), '');
  v_sesion   public.sesion_caja;
  v_item     jsonb;
  v_tipo     text;
  v_den_txt  text;
  v_den      numeric;
  v_cant_txt text;
  v_vistos   text[] := '{}';
  v_clave    text;
  v_numero   smallint;
  v_cierre   public.cierre_caja;
  v_filas    jsonb;
  v_contado  numeric(12,2);
  v_actor    uuid := app.actor_actual();
  v_ahora    timestamptz := now();
begin
  perform app.exigir_rol('admin', 'recepcion');

  -- FOR UPDATE: espera a que terminen los cobros y anulaciones en curso (que
  -- toman la sesión FOR SHARE) y luego ya no entra ninguno.
  v_sesion := app.sesion_caja_del_usuario(p_sesion_id, true);
  if v_sesion.estado = 'CERRADA' then
    raise exception using errcode = 'P0001', hint = 'CAJA_CERRADA',
      message = 'Esta caja ya está cerrada.';
  end if;

  if length(v_obs) > 300 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'La observación puede tener hasta 300 caracteres.';
  end if;

  -- Validar el conteo antes de escribir nada.
  if p_conteo is null or jsonb_typeof(p_conteo) <> 'array' then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El conteo de billetes y monedas no es válido.';
  end if;
  if jsonb_array_length(p_conteo) > 13 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El conteo tiene más denominaciones de las que existen.';
  end if;

  for v_item in select e from jsonb_array_elements(p_conteo) e loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
        message = 'El conteo de billetes y monedas no es válido.';
    end if;

    v_tipo    := upper(btrim(v_item ->> 'tipo'));
    -- Explícito: con tipo NULL la comprobación de denominación daría NULL y no lanzaría.
    if v_tipo is null or v_tipo not in ('BILLETE', 'MONEDA') then
      raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
        message = 'Tipo no válido en el conteo (BILLETE o MONEDA).';
    end if;
    v_den_txt := btrim(v_item ->> 'denominacion');
    if v_den_txt is null or v_den_txt !~ '^[0-9]{1,3}(\.[0-9]{1,2})?$' then
      raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
        message = 'Denominación no válida en el conteo.';
    end if;
    v_den := v_den_txt::numeric;
    if not ((v_tipo = 'BILLETE' and v_den in (100, 50, 20, 10, 5, 2, 1))
            or (v_tipo = 'MONEDA' and v_den in (1, 0.50, 0.25, 0.10, 0.05, 0.01))) then
      raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
        message = format('Denominación no válida en el conteo: %s de $%s.',
                         coalesce(lower(v_tipo), 'tipo desconocido'), to_char(v_den, 'FM990.00'));
    end if;

    v_clave := v_tipo || ':' || v_den::numeric(12,2)::text;
    if v_clave = any (v_vistos) then
      raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
        message = format('La denominación %s de $%s está repetida en el conteo.',
                         lower(v_tipo), to_char(v_den, 'FM990.00'));
    end if;
    v_vistos := v_vistos || v_clave;

    v_cant_txt := btrim(v_item ->> 'cantidad');
    if v_cant_txt is null or v_cant_txt !~ '^[0-9]{1,6}$' or v_cant_txt::int > 100000 then
      raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
        message = 'La cantidad de cada billete o moneda debe ser un número entero entre 0 y 100000.';
    end if;
  end loop;

  select coalesce(max(c.numero), 0) + 1 into v_numero
  from public.cierre_caja c where c.sesion_id = p_sesion_id;

  -- Conteo normalizado: las 13 denominaciones (las no informadas con 0). El
  -- contado sale de estas mismas filas, así el total del cierre y su arqueo
  -- no pueden divergir.
  select jsonb_agg(jsonb_build_object('tipo', d.tipo, 'denominacion', d.denominacion, 'cantidad',
           coalesce((
             select btrim(e ->> 'cantidad')::int
             from jsonb_array_elements(p_conteo) e
             where upper(btrim(e ->> 'tipo')) = d.tipo
               and btrim(e ->> 'denominacion')::numeric = d.denominacion
           ), 0)) order by d.orden)
  into v_filas
  from (values ('BILLETE', 100::numeric, 1), ('BILLETE', 50, 2), ('BILLETE', 20, 3), ('BILLETE', 10, 4),
               ('BILLETE', 5, 5), ('BILLETE', 2, 6), ('BILLETE', 1, 7),
               ('MONEDA', 1, 8), ('MONEDA', 0.50, 9), ('MONEDA', 0.25, 10), ('MONEDA', 0.10, 11),
               ('MONEDA', 0.05, 12), ('MONEDA', 0.01, 13)) d (tipo, denominacion, orden);

  select coalesce(sum((f ->> 'denominacion')::numeric * (f ->> 'cantidad')::int), 0)
  into v_contado
  from jsonb_array_elements(v_filas) f;

  insert into public.cierre_caja (
    sesion_id, numero, fondo_inicial, pagos_efectivo, pagos_transferencia,
    devoluciones_efectivo, devoluciones_transferencia, egresos_efectivo, ingresos_efectivo,
    efectivo_esperado, efectivo_contado, diferencia, observacion, created_at, created_by)
  select p_sesion_id, v_numero, c.fondo_inicial, c.pagos_efectivo, c.pagos_transferencia,
         c.devoluciones_efectivo, c.devoluciones_transferencia, c.egresos_efectivo, c.ingresos_efectivo,
         c.efectivo_esperado, v_contado, v_contado - c.efectivo_esperado, v_obs, v_ahora, v_actor
  from app.cuadre_caja(p_sesion_id) c
  returning * into v_cierre;

  insert into public.conteo_denominacion (cierre_id, tipo, denominacion, cantidad, created_at, created_by)
  select v_cierre.id, f ->> 'tipo', (f ->> 'denominacion')::numeric, (f ->> 'cantidad')::int, v_ahora, v_actor
  from jsonb_array_elements(v_filas) with ordinality as x (f, n)
  order by x.n;

  -- Garantía final: el contado del cierre es la suma de su arqueo guardado.
  if v_cierre.efectivo_contado is distinct from (
    select sum(c.subtotal) from public.conteo_denominacion c where c.cierre_id = v_cierre.id
  ) then
    raise exception using errcode = 'P0001', hint = 'ESTADO_INVALIDO',
      message = 'El total contado no coincide con el detalle del arqueo. Intente de nuevo.';
  end if;

  update public.sesion_caja s
  set estado = 'CERRADA', cerrada_at = v_ahora, cerrada_por = v_actor
  where s.id = p_sesion_id
  returning * into v_sesion;

  return app.cuadre_json(v_sesion) || jsonb_build_object(
    'cierre_id', v_cierre.id,
    'numero', v_cierre.numero,
    'efectivo_contado', v_cierre.efectivo_contado,
    'diferencia', v_cierre.diferencia,
    'resultado', case when v_cierre.diferencia < 0 then 'FALTANTE'
                      when v_cierre.diferencia > 0 then 'SOBRANTE'
                      else 'CUADRA' end,
    'observacion', v_cierre.observacion,
    'conteo', (
      select jsonb_agg(jsonb_build_object(
               'tipo', c.tipo, 'denominacion', c.denominacion, 'cantidad', c.cantidad, 'subtotal', c.subtotal)
             order by c.id)
      from public.conteo_denominacion c where c.cierre_id = v_cierre.id
    )
  );
end;
$$;
comment on function public.cerrar_caja(bigint, jsonb, text) is 'Cierra una sesión de caja ABIERTA o REABIERTA con el arqueo por denominación (RF-19, RF-20). p_conteo: [{tipo: BILLETE|MONEDA, denominacion: "20", cantidad: 3}] (las no informadas cuentan 0). Calcula el efectivo esperado, guarda contado y diferencia en cierre_caja y bloquea la sesión. Roles: admin (cualquier sesión), recepción (la suya). Devuelve el cuadre más {cierre_id, numero, efectivo_contado, diferencia, resultado: FALTANTE|SOBRANTE|CUADRA, observacion, conteo}.';

-- -----------------------------------------------------------------------------
-- RPC reabrir_caja (solo admin)
-- -----------------------------------------------------------------------------
create function public.reabrir_caja(p_sesion_id bigint, p_motivo text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_motivo    text := nullif(btrim(regexp_replace(p_motivo, '\s+', ' ', 'g')), '');
  v_sesion    public.sesion_caja;
  v_cierre_id bigint;
  v_reap      public.reapertura_caja;
begin
  perform app.exigir_rol('admin');

  if v_motivo is null then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Indique el motivo de la reapertura.';
  end if;
  if length(v_motivo) > 300 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El motivo de la reapertura puede tener hasta 300 caracteres.';
  end if;

  v_sesion := app.sesion_caja_del_usuario(p_sesion_id, true);
  if v_sesion.estado <> 'CERRADA' then
    raise exception using errcode = 'P0001', hint = 'ESTADO_INVALIDO',
      message = 'Solo se puede reabrir una caja cerrada.';
  end if;

  select c.id into v_cierre_id
  from public.cierre_caja c where c.sesion_id = p_sesion_id
  order by c.numero desc limit 1;

  insert into public.reapertura_caja (sesion_id, cierre_id, motivo, created_by)
  values (p_sesion_id, v_cierre_id, v_motivo, app.actor_actual())
  returning * into v_reap;

  update public.sesion_caja s
  set estado = 'REABIERTA', cerrada_at = null, cerrada_por = null
  where s.id = p_sesion_id
  returning * into v_sesion;

  return jsonb_build_object(
    'sesion_id', v_sesion.id,
    'jornada', v_sesion.jornada,
    'estado', v_sesion.estado,
    'reapertura_id', v_reap.id,
    'cierre_id', v_reap.cierre_id,
    'motivo', v_reap.motivo,
    'reabierta_at', v_reap.created_at
  );
end;
$$;
comment on function public.reabrir_caja(bigint, text) is 'Reabre una sesión de caja CERRADA (RF-21). Solo admin, con motivo obligatorio; queda en reapertura_caja y en audit_log. La sesión pasa a REABIERTA: si es de hoy, su cajero puede volver a cobrar y cerrarla de nuevo. Devuelve {sesion_id, jornada, estado, reapertura_id, cierre_id, motivo, reabierta_at}.';

-- -----------------------------------------------------------------------------
-- anular_orden: Recepción solo anula lo del día y lo que no esté en una caja
-- cerrada (requisito de la revisión de M1-09). Mismo cuerpo que en
-- 20261202210000_anulacion_devolucion.sql más las dos comprobaciones marcadas.
-- -----------------------------------------------------------------------------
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

-- -----------------------------------------------------------------------------
-- Permisos y RLS. Nadie escribe directo: solo las RPC.
-- -----------------------------------------------------------------------------
revoke execute on function
  app.tg_bloquear_sesion_cerrada(),
  app.egresos_efectivo_sesion(bigint),
  app.ingresos_efectivo_sesion(bigint),
  app.cuadre_caja(bigint),
  app.sesion_caja_del_usuario(bigint, boolean),
  app.cuadre_json(public.sesion_caja),
  public.cuadre_caja(bigint),
  public.cerrar_caja(bigint, jsonb, text),
  public.reabrir_caja(bigint, text)
from public, anon;
revoke execute on function
  app.tg_bloquear_sesion_cerrada(),
  app.egresos_efectivo_sesion(bigint),
  app.ingresos_efectivo_sesion(bigint),
  app.cuadre_caja(bigint),
  app.sesion_caja_del_usuario(bigint, boolean),
  app.cuadre_json(public.sesion_caja)
from authenticated;
grant execute on function
  public.cuadre_caja(bigint),
  public.cerrar_caja(bigint, jsonb, text),
  public.reabrir_caja(bigint, text)
to authenticated;

revoke all on public.cierre_caja, public.conteo_denominacion, public.reapertura_caja from anon, authenticated;
grant select on public.cierre_caja, public.conteo_denominacion, public.reapertura_caja to authenticated;

alter table public.cierre_caja enable row level security;
alter table public.conteo_denominacion enable row level security;
alter table public.reapertura_caja enable row level security;

-- Igual que sesion_caja: el admin todas; recepción, solo las de sus sesiones.
create policy cierre_caja_select on public.cierre_caja
  for select to authenticated
  using ((select app.es_admin()) or (
    (select app.tiene_rol('recepcion'))
    and exists (select 1 from public.sesion_caja s
                where s.id = cierre_caja.sesion_id and s.cajero_id = (select auth.uid()))
  ));

create policy conteo_denominacion_select on public.conteo_denominacion
  for select to authenticated
  using ((select app.es_admin()) or (
    (select app.tiene_rol('recepcion'))
    and exists (select 1 from public.cierre_caja c join public.sesion_caja s on s.id = c.sesion_id
                where c.id = conteo_denominacion.cierre_id and s.cajero_id = (select auth.uid()))
  ));

create policy reapertura_caja_select on public.reapertura_caja
  for select to authenticated
  using ((select app.es_admin()) or (
    (select app.tiene_rol('recepcion'))
    and exists (select 1 from public.sesion_caja s
                where s.id = reapertura_caja.sesion_id and s.cajero_id = (select auth.uid()))
  ));

select app.habilitar_auditoria('public.cierre_caja');
select app.habilitar_auditoria('public.conteo_denominacion');
select app.habilitar_auditoria('public.reapertura_caja');
