-- =============================================================================
-- M1-04 — Apertura de caja, pagos mixtos, descuento autorizado y recibo con
-- adaptador fiscal INTERNO (RF-14, RF-15, RF-16, RF-18, RF-40, RNF-04).
--   * public.sesion_caja + RPC public.abrir_caja(fondo_inicial): una sesión
--     por cajero y jornada (P-14). public.caja_actual() la consulta.
--   * public.pago (EFECTIVO | TRANSFERENCIA; la transferencia exige
--     referencia) + RPC public.registrar_pagos(orden, pagos[]): uno o varios
--     pagos en una transacción; la orden pasa a PAGADO cuando cubren el total
--     y en ese momento se emite el recibo (P-09, P-10).
--   * public.recibo (REC-000001, sin saltos, P-15) emitido por
--     app.emitir_comprobante(), que delega en el adaptador del proveedor
--     fiscal vigente (app.proveedor_fiscal() = 'INTERNO'). Punto de extensión
--     para el SRI (M7-01).
--   * RPC public.aplicar_descuento(orden, descuento, motivo): solo admin, con
--     motivo, antes del primer pago (P-12).
--   * RLS: nadie escribe directo, solo por RPC. Auditoría y sin DELETE.
-- Fuera de alcance: arqueo y cierre (M2-01), anulación y devolución (M1-09).
-- Ver docs/convenciones-bd.md §12 y docs/contratos.md §6.
-- Reversión: supabase/rollbacks/20261202180000_caja_pagos_recibo.down.sql
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Sesión de caja
-- -----------------------------------------------------------------------------
create table public.sesion_caja (
  id            bigint generated always as identity primary key,
  cajero_id     uuid not null
                references public.perfil_usuario (id) on delete restrict,
  jornada       date not null,
  fondo_inicial numeric(12,2) not null
                constraint sesion_caja_fondo_inicial_no_negativo check (fondo_inicial >= 0),
  estado        text not null default 'ABIERTA'
                constraint sesion_caja_estado_valido check (estado in ('ABIERTA', 'CERRADA', 'REABIERTA')),
  abierta_at    timestamptz not null default now(),
  cerrada_at    timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint sesion_caja_cajero_jornada_unica unique (cajero_id, jornada),
  constraint sesion_caja_cierre_completo check (estado <> 'CERRADA' or cerrada_at is not null)
);
comment on table public.sesion_caja is 'Sesión de caja de un cajero en una jornada (una por cajero y día, P-14). Se abre con public.abrir_caja(); el arqueo y el cierre son de M2-01.';
comment on column public.sesion_caja.jornada is 'Jornada (Ecuador) de la sesión: app.hoy() al abrirla.';
comment on column public.sesion_caja.fondo_inicial is 'Efectivo con el que se abre la caja (USD, RF-18).';
comment on column public.sesion_caja.estado is 'ABIERTA | CERRADA | REABIERTA (el admin reabre con motivo, M2-01). Solo se cobra con la sesión ABIERTA o REABIERTA.';

create index sesion_caja_jornada_idx on public.sesion_caja (jornada, estado);

create trigger sesion_caja_set_updated_at
  before update on public.sesion_caja
  for each row execute function app.tg_set_updated_at();

