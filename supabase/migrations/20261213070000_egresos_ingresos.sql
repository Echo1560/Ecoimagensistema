-- =============================================================================
-- M5-01 — Egresos categorizados, ingresos extraordinarios y caja chica ligada a
-- la sesión de caja (RF-22, RF-23, RF-24; P-14, P-28).
--   * public.egreso: GASTOS_FIJOS | INSUMOS_REACTIVOS | MANTENIMIENTO |
--     CAJA_CHICA, con comprobante, RUC, proveedor y fecha de pago. Solo la
--     CAJA_CHICA sale de una sesión de caja (siempre en efectivo); los demás
--     egresos (alquiler, nómina, facturas de proveedores) no tocan la caja
--     diaria (P-28).
--   * public.ingreso_extraordinario: ingresos que no son cobros de órdenes. En
--     EFECTIVO entran por la sesión abierta de quien los registra; por
--     TRANSFERENCIA no tocan la caja.
--   * El cuadre de M2-01 deja de tener stubs: app.egresos_efectivo_sesion() y
--     app.ingresos_efectivo_sesion() suman estas tablas (sin anulados).
--   * Bloqueo post-cierre: app.tg_bloquear_sesion_cerrada() ahora también
--     rechaza DELETE (decisión del Director, revisión de seguridad de M2-01) y
--     se aplica a egreso e ingreso_extraordinario.
--   * RPC: registrar_egreso, anular_egreso, registrar_ingreso_extraordinario,
--     anular_ingreso_extraordinario. Recepción solo registra y anula caja chica
--     en su sesión abierta; todo lo demás es del admin.
--   * RLS: solo SELECT; nadie escribe directo. Auditoría y sin DELETE.
-- Fuera de alcance: estado de resultados (M5-02) y UI (M5-03).
-- Ver docs/convenciones-bd.md §21 y docs/contratos.md §6.
-- Reversión: supabase/rollbacks/20261213070000_egresos_ingresos.down.sql
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Egreso
-- -----------------------------------------------------------------------------
create table public.egreso (
  id               bigint generated always as identity primary key,
  categoria        text not null
                   constraint egreso_categoria_valida
                   check (categoria in ('GASTOS_FIJOS', 'INSUMOS_REACTIVOS', 'MANTENIMIENTO', 'CAJA_CHICA')),
  concepto         text not null
                   constraint egreso_concepto_valido check (btrim(concepto) <> '' and length(concepto) <= 200),
  monto            numeric(12,2) not null
                   constraint egreso_monto_positivo check (monto > 0),
  forma_pago       text not null
                   constraint egreso_forma_pago_valida check (forma_pago in ('EFECTIVO', 'TRANSFERENCIA')),
  comprobante      text
                   constraint egreso_comprobante_valido check (btrim(comprobante) <> '' and length(comprobante) <= 60),
  ruc              text
                   constraint egreso_ruc_formato check (ruc ~ '^[0-9]{13}$'),
  proveedor_id     bigint
                   references public.proveedor (id) on delete restrict,
  fecha_pago       date not null,
  sesion_id        bigint
                   references public.sesion_caja (id) on delete restrict,
  anulado_at       timestamptz,
  anulado_por      uuid
                   references auth.users (id) on delete restrict,
  motivo_anulacion text
                   constraint egreso_motivo_anulacion_valido
                   check (btrim(motivo_anulacion) <> '' and length(motivo_anulacion) <= 300),
  created_at       timestamptz not null default now(),
  created_by       uuid
                   references auth.users (id) on delete restrict,
  updated_at       timestamptz not null default now(),
  -- La caja chica, y solo ella, sale de una sesión de caja y es en efectivo.
  constraint egreso_caja_chica_en_sesion check ((categoria = 'CAJA_CHICA') = (sesion_id is not null)),
  constraint egreso_caja_chica_efectivo check (categoria <> 'CAJA_CHICA' or forma_pago = 'EFECTIVO'),
  constraint egreso_anulacion_completa check (
    (anulado_at is null) = (motivo_anulacion is null) and (anulado_at is null) = (anulado_por is null)
  )
);
comment on table public.egreso is 'Egreso categorizado (RF-23). CAJA_CHICA sale en efectivo de la sesión de caja de quien la registra y baja el efectivo esperado del cuadre (RF-24); las demás categorías no tocan la caja diaria (P-28). Se crea con public.registrar_egreso(); no se borra: se anula con motivo (public.anular_egreso()).';
comment on column public.egreso.categoria is 'GASTOS_FIJOS (alquiler, servicios, nómina) | INSUMOS_REACTIVOS (facturas de proveedores de insumos) | MANTENIMIENTO | CAJA_CHICA (gastos menores en efectivo desde la caja del día).';
comment on column public.egreso.monto is 'Monto pagado (USD, > 0).';
comment on column public.egreso.forma_pago is 'EFECTIVO | TRANSFERENCIA. CAJA_CHICA siempre EFECTIVO.';
comment on column public.egreso.comprobante is 'Número de factura, nota de venta o recibo del gasto (opcional).';
comment on column public.egreso.ruc is 'RUC del emisor del comprobante, 13 dígitos (opcional).';
comment on column public.egreso.proveedor_id is 'Proveedor registrado (opcional; p. ej. facturas de insumos).';
comment on column public.egreso.fecha_pago is 'Fecha del pago (jornada de Ecuador). En CAJA_CHICA es la jornada de la sesión. Base del P&G (M5-02).';
comment on column public.egreso.sesion_id is 'Sesión de caja de la que salió el efectivo: obligatoria en CAJA_CHICA, NULL en las demás categorías.';