-- -----------------------------------------------------------------------------
-- Pago (uno o varios por orden: efectivo, transferencia o mixto)
-- -----------------------------------------------------------------------------
create table public.pago (
  id               bigint generated always as identity primary key,
  orden_id         bigint not null
                   references public.orden (id) on delete restrict,
  sesion_id        bigint not null
                   references public.sesion_caja (id) on delete restrict,
  metodo           text not null
                   constraint pago_metodo_valido check (metodo in ('EFECTIVO', 'TRANSFERENCIA')),
  monto            numeric(12,2) not null
                   constraint pago_monto_positivo check (monto > 0),
  referencia       text
                   constraint pago_referencia_valida check (btrim(referencia) <> '' and length(referencia) <= 100),
  anulado_at       timestamptz,
  anulado_por      uuid
                   references auth.users (id) on delete restrict,
  motivo_anulacion text
                   constraint pago_motivo_anulacion_valido
                   check (btrim(motivo_anulacion) <> '' and length(motivo_anulacion) <= 300),
  created_at       timestamptz not null default now(),
  created_by       uuid
                   references auth.users (id) on delete restrict,
  updated_at       timestamptz not null default now(),
  constraint pago_referencia_segun_metodo check (
    (metodo = 'TRANSFERENCIA') = (referencia is not null)
  ),
  constraint pago_anulacion_completa check ((anulado_at is null) = (motivo_anulacion is null))
);
comment on table public.pago is 'Pago de una orden dentro de una sesión de caja. Una orden puede tener varios (pago mixto, P-09). Se crea con public.registrar_pagos(); no se borra: se anula (M1-09).';
comment on column public.pago.metodo is 'EFECTIVO | TRANSFERENCIA.';
comment on column public.pago.monto is 'Monto cobrado (USD, > 0).';
comment on column public.pago.referencia is 'Número de comprobante de la transferencia: obligatorio si es TRANSFERENCIA, NULL si es EFECTIVO.';

create index pago_orden_id_idx on public.pago (orden_id);
create index pago_sesion_id_idx on public.pago (sesion_id, metodo);
create index pago_created_by_idx on public.pago (created_by) where created_by is not null;
create index pago_anulado_por_idx on public.pago (anulado_por) where anulado_por is not null;

create trigger pago_set_updated_at
  before update on public.pago
  for each row execute function app.tg_set_updated_at();

-- -----------------------------------------------------------------------------
-- Recibo (REC-000001, sin saltos; uno vigente por orden)
-- -----------------------------------------------------------------------------
create table public.recibo (
  id               bigint generated always as identity primary key,
  numero           text not null
                   constraint recibo_numero_formato check (numero ~ '^REC-[0-9]{6,}$'),
  orden_id         bigint not null
                   references public.orden (id) on delete restrict,
  sesion_id        bigint not null
                   references public.sesion_caja (id) on delete restrict,
  total            numeric(12,2) not null
                   constraint recibo_total_no_negativo check (total >= 0),
  proveedor_fiscal text not null
                   constraint recibo_proveedor_fiscal_valido
                   check (proveedor_fiscal = 'INTERNO' or proveedor_fiscal ~ '^SRI_[A-Z0-9_]{1,30}$'),
  ref_fiscal       text
                   constraint recibo_ref_fiscal_valida check (btrim(ref_fiscal) <> '' and length(ref_fiscal) <= 100),
  emitido_at       timestamptz not null default now(),
  emitido_por      uuid
                   references auth.users (id) on delete restrict,
  anulado_at       timestamptz,
  anulado_por      uuid
                   references auth.users (id) on delete restrict,
  motivo_anulacion text
                   constraint recibo_motivo_anulacion_valido
                   check (btrim(motivo_anulacion) <> '' and length(motivo_anulacion) <= 300),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint recibo_numero_unico unique (numero),
  constraint recibo_anulacion_completa check ((anulado_at is null) = (motivo_anulacion is null))
);
comment on table public.recibo is 'Recibo interno sin IVA (P-13) de una orden pagada. Número REC-000001 correlativo sin saltos; un recibo anulado conserva su número (P-15). Lo emite app.emitir_comprobante().';
comment on column public.recibo.numero is 'Número correlativo REC-000001 (app.contador clave ''recibo'').';
comment on column public.recibo.total is 'Total de la orden al emitir el recibo (USD).';
comment on column public.recibo.proveedor_fiscal is 'Adaptador que emitió el comprobante: INTERNO (MVP) o SRI_* (M7-01).';
comment on column public.recibo.ref_fiscal is 'Referencia del proveedor fiscal (p. ej. clave de acceso del SRI). NULL con INTERNO.';