create index egreso_fecha_pago_idx on public.egreso (fecha_pago, categoria) where anulado_at is null;
create index egreso_sesion_id_idx on public.egreso (sesion_id) where sesion_id is not null;
create index egreso_proveedor_id_idx on public.egreso (proveedor_id) where proveedor_id is not null;
create index egreso_created_by_idx on public.egreso (created_by) where created_by is not null;
create index egreso_anulado_por_idx on public.egreso (anulado_por) where anulado_por is not null;

create trigger egreso_set_updated_at
  before update on public.egreso
  for each row execute function app.tg_set_updated_at();

-- -----------------------------------------------------------------------------
-- 2. Ingreso extraordinario
-- -----------------------------------------------------------------------------
create table public.ingreso_extraordinario (
  id               bigint generated always as identity primary key,
  concepto         text not null
                   constraint ingreso_extraordinario_concepto_valido
                   check (btrim(concepto) <> '' and length(concepto) <= 200),
  monto            numeric(12,2) not null
                   constraint ingreso_extraordinario_monto_positivo check (monto > 0),
  forma_pago       text not null
                   constraint ingreso_extraordinario_forma_pago_valida check (forma_pago in ('EFECTIVO', 'TRANSFERENCIA')),
  referencia       text
                   constraint ingreso_extraordinario_referencia_valida
                   check (btrim(referencia) <> '' and length(referencia) <= 100),
  fecha            date not null,
  sesion_id        bigint
                   references public.sesion_caja (id) on delete restrict,
  anulado_at       timestamptz,
  anulado_por      uuid
                   references auth.users (id) on delete restrict,
  motivo_anulacion text
                   constraint ingreso_extraordinario_motivo_anulacion_valido
                   check (btrim(motivo_anulacion) <> '' and length(motivo_anulacion) <= 300),
  created_at       timestamptz not null default now(),
  created_by       uuid
                   references auth.users (id) on delete restrict,
  updated_at       timestamptz not null default now(),
  -- En efectivo entra por una sesión de caja; por transferencia, no.
  constraint ingreso_extraordinario_efectivo_en_sesion check ((forma_pago = 'EFECTIVO') = (sesion_id is not null)),
  constraint ingreso_extraordinario_referencia_segun_forma check ((forma_pago = 'TRANSFERENCIA') = (referencia is not null)),
  constraint ingreso_extraordinario_anulacion_completa check (
    (anulado_at is null) = (motivo_anulacion is null) and (anulado_at is null) = (anulado_por is null)
  )
);
comment on table public.ingreso_extraordinario is 'Ingreso que no es cobro de una orden (RF-22): venta de material reciclado, reembolsos, etc. En EFECTIVO entra por la sesión de caja de quien lo registra y sube el efectivo esperado; por TRANSFERENCIA no toca la caja. Se crea con public.registrar_ingreso_extraordinario(); no se borra: se anula con motivo.';
comment on column public.ingreso_extraordinario.forma_pago is 'EFECTIVO (exige sesión de caja abierta) | TRANSFERENCIA (con referencia).';
comment on column public.ingreso_extraordinario.referencia is 'Número de comprobante de la transferencia: obligatorio si es TRANSFERENCIA, NULL si es EFECTIVO.';
comment on column public.ingreso_extraordinario.fecha is 'Fecha del ingreso (jornada de Ecuador). En EFECTIVO es la jornada de la sesión. Base del P&G (M5-02).';
comment on column public.ingreso_extraordinario.sesion_id is 'Sesión de caja por la que entró el efectivo: obligatoria en EFECTIVO, NULL en TRANSFERENCIA.';

create index ingreso_extraordinario_fecha_idx on public.ingreso_extraordinario (fecha) where anulado_at is null;
create index ingreso_extraordinario_sesion_id_idx on public.ingreso_extraordinario (sesion_id) where sesion_id is not null;
create index ingreso_extraordinario_created_by_idx on public.ingreso_extraordinario (created_by) where created_by is not null;
create index ingreso_extraordinario_anulado_por_idx on public.ingreso_extraordinario (anulado_por) where anulado_por is not null;

create trigger ingreso_extraordinario_set_updated_at
  before update on public.ingreso_extraordinario
  for each row execute function app.tg_set_updated_at();

-- -----------------------------------------------------------------------------
-- 3. Bloqueo post-cierre (ahora también DELETE)
-- -----------------------------------------------------------------------------
-- Mismo contrato que en M2-01; agrega DELETE (usa OLD). El DELETE ya lo
-- rechaza <tabla>_sin_delete por sentencia; esta es una segunda barrera por
-- fila si algún día se quita aquella (decisión del Director).
create or replace function app.tg_bloquear_sesion_cerrada()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_nueva    bigint;
  v_anterior bigint;
begin
  if tg_op in ('INSERT', 'UPDATE') then
    v_nueva := new.sesion_id;
  end if;
  if tg_op in ('UPDATE', 'DELETE') then
    v_anterior := old.sesion_id;
  end if;

  if exists (
    select 1 from public.sesion_caja s
    where s.estado = 'CERRADA' and s.id in (v_nueva, v_anterior)
  ) then
    raise exception using errcode = 'P0001', hint = 'CAJA_CERRADA',
      message = 'La caja de esta sesión ya se cerró. Pida al administrador que la reabra.',
      detail = format('%s en %I.%I', tg_op, tg_table_schema, tg_table_name);
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;
comment on function app.tg_bloquear_sesion_cerrada() is 'Trigger BEFORE INSERT OR UPDATE [OR DELETE] FOR EACH ROW de los movimientos de caja (pago, devolucion, egreso, ingreso_extraordinario). Rechaza con P0001 CAJA_CERRADA si la sesión (nueva o anterior) está CERRADA. Las filas sin sesión (egresos que no son caja chica, ingresos por transferencia) pasan.';
revoke execute on function app.tg_bloquear_sesion_cerrada() from public, anon, authenticated;

create trigger egreso_bloquear_sesion_cerrada
  before insert or update or delete on public.egreso
  for each row execute function app.tg_bloquear_sesion_cerrada();
create trigger ingreso_extraordinario_bloquear_sesion_cerrada
  before insert or update or delete on public.ingreso_extraordinario
  for each row execute function app.tg_bloquear_sesion_cerrada();