-- Un solo recibo vigente por orden (uno anulado no impide emitir otro, M1-09).
create unique index recibo_orden_vigente_idx on public.recibo (orden_id) where anulado_at is null;
create index recibo_orden_id_idx on public.recibo (orden_id);
create index recibo_sesion_id_idx on public.recibo (sesion_id);
create index recibo_emitido_at_idx on public.recibo (emitido_at);
create index recibo_emitido_por_idx on public.recibo (emitido_por) where emitido_por is not null;
create index recibo_anulado_por_idx on public.recibo (anulado_por) where anulado_por is not null;

create trigger recibo_set_updated_at
  before update on public.recibo
  for each row execute function app.tg_set_updated_at();

-- -----------------------------------------------------------------------------
-- Helpers internos
-- -----------------------------------------------------------------------------

-- Sesión de caja abierta del usuario en la jornada de hoy, bloqueada en modo
-- compartido: el cierre (M2-01) espera a que termine el cobro en curso.
-- Lanza CAJA_NO_ABIERTA si no hay.
create function app.sesion_caja_abierta()
returns bigint
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id bigint;
begin
  select s.id into v_id
  from public.sesion_caja s
  where s.cajero_id = auth.uid()
    and s.jornada = app.hoy()
    and s.estado in ('ABIERTA', 'REABIERTA')
  for share;

  if v_id is null then
    raise exception using errcode = 'P0001', hint = 'CAJA_NO_ABIERTA',
      message = 'Abra la caja primero.';
  end if;
  return v_id;
end;
$$;
comment on function app.sesion_caja_abierta() is 'Id de la sesión de caja ABIERTA o REABIERTA del usuario en la jornada de hoy (bloqueo compartido hasta el fin de la transacción). Lanza P0001 CAJA_NO_ABIERTA si no hay.';

-- Monto en USD válido: número >= 0 con hasta 2 decimales.
create function app.monto_valido(p_monto numeric)
returns boolean
language sql
immutable
parallel safe
set search_path = ''
as $$ select p_monto is not null and p_monto >= 0 and p_monto = round(p_monto, 2) and p_monto < 10000000000 $$;
comment on function app.monto_valido(numeric) is 'true si el monto es >= 0, tiene hasta 2 decimales y cabe en NUMERIC(12,2).';

-- -----------------------------------------------------------------------------
-- Adaptador fiscal (punto de extensión para el SRI, M7-01)
-- -----------------------------------------------------------------------------
create function app.proveedor_fiscal()
returns text
language sql
stable
set search_path = ''
as $$ select 'INTERNO'::text $$;
comment on function app.proveedor_fiscal() is 'Proveedor fiscal vigente. MVP: INTERNO. M7-01 lo reemplaza (CREATE OR REPLACE) por SRI_* cuando exista el adaptador.';

-- Adaptador INTERNO: el recibo interno no se envía a nadie, no hay referencia externa.
create function app.comprobante_interno(p_recibo public.recibo)
returns text
language sql
stable
set search_path = ''
as $$ select null::text $$;
comment on function app.comprobante_interno(public.recibo) is 'Adaptador fiscal INTERNO: no envía nada; devuelve ref_fiscal NULL.';

create function app.emitir_comprobante(p_orden_id bigint, p_sesion_id bigint)
returns public.recibo
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_orden     public.orden;
  v_proveedor text := app.proveedor_fiscal();
  v_recibo    public.recibo;
begin
  select o.* into v_orden from public.orden o where o.id = p_orden_id for update;
  if v_orden.id is null then
    raise exception using errcode = 'P0002', hint = 'NO_ENCONTRADO',
      message = 'No se encontró la orden.';
  end if;
  if v_orden.estado_pago <> 'PAGADO' then
    raise exception using errcode = 'P0001', hint = 'ESTADO_INVALIDO',
      message = 'Solo se emite el recibo de una orden pagada.';
  end if;
  if exists (select 1 from public.recibo r where r.orden_id = p_orden_id and r.anulado_at is null) then
    raise exception using errcode = 'P0001', hint = 'ESTADO_INVALIDO',
      message = 'La orden ya tiene un recibo emitido.';
  end if;
  if v_proveedor not in ('INTERNO') then
    raise exception using errcode = 'P0001', hint = 'PROVEEDOR_FISCAL_NO_SOPORTADO',
      message = 'El proveedor de facturación configurado no está disponible. Avise al administrador.';
  end if;

  insert into public.recibo (numero, orden_id, sesion_id, total, proveedor_fiscal, emitido_por)
  values ('REC-' || app.con_ceros(app.siguiente_contador('recibo'), 6),
          p_orden_id, p_sesion_id, v_orden.total, v_proveedor, app.actor_actual())
  returning * into v_recibo;

  -- Despacho al adaptador del proveedor (M7-01 agrega las ramas SRI_*).
  case v_proveedor
    when 'INTERNO' then
      v_recibo.ref_fiscal := app.comprobante_interno(v_recibo);
  end case;

  if v_recibo.ref_fiscal is not null then
    update public.recibo set ref_fiscal = v_recibo.ref_fiscal where id = v_recibo.id
    returning * into v_recibo;
  end if;

  return v_recibo;
end;
$$;
comment on function app.emitir_comprobante(bigint, bigint) is 'Emite el recibo (REC-000001, sin saltos) de una orden PAGADA a través del adaptador del proveedor fiscal vigente (app.proveedor_fiscal()). Solo la llaman las RPC de cobro, dentro de su transacción.';

-- -----------------------------------------------------------------------------
-- RPC abrir_caja / caja_actual
-- -----------------------------------------------------------------------------
create function public.abrir_caja(p_fondo_inicial numeric)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_jornada date := app.hoy();
  v_sesion  public.sesion_caja;
begin
  perform app.exigir_rol('admin', 'recepcion');

  if not app.monto_valido(p_fondo_inicial) then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El fondo inicial debe ser un monto mayor o igual a cero, con hasta 2 decimales.';
  end if;

  select s.* into v_sesion from public.sesion_caja s
  where s.cajero_id = auth.uid() and s.jornada = v_jornada;
  if v_sesion.id is not null then
    if v_sesion.estado = 'CERRADA' then
      raise exception using errcode = 'P0001', hint = 'CAJA_CERRADA',
        message = 'Su caja de hoy ya se cerró. Pida al administrador que la reabra.';
    end if;
    raise exception using errcode = 'P0001', hint = 'CAJA_YA_ABIERTA',
      message = 'Ya tiene la caja abierta hoy.';
  end if;

  begin
    insert into public.sesion_caja (cajero_id, jornada, fondo_inicial)
    values (auth.uid(), v_jornada, p_fondo_inicial)
    returning * into v_sesion;
  exception when unique_violation then
    -- Doble clic: otra transacción del mismo cajero la abrió primero.
    raise exception using errcode = 'P0001', hint = 'CAJA_YA_ABIERTA',
      message = 'Ya tiene la caja abierta hoy.';
  end;

  return jsonb_build_object(
    'sesion_id', v_sesion.id,
    'jornada', v_sesion.jornada,
    'fondo_inicial', v_sesion.fondo_inicial,
    'estado', v_sesion.estado,
    'abierta_at', v_sesion.abierta_at
  );
end;
$$;
comment on function public.abrir_caja(numeric) is 'Abre la sesión de caja del usuario en la jornada de hoy con su fondo inicial (una por cajero y día). Roles: admin, recepción. Devuelve {sesion_id, jornada, fondo_inicial, estado, abierta_at}.';