-- -----------------------------------------------------------------------------
-- 4. Cuadre: reemplazo de los stubs de M2-01
-- -----------------------------------------------------------------------------
create or replace function app.egresos_efectivo_sesion(p_sesion_id bigint)
returns numeric
language sql
stable
set search_path = ''
as $$
  select coalesce(sum(e.monto), 0)::numeric(12,2)
  from public.egreso e
  where e.sesion_id = p_sesion_id
    and e.categoria = 'CAJA_CHICA'
    and e.forma_pago = 'EFECTIVO'
    and e.anulado_at is null
$$;
comment on function app.egresos_efectivo_sesion(bigint) is 'Egresos de caja chica en efectivo, sin anular, de la sesión (M5-01). Entra restando en app.cuadre_caja().';

create or replace function app.ingresos_efectivo_sesion(p_sesion_id bigint)
returns numeric
language sql
stable
set search_path = ''
as $$
  select coalesce(sum(i.monto), 0)::numeric(12,2)
  from public.ingreso_extraordinario i
  where i.sesion_id = p_sesion_id
    and i.forma_pago = 'EFECTIVO'
    and i.anulado_at is null
$$;
comment on function app.ingresos_efectivo_sesion(bigint) is 'Ingresos extraordinarios en efectivo, sin anular, de la sesión (M5-01). Entra sumando en app.cuadre_caja().';

-- Revisión de seguridad de M2-01: CREATE OR REPLACE conserva los permisos,
-- pero se revocan otra vez de forma explícita.
revoke execute on function
  app.egresos_efectivo_sesion(bigint),
  app.ingresos_efectivo_sesion(bigint)
from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 5. Helpers internos
-- -----------------------------------------------------------------------------
-- Texto libre normalizado (espacios colapsados; '' → NULL).
create function app.texto_normalizado(p_texto text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$ select nullif(btrim(regexp_replace(p_texto, '\s+', ' ', 'g')), '') $$;
comment on function app.texto_normalizado(text) is 'btrim + espacios colapsados; cadena vacía → NULL.';

-- Valida y normaliza el motivo de anulación (obligatorio, hasta 300).
create function app.motivo_anulacion_valido(p_motivo text)
returns text
language plpgsql
volatile -- lanza excepciones (convenciones §5)
set search_path = ''
as $$
declare
  v_motivo text := app.texto_normalizado(p_motivo);
begin
  if v_motivo is null then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Indique el motivo de la anulación.';
  end if;
  if length(v_motivo) > 300 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El motivo de la anulación puede tener hasta 300 caracteres.';
  end if;
  return v_motivo;
end;
$$;
comment on function app.motivo_anulacion_valido(text) is 'Motivo de anulación normalizado; lanza 22023 DATO_INVALIDO si falta o pasa de 300 caracteres.';

-- Monto del movimiento: > 0, hasta 2 decimales.
create function app.exigir_monto_positivo(p_monto numeric)
returns void
language plpgsql
volatile
set search_path = ''
as $$
begin
  if not app.monto_valido(p_monto) or p_monto = 0 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El monto debe ser mayor que 0 y tener hasta 2 decimales.';
  end if;
end;
$$;
comment on function app.exigir_monto_positivo(numeric) is 'Lanza 22023 DATO_INVALIDO si el monto no es > 0 con hasta 2 decimales.';

-- Concepto obligatorio, hasta 200.
create function app.concepto_valido(p_concepto text)
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v text := app.texto_normalizado(p_concepto);
begin
  if v is null then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Indique el concepto.';
  end if;
  if length(v) > 200 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El concepto puede tener hasta 200 caracteres.';
  end if;
  return v;
end;
$$;
comment on function app.concepto_valido(text) is 'Concepto normalizado; lanza 22023 DATO_INVALIDO si falta o pasa de 200 caracteres.';

-- Fecha de un movimiento sin sesión: obligatoria, no futura (jornada de Ecuador).
create function app.fecha_movimiento_valida(p_fecha date)
returns date
language plpgsql
volatile
set search_path = ''
as $$
begin
  if p_fecha is null then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Indique la fecha.';
  end if;
  if p_fecha > app.hoy() then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'La fecha no puede ser futura.';
  end if;
  return p_fecha;
end;
$$;
comment on function app.fecha_movimiento_valida(date) is 'Lanza 22023 DATO_INVALIDO si la fecha falta o es posterior a app.hoy().';

-- Sesión de un movimiento a anular: bloqueo compartido (el cierre espera) y
-- error claro si ya está cerrada (el trigger es la red de seguridad).
create function app.sesion_movimiento_editable(p_sesion_id bigint)
returns public.sesion_caja
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_sesion public.sesion_caja;
begin
  select s.* into v_sesion from public.sesion_caja s where s.id = p_sesion_id for share;
  if v_sesion.estado = 'CERRADA' then
    raise exception using errcode = 'P0001', hint = 'CAJA_CERRADA',
      message = 'La caja de esta sesión ya se cerró. Pida al administrador que la reabra.';
  end if;
  return v_sesion;
end;
$$;
comment on function app.sesion_movimiento_editable(bigint) is 'Toma la sesión FOR SHARE (cerrar_caja espera) y lanza P0001 CAJA_CERRADA si está CERRADA.';

create function app.egreso_json(p public.egreso)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p.id,
    'categoria', p.categoria,
    'concepto', p.concepto,
    'monto', p.monto,
    'forma_pago', p.forma_pago,
    'comprobante', p.comprobante,
    'ruc', p.ruc,
    'proveedor_id', p.proveedor_id,
    'proveedor', (select pr.nombre from public.proveedor pr where pr.id = p.proveedor_id),
    'fecha_pago', p.fecha_pago,
    'sesion_id', p.sesion_id,
    'anulado_at', p.anulado_at,
    'motivo_anulacion', p.motivo_anulacion,
    'created_at', p.created_at
  )