create function public.caja_actual()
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

  select s.* into v_sesion from public.sesion_caja s
  where s.cajero_id = auth.uid() and s.jornada = app.hoy();
  if v_sesion.id is null then
    return null;
  end if;

  return jsonb_build_object(
    'sesion_id', v_sesion.id,
    'jornada', v_sesion.jornada,
    'fondo_inicial', v_sesion.fondo_inicial,
    'estado', v_sesion.estado,
    'abierta_at', v_sesion.abierta_at,
    'puede_cobrar', v_sesion.estado in ('ABIERTA', 'REABIERTA')
  );
end;
$$;
comment on function public.caja_actual() is 'Sesión de caja del usuario en la jornada de hoy, o NULL si no la abrió. Roles: admin, recepción. Devuelve {sesion_id, jornada, fondo_inicial, estado, abierta_at, puede_cobrar}.';

-- -----------------------------------------------------------------------------
-- RPC aplicar_descuento (solo admin, antes del primer pago)
-- -----------------------------------------------------------------------------
create function public.aplicar_descuento(p_orden_id bigint, p_descuento numeric, p_motivo text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_motivo text := nullif(btrim(regexp_replace(p_motivo, '\s+', ' ', 'g')), '');
  v_orden  public.orden;
begin
  perform app.exigir_rol('admin');

  select o.* into v_orden from public.orden o where o.id = p_orden_id for update;
  if v_orden.id is null then
    raise exception using errcode = 'P0002', hint = 'NO_ENCONTRADO',
      message = 'No se encontró la orden.';
  end if;
  if v_orden.estado_pago = 'ANULADO' then
    raise exception using errcode = 'P0001', hint = 'ORDEN_ANULADA',
      message = 'La orden está anulada.';
  end if;
  if v_orden.estado_pago = 'PAGADO' then
    raise exception using errcode = 'P0001', hint = 'ORDEN_PAGADA',
      message = 'La orden ya está pagada.';
  end if;
  if exists (select 1 from public.pago p where p.orden_id = p_orden_id and p.anulado_at is null) then
    raise exception using errcode = 'P0001', hint = 'ORDEN_CON_PAGOS',
      message = 'No se puede cambiar el descuento de una orden que ya tiene pagos registrados.';
  end if;

  if not app.monto_valido(p_descuento) or p_descuento > v_orden.subtotal then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El descuento debe ser un monto entre cero y el subtotal de la orden, con hasta 2 decimales.';
  end if;
  if p_descuento > 0 and v_motivo is null then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Indique el motivo del descuento.';
  end if;
  if length(v_motivo) > 300 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El motivo del descuento puede tener hasta 300 caracteres.';
  end if;

  update public.orden o
  set descuento                = p_descuento,
      descuento_motivo         = case when p_descuento > 0 then v_motivo end,
      descuento_autorizado_por = case when p_descuento > 0 then auth.uid() end
  where o.id = p_orden_id
  returning * into v_orden;

  return jsonb_build_object(
    'orden_id', v_orden.id,
    'codigo', v_orden.codigo,
    'subtotal', v_orden.subtotal,
    'descuento', v_orden.descuento,
    'descuento_motivo', v_orden.descuento_motivo,
    'total', v_orden.total,
    'estado_pago', v_orden.estado_pago
  );
end;
$$;
comment on function public.aplicar_descuento(bigint, numeric, text) is 'Aplica (o quita, con 0) el descuento de una orden PENDIENTE sin pagos. Solo admin (P-12): queda como autorizador. Motivo obligatorio si el descuento es mayor que 0. Devuelve {orden_id, codigo, subtotal, descuento, descuento_motivo, total, estado_pago}.';

-- -----------------------------------------------------------------------------
-- RPC registrar_pagos
-- -----------------------------------------------------------------------------
create function public.registrar_pagos(p_orden_id bigint, p_pagos jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_sesion_id bigint;
  v_orden     public.orden;
  v_pago      jsonb;
  v_metodo    text;
  v_monto_txt text;
  v_monto     numeric;
  v_ref       text;
  v_nuevos    numeric(12,2) := 0;
  v_previo    numeric(12,2);
  v_pagado    numeric(12,2);
  v_ids       bigint[] := '{}';
  v_id        bigint;
  v_recibo    public.recibo;
begin
  perform app.exigir_rol('admin', 'recepcion');

  -- Orden de bloqueo: sesión de caja (compartido) → orden → contador 'recibo'.
  v_sesion_id := app.sesion_caja_abierta();

  select o.* into v_orden from public.orden o where o.id = p_orden_id for update;
  if v_orden.id is null then
    raise exception using errcode = 'P0002', hint = 'NO_ENCONTRADO',
      message = 'No se encontró la orden.';
  end if;
  if v_orden.estado_pago = 'ANULADO' then
    raise exception using errcode = 'P0001', hint = 'ORDEN_ANULADA',
      message = 'La orden está anulada.';
  end if;
  if v_orden.estado_pago = 'PAGADO' then
    raise exception using errcode = 'P0001', hint = 'ORDEN_PAGADA',
      message = 'La orden ya está pagada.';
  end if;

  select coalesce(sum(p.monto), 0) into v_previo
  from public.pago p where p.orden_id = p_orden_id and p.anulado_at is null;

  if p_pagos is null or jsonb_typeof(p_pagos) <> 'array' then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'La lista de pagos no es válida.';
  end if;
  if jsonb_array_length(p_pagos) = 0 and v_previo < v_orden.total then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Agregue al menos un pago.';
  end if;
  if jsonb_array_length(p_pagos) > 10 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Se pueden registrar como máximo 10 pagos a la vez.';
  end if;

  -- Validar todo antes de escribir nada.
  for v_pago in select e from jsonb_array_elements(p_pagos) e loop
    if jsonb_typeof(v_pago) <> 'object' then
      raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
        message = 'La lista de pagos no es válida.';
    end if;

    v_metodo := upper(btrim(v_pago ->> 'metodo'));
    if v_metodo is null or v_metodo not in ('EFECTIVO', 'TRANSFERENCIA') then
      raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
        message = 'La forma de pago debe ser efectivo o transferencia.';
    end if;

    v_monto_txt := btrim(v_pago ->> 'monto');
    if v_monto_txt is null or v_monto_txt !~ '^[0-9]{1,10}(\.[0-9]{1,2})?$' or v_monto_txt::numeric <= 0 then
      raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
        message = 'Cada pago debe tener un monto mayor que cero, con hasta 2 decimales.';
    end if;
    v_nuevos := v_nuevos + v_monto_txt::numeric;

    v_ref := nullif(btrim(v_pago ->> 'referencia'), '');
    if v_metodo = 'TRANSFERENCIA' and v_ref is null then
      raise exception using errcode = '22023', hint = 'REFERENCIA_REQUERIDA',
        message = 'Ingrese el número de referencia de la transferencia.';
    end if;
    if length(v_ref) > 100 then
      raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
        message = 'La referencia de la transferencia puede tener hasta 100 caracteres.';
    end if;
  end loop;

  if v_previo + v_nuevos > v_orden.total then
    raise exception using errcode = 'P0001', hint = 'PAGO_EXCEDE_SALDO',
      message = format('Los pagos superan el saldo pendiente de la orden ($%s).',
                       to_char(v_orden.total - v_previo, 'FM999999999990.00'));
  end if;

  for v_pago in select e from jsonb_array_elements(p_pagos) e loop
    v_metodo := upper(btrim(v_pago ->> 'metodo'));
    v_monto  := btrim(v_pago ->> 'monto')::numeric;
    v_ref    := case when v_metodo = 'TRANSFERENCIA' then nullif(btrim(v_pago ->> 'referencia'), '') end;

    insert into public.pago (orden_id, sesion_id, metodo, monto, referencia, created_by)
    values (p_orden_id, v_sesion_id, v_metodo, v_monto, v_ref, app.actor_actual())
    returning id into v_id;
    v_ids := v_ids || v_id;
  end loop;

  v_pagado := v_previo + v_nuevos;

  if v_pagado = v_orden.total then
    update public.orden o set estado_pago = 'PAGADO' where o.id = p_orden_id
    returning * into v_orden;
    v_recibo := app.emitir_comprobante(p_orden_id, v_sesion_id);
  end if;

  return jsonb_build_object(
    'orden_id', v_orden.id,
    'codigo', v_orden.codigo,
    'estado_pago', v_orden.estado_pago,
    'total', v_orden.total,
    'pagado', v_pagado,
    'saldo', v_orden.total - v_pagado,
    'pagos', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', p.id, 'metodo', p.metodo, 'monto', p.monto, 'referencia', p.referencia)
             order by p.id)
      from public.pago p where p.id = any (v_ids)
    ), '[]'::jsonb),
    'recibo', case when v_recibo.id is null then null else jsonb_build_object(
      'recibo_id', v_recibo.id,
      'numero', v_recibo.numero,
      'total', v_recibo.total,
      'proveedor_fiscal', v_recibo.proveedor_fiscal,
      'ref_fiscal', v_recibo.ref_fiscal,
      'emitido_at', v_recibo.emitido_at
    ) end
  );
end;
$$;
comment on function public.registrar_pagos(bigint, jsonb) is 'Registra en una transacción uno o varios pagos de una orden en la sesión de caja abierta del usuario. p_pagos: [{metodo: EFECTIVO|TRANSFERENCIA, monto: "10.00", referencia (obligatoria si transferencia)}]. Si cubren el total, la orden pasa a PAGADO y se emite el recibo; si no, sigue PENDIENTE. Roles: admin, recepción. Devuelve {orden_id, codigo, estado_pago, total, pagado, saldo, pagos, recibo|null}.';

-- -----------------------------------------------------------------------------
-- Permisos y RLS. Nadie escribe directo: solo las RPC.
-- -----------------------------------------------------------------------------
revoke execute on function
  app.sesion_caja_abierta(),
  app.monto_valido(numeric),
  app.proveedor_fiscal(),
  app.comprobante_interno(public.recibo),
  app.emitir_comprobante(bigint, bigint),
  public.abrir_caja(numeric),
  public.caja_actual(),
  public.aplicar_descuento(bigint, numeric, text),
  public.registrar_pagos(bigint, jsonb)
from public, anon;
revoke execute on function
  app.sesion_caja_abierta(),
  app.monto_valido(numeric),
  app.proveedor_fiscal(),
  app.comprobante_interno(public.recibo),
  app.emitir_comprobante(bigint, bigint)
from authenticated;
grant execute on function
  public.abrir_caja(numeric),
  public.caja_actual(),
  public.aplicar_descuento(bigint, numeric, text),
  public.registrar_pagos(bigint, jsonb)
to authenticated;

revoke all on public.sesion_caja, public.pago, public.recibo from anon, authenticated;
grant select on public.sesion_caja, public.pago, public.recibo to authenticated;

alter table public.sesion_caja enable row level security;
alter table public.pago enable row level security;
alter table public.recibo enable row level security;

-- sesion_caja: el admin todas; recepción, solo las suyas (P-14).
create policy sesion_caja_select on public.sesion_caja
  for select to authenticated
  using ((select app.es_admin()) or (cajero_id = (select auth.uid()) and (select app.tiene_rol('recepcion'))));

-- pago y recibo: admin y recepción (saldo de la orden y reimpresión del recibo).
create policy pago_select on public.pago
  for select to authenticated
  using ((select app.tiene_rol('admin', 'recepcion')));

create policy recibo_select on public.recibo
  for select to authenticated
  using ((select app.tiene_rol('admin', 'recepcion')));

select app.habilitar_auditoria('public.sesion_caja');
select app.habilitar_auditoria('public.pago');
select app.habilitar_auditoria('public.recibo');