$$;
comment on function app.egreso_json(public.egreso) is 'Egreso en jsonb (respuesta de registrar_egreso y anular_egreso).';

create function app.ingreso_extraordinario_json(p public.ingreso_extraordinario)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p.id,
    'concepto', p.concepto,
    'monto', p.monto,
    'forma_pago', p.forma_pago,
    'referencia', p.referencia,
    'fecha', p.fecha,
    'sesion_id', p.sesion_id,
    'anulado_at', p.anulado_at,
    'motivo_anulacion', p.motivo_anulacion,
    'created_at', p.created_at
  )
$$;
comment on function app.ingreso_extraordinario_json(public.ingreso_extraordinario) is 'Ingreso extraordinario en jsonb (respuesta de sus RPC).';

-- -----------------------------------------------------------------------------
-- 6. RPC registrar_egreso
-- -----------------------------------------------------------------------------
create function public.registrar_egreso(
  p_categoria    text,
  p_concepto     text,
  p_monto        numeric,
  p_forma_pago   text default 'EFECTIVO',
  p_fecha_pago   date default null,
  p_proveedor_id bigint default null,
  p_comprobante  text default null,
  p_ruc          text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_categoria   text := upper(btrim(p_categoria));
  v_forma       text := upper(btrim(p_forma_pago));
  v_concepto    text;
  v_comprobante text := app.texto_normalizado(p_comprobante);
  v_ruc         text := app.texto_normalizado(p_ruc);
  v_sesion_id   bigint;
  v_fecha       date;
  v_egreso      public.egreso;
begin
  perform app.exigir_rol('admin', 'recepcion');

  if v_categoria is null
     or v_categoria not in ('GASTOS_FIJOS', 'INSUMOS_REACTIVOS', 'MANTENIMIENTO', 'CAJA_CHICA') then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Categoría de egreso no válida.';
  end if;

  -- Recepción solo registra caja chica (RF-24); el resto es del admin.
  if v_categoria <> 'CAJA_CHICA' and not app.es_admin() then
    raise exception using errcode = '42501',
      message = 'No tiene permisos para realizar esta operación.';
  end if;

  v_concepto := app.concepto_valido(p_concepto);
  perform app.exigir_monto_positivo(p_monto);

  if v_forma is null or v_forma not in ('EFECTIVO', 'TRANSFERENCIA') then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Forma de pago no válida (EFECTIVO o TRANSFERENCIA).';
  end if;
  if v_comprobante is not null and length(v_comprobante) > 60 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El número de comprobante puede tener hasta 60 caracteres.';
  end if;
  if v_ruc is not null and v_ruc !~ '^[0-9]{13}$' then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El RUC debe tener 13 dígitos.';
  end if;
  if p_proveedor_id is not null
     and not exists (select 1 from public.proveedor p where p.id = p_proveedor_id and p.activo) then
    raise exception using errcode = 'P0001', hint = 'PROVEEDOR_NO_DISPONIBLE',
      message = 'El proveedor no existe o está desactivado.';
  end if;

  if v_categoria = 'CAJA_CHICA' then
    if v_forma <> 'EFECTIVO' then
      raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
        message = 'La caja chica solo se paga en efectivo.';
    end if;
    -- La sesión ABIERTA/REABIERTA de hoy de quien registra, FOR SHARE (el
    -- cierre espera a este egreso). La fecha es la de la jornada.
    v_sesion_id := app.sesion_caja_abierta();
    v_fecha := app.hoy();
  else
    v_fecha := app.fecha_movimiento_valida(coalesce(p_fecha_pago, app.hoy()));
  end if;

  insert into public.egreso (
    categoria, concepto, monto, forma_pago, comprobante, ruc, proveedor_id,
    fecha_pago, sesion_id, created_by)
  values (
    v_categoria, v_concepto, p_monto, v_forma, v_comprobante, v_ruc, p_proveedor_id,
    v_fecha, v_sesion_id, app.actor_actual())
  returning * into v_egreso;

  return app.egreso_json(v_egreso);
end;
$$;
comment on function public.registrar_egreso(text, text, numeric, text, date, bigint, text, text) is 'Registra un egreso (RF-23, RF-24). CAJA_CHICA: admin o recepción, en efectivo, sale de la sesión de caja abierta de hoy de quien registra (CAJA_NO_ABIERTA si no hay) y baja el efectivo esperado; fecha_pago = hoy. GASTOS_FIJOS | INSUMOS_REACTIVOS | MANTENIMIENTO: solo admin, sin sesión (no tocan la caja diaria), fecha_pago no futura (por defecto hoy). Proveedor opcional y activo (PROVEEDOR_NO_DISPONIBLE). Devuelve el egreso {id, categoria, concepto, monto, forma_pago, comprobante, ruc, proveedor_id, proveedor, fecha_pago, sesion_id, anulado_at, motivo_anulacion, created_at}.';

-- -----------------------------------------------------------------------------
-- 7. RPC anular_egreso
-- -----------------------------------------------------------------------------
create function public.anular_egreso(p_egreso_id bigint, p_motivo text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_motivo   text;
  v_es_admin boolean;
  v_egreso   public.egreso;
  v_sesion   public.sesion_caja;
begin
  perform app.exigir_rol('admin', 'recepcion');
  v_es_admin := app.es_admin();
  v_motivo := app.motivo_anulacion_valido(p_motivo);

  -- Orden de bloqueo igual que el cobro: sesión (FOR SHARE) → egreso (FOR UPDATE).
  select e.* into v_egreso from public.egreso e where e.id = p_egreso_id;
  if v_egreso.id is null then
    raise exception using errcode = 'P0002', hint = 'NO_ENCONTRADO',
      message = 'No se encontró el egreso.';
  end if;

  -- Recepción: solo su caja chica, en su sesión de hoy. No revela egresos
  -- ajenos.
  if not v_es_admin and (
       v_egreso.categoria <> 'CAJA_CHICA'
       or not exists (select 1 from public.sesion_caja s
                      where s.id = v_egreso.sesion_id and s.cajero_id = auth.uid())) then
    raise exception using errcode = 'P0002', hint = 'NO_ENCONTRADO',
      message = 'No se encontró el egreso.';
  end if;

  if v_egreso.sesion_id is not null then
    v_sesion := app.sesion_movimiento_editable(v_egreso.sesion_id);
  end if;
  if not v_es_admin and v_sesion.jornada <> app.hoy() then
    raise exception using errcode = 'P0001', hint = 'ANULACION_SOLO_ADMIN',
      message = 'Solo el administrador puede anular egresos de días anteriores.';
  end if;

  select e.* into v_egreso from public.egreso e where e.id = p_egreso_id for update;
  if v_egreso.anulado_at is not null then
    raise exception using errcode = 'P0001', hint = 'ESTADO_INVALIDO',
      message = 'El egreso ya está anulado.';
  end if;

  update public.egreso e
  set anulado_at = now(), anulado_por = app.actor_actual(), motivo_anulacion = v_motivo
  where e.id = p_egreso_id
  returning * into v_egreso;

  return app.egreso_json(v_egreso);
end;
$$;
comment on function public.anular_egreso(bigint, text) is 'Anula un egreso con motivo (no se borra). Admin: cualquiera cuya sesión no esté CERRADA (si es caja chica de una sesión cerrada, primero reabrirla: CAJA_CERRADA). Recepción: solo su caja chica de su sesión de hoy (ANULACION_SOLO_ADMIN para días anteriores). Una caja chica anulada deja de restar en el cuadre. Errores: NO_ENCONTRADO, ESTADO_INVALIDO (ya anulado), CAJA_CERRADA, DATO_INVALIDO. Devuelve el egreso (mismo formato que registrar_egreso).';

-- -----------------------------------------------------------------------------
-- 8. RPC registrar_ingreso_extraordinario (solo admin)
-- -----------------------------------------------------------------------------
create function public.registrar_ingreso_extraordinario(
  p_concepto   text,
  p_monto      numeric,
  p_forma_pago text default 'EFECTIVO',
  p_fecha      date default null,
  p_referencia text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_forma      text := upper(btrim(p_forma_pago));
  v_concepto   text;
  v_referencia text := app.texto_normalizado(p_referencia);
  v_sesion_id  bigint;
  v_fecha      date;
  v_ingreso    public.ingreso_extraordinario;
begin
  perform app.exigir_rol('admin');

  v_concepto := app.concepto_valido(p_concepto);
  perform app.exigir_monto_positivo(p_monto);

  if v_forma is null or v_forma not in ('EFECTIVO', 'TRANSFERENCIA') then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Forma de pago no válida (EFECTIVO o TRANSFERENCIA).';
  end if;

  if v_forma = 'EFECTIVO' then
    if v_referencia is not null then
      raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
        message = 'Un ingreso en efectivo no lleva referencia de transferencia.';
    end if;
    -- Entra por la caja abierta de hoy del admin (CAJA_NO_ABIERTA si no hay).
    v_sesion_id := app.sesion_caja_abierta();
    v_fecha := app.hoy();
  else
    if v_referencia is null then
      raise exception using errcode = '22023', hint = 'REFERENCIA_REQUERIDA',
        message = 'Ingrese el número de comprobante de la transferencia.';
    end if;
    if length(v_referencia) > 100 then
      raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
        message = 'La referencia puede tener hasta 100 caracteres.';
    end if;
    v_fecha := app.fecha_movimiento_valida(coalesce(p_fecha, app.hoy()));
  end if;

  insert into public.ingreso_extraordinario (
    concepto, monto, forma_pago, referencia, fecha, sesion_id, created_by)
  values (
    v_concepto, p_monto, v_forma, v_referencia, v_fecha, v_sesion_id, app.actor_actual())
  returning * into v_ingreso;

  return app.ingreso_extraordinario_json(v_ingreso);
end;
$$;
comment on function public.registrar_ingreso_extraordinario(text, numeric, text, date, text) is 'Registra un ingreso extraordinario (RF-22). Solo admin. EFECTIVO: entra por su sesión de caja abierta de hoy (CAJA_NO_ABIERTA si no hay) y sube el efectivo esperado; fecha = hoy. TRANSFERENCIA: referencia obligatoria (REFERENCIA_REQUERIDA), sin sesión, fecha no futura (por defecto hoy). Devuelve {id, concepto, monto, forma_pago, referencia, fecha, sesion_id, anulado_at, motivo_anulacion, created_at}.';

-- -----------------------------------------------------------------------------
-- 9. RPC anular_ingreso_extraordinario (solo admin)
-- -----------------------------------------------------------------------------
create function public.anular_ingreso_extraordinario(p_ingreso_id bigint, p_motivo text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_motivo  text;
  v_ingreso public.ingreso_extraordinario;
begin
  perform app.exigir_rol('admin');
  v_motivo := app.motivo_anulacion_valido(p_motivo);

  select i.* into v_ingreso from public.ingreso_extraordinario i where i.id = p_ingreso_id;
  if v_ingreso.id is null then
    raise exception using errcode = 'P0002', hint = 'NO_ENCONTRADO',
      message = 'No se encontró el ingreso.';
  end if;
  if v_ingreso.sesion_id is not null then
    perform app.sesion_movimiento_editable(v_ingreso.sesion_id);
  end if;

  select i.* into v_ingreso from public.ingreso_extraordinario i where i.id = p_ingreso_id for update;
  if v_ingreso.anulado_at is not null then
    raise exception using errcode = 'P0001', hint = 'ESTADO_INVALIDO',
      message = 'El ingreso ya está anulado.';
  end if;

  update public.ingreso_extraordinario i
  set anulado_at = now(), anulado_por = app.actor_actual(), motivo_anulacion = v_motivo
  where i.id = p_ingreso_id
  returning * into v_ingreso;

  return app.ingreso_extraordinario_json(v_ingreso);
end;
$$;
comment on function public.anular_ingreso_extraordinario(bigint, text) is 'Anula un ingreso extraordinario con motivo (no se borra). Solo admin; si entró en efectivo por una sesión CERRADA, primero hay que reabrirla (CAJA_CERRADA). Errores: NO_ENCONTRADO, ESTADO_INVALIDO (ya anulado), CAJA_CERRADA, DATO_INVALIDO. Devuelve el ingreso (mismo formato que registrar_ingreso_extraordinario).';

-- -----------------------------------------------------------------------------
-- 10. Permisos y RLS. Nadie escribe directo: solo las RPC.
-- -----------------------------------------------------------------------------
revoke execute on function
  app.texto_normalizado(text),
  app.motivo_anulacion_valido(text),
  app.exigir_monto_positivo(numeric),
  app.concepto_valido(text),
  app.fecha_movimiento_valida(date),
  app.sesion_movimiento_editable(bigint),
  app.egreso_json(public.egreso),
  app.ingreso_extraordinario_json(public.ingreso_extraordinario)
from public, anon, authenticated;

revoke execute on function
  public.registrar_egreso(text, text, numeric, text, date, bigint, text, text),
  public.anular_egreso(bigint, text),
  public.registrar_ingreso_extraordinario(text, numeric, text, date, text),
  public.anular_ingreso_extraordinario(bigint, text)
from public, anon;
grant execute on function
  public.registrar_egreso(text, text, numeric, text, date, bigint, text, text),
  public.anular_egreso(bigint, text),
  public.registrar_ingreso_extraordinario(text, numeric, text, date, text),
  public.anular_ingreso_extraordinario(bigint, text)
to authenticated;

revoke all on public.egreso, public.ingreso_extraordinario from anon, authenticated;
grant select on public.egreso, public.ingreso_extraordinario to authenticated;

alter table public.egreso enable row level security;
alter table public.ingreso_extraordinario enable row level security;

-- egreso: el admin todos; recepción solo la caja chica de sus sesiones.
create policy egreso_select on public.egreso
  for select to authenticated
  using ((select app.es_admin()) or (
    categoria = 'CAJA_CHICA'
    and (select app.tiene_rol('recepcion'))
    and exists (select 1 from public.sesion_caja s
                where s.id = egreso.sesion_id and s.cajero_id = (select auth.uid()))
  ));

-- ingreso_extraordinario: solo el admin (recepción ve el total en el cuadre).
create policy ingreso_extraordinario_select on public.ingreso_extraordinario
  for select to authenticated
  using ((select app.es_admin()));

select app.habilitar_auditoria('public.egreso');
select app.habilitar_auditoria('public.ingreso_extraordinario');
