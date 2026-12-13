-- =============================================================================
-- M4-01 — Inventario base (RF-26, RF-27, RF-28, RF-32, RF-34).
--   * public.proveedor: proveedores de insumos (sin borrar; activo = false).
--   * public.insumo: maestro con categoría (REACTIVO | RADIOLOGIA |
--     ASEO_GENERAL), unidad, área, stock mínimo y si controla caducidad.
--   * public.lote: stock por lote. Los insumos sin caducidad tienen un único
--     lote genérico (numero_lote 'GENERICO', sin fecha), fuera del semáforo
--     (P-24).
--   * public.movimiento_inventario: el kardex. Es la ÚNICA vía para cambiar
--     lote.cantidad_disponible: su trigger BEFORE INSERT bloquea el lote,
--     aplica la cantidad, rechaza el stock negativo y guarda el saldo. Un
--     UPDATE directo de la cantidad se rechaza para cualquier rol (también
--     postgres y service_role). Solo-agregar: sin UPDATE ni DELETE.
--   * RPC public.ingresar_lote (admin) y public.salida_manual (admin; técnico
--     solo insumos de su área).
--   * Vistas public.v_lote_semaforo y public.v_stock_insumo. El semáforo lo
--     calcula app.semaforo_lote(fecha_caducidad, hoy), con el "hoy" como
--     parámetro para poder probarlo con fechas fijas (M4-07).
-- Fuera de alcance: BOM, FEFO y autorización de lote rojo (M4-02), lista de
-- reposición (M4-03).
-- Ver docs/convenciones-bd.md §18 y docs/contratos.md §6.
-- Reversión: supabase/rollbacks/20261213020000_inventario.down.sql
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Proveedor
-- -----------------------------------------------------------------------------
create table public.proveedor (
  id         bigint generated always as identity primary key,
  nombre     text not null
             constraint proveedor_nombre_valido check (btrim(nombre) <> '' and length(nombre) <= 120),
  ruc        text
             constraint proveedor_ruc_formato check (ruc ~ '^[0-9]{13}$'),
  telefono   text
             constraint proveedor_telefono_valido check (btrim(telefono) <> '' and length(telefono) <= 30),
  correo     text
             constraint proveedor_correo_valido check (correo ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' and length(correo) <= 120),
  contacto   text
             constraint proveedor_contacto_valido check (btrim(contacto) <> '' and length(contacto) <= 120),
  activo     boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint proveedor_ruc_unico unique (ruc)
);
comment on table public.proveedor is 'Proveedores de insumos (RF-34). No se borran: se desactivan (activo = false).';
comment on column public.proveedor.ruc is 'RUC de 13 dígitos (opcional). Único si se informa.';
comment on column public.proveedor.activo is 'Si es false, no se ofrece para ingresos nuevos; los lotes y movimientos antiguos lo conservan.';

-- Nombre único sin distinguir mayúsculas ni espacios de más.
create unique index proveedor_nombre_unico_idx on public.proveedor (lower(btrim(nombre)));

create trigger proveedor_set_updated_at
  before update on public.proveedor
  for each row execute function app.tg_set_updated_at();
create trigger proveedor_solo_admin
  before insert or update on public.proveedor
  for each statement execute function app.tg_exigir_rol('admin');

-- -----------------------------------------------------------------------------
-- 2. Insumo
-- -----------------------------------------------------------------------------
create table public.insumo (
  id                 bigint generated always as identity primary key,
  codigo             text not null
                     constraint insumo_codigo_formato check (codigo ~ '^[A-Z0-9]+(-[A-Z0-9]+)*$' and length(codigo) <= 30),
  nombre             text not null
                     constraint insumo_nombre_valido check (btrim(nombre) <> '' and length(nombre) <= 120),
  categoria          text not null
                     constraint insumo_categoria_valida check (categoria in ('REACTIVO', 'RADIOLOGIA', 'ASEO_GENERAL')),
  unidad             text not null
                     constraint insumo_unidad_valida check (btrim(unidad) <> '' and length(unidad) <= 20),
  area               text
                     references public.area (codigo) on update cascade on delete restrict,
  stock_minimo       numeric(12,3) not null default 0
                     constraint insumo_stock_minimo_no_negativo check (stock_minimo >= 0),
  controla_caducidad boolean not null default true,
  activo             boolean not null default true,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint insumo_codigo_unico unique (codigo)
);
comment on table public.insumo is 'Maestro de insumos (RF-26). Stock = SUM(lote.cantidad_disponible). No se borra: se desactiva (activo = false).';
comment on column public.insumo.categoria is 'REACTIVO | RADIOLOGIA | ASEO_GENERAL.';
comment on column public.insumo.unidad is 'Unidad en que se cuenta el stock (p. ej. unidad, mL, prueba, placa).';
comment on column public.insumo.area is 'Área que lo usa (LAB, ECO, RX, DEN). Los técnicos solo registran salidas manuales de insumos de su área; NULL = insumo general (solo el admin).';
comment on column public.insumo.stock_minimo is 'Por debajo de este stock utilizable el insumo está bajo mínimo (M4-03 lo pasa a la lista de reposición).';
comment on column public.insumo.controla_caducidad is 'true: cada ingreso indica lote y caducidad y entra al semáforo. false: un lote genérico sin fecha, fuera del semáforo (P-24). No cambia si el insumo ya tiene lotes.';

create index insumo_categoria_activo_idx on public.insumo (categoria, activo);
create index insumo_area_idx on public.insumo (area);

create trigger insumo_set_updated_at
  before update on public.insumo
  for each row execute function app.tg_set_updated_at();
create trigger insumo_solo_admin
  before insert or update on public.insumo
  for each statement execute function app.tg_exigir_rol('admin');

-- -----------------------------------------------------------------------------
-- 3. Lote
-- -----------------------------------------------------------------------------
create table public.lote (
  id                  bigint generated always as identity primary key,
  insumo_id           bigint not null
                      references public.insumo (id) on delete restrict,
  numero_lote         text not null
                      constraint lote_numero_valido check (btrim(numero_lote) = numero_lote and numero_lote <> '' and length(numero_lote) <= 40),
  fecha_caducidad     date,
  generico            boolean not null default false,
  proveedor_id        bigint not null
                      references public.proveedor (id) on delete restrict,
  cantidad_disponible numeric(12,3) not null default 0
                      constraint lote_cantidad_no_negativa check (cantidad_disponible >= 0),
  created_at          timestamptz not null default now(),
  created_by          uuid references auth.users (id) on delete restrict,
  constraint lote_generico_coherente check (
    (generico and numero_lote = 'GENERICO' and fecha_caducidad is null)
    or (not generico and numero_lote <> 'GENERICO' and fecha_caducidad is not null)
  ),
  constraint lote_insumo_numero_unico unique (insumo_id, numero_lote),
  -- Destino de la FK compuesta del kardex (lote e insumo siempre coherentes).
  constraint lote_id_insumo_unico unique (id, insumo_id)
);
comment on table public.lote is 'Stock por lote (RF-27). cantidad_disponible solo cambia al insertar en movimiento_inventario.';
comment on column public.lote.numero_lote is 'Número de lote del fabricante; ''GENERICO'' para el lote único de un insumo sin caducidad.';
comment on column public.lote.fecha_caducidad is 'Fecha de caducidad; NULL solo en el lote genérico.';
comment on column public.lote.proveedor_id is 'Proveedor del primer ingreso. El proveedor de cada ingreso queda en movimiento_inventario.';
comment on column public.lote.cantidad_disponible is 'Saldo del lote. Solo lo cambia el trigger de movimiento_inventario; nunca es negativo.';

-- FEFO (M4-02) y semáforo: lotes de un insumo por caducidad.
create index lote_insumo_caducidad_idx on public.lote (insumo_id, fecha_caducidad);
create index lote_proveedor_idx on public.lote (proveedor_id);
create index lote_caducidad_idx on public.lote (fecha_caducidad) where not generico;

-- -----------------------------------------------------------------------------
-- 4. Movimiento de inventario (kardex)
-- -----------------------------------------------------------------------------
create table public.movimiento_inventario (
  id           bigint generated always as identity primary key,
  lote_id      bigint not null,
  insumo_id    bigint not null,
  tipo         text not null
               constraint movimiento_inventario_tipo_valido check (tipo in ('ENTRADA', 'CONSUMO', 'REVERSION', 'MERMA', 'AJUSTE', 'SALIDA_MANUAL')),
  cantidad     numeric(12,3) not null,
  saldo_lote   numeric(12,3) not null
               constraint movimiento_inventario_saldo_no_negativo check (saldo_lote >= 0),
  estudio_id   bigint
               references public.estudio (id) on delete restrict,
  proveedor_id bigint
               references public.proveedor (id) on delete restrict,
  motivo       text
               constraint movimiento_inventario_motivo_valido check (btrim(motivo) <> '' and length(motivo) <= 300),
  usuario_id   uuid
               references auth.users (id) on delete restrict,
  created_at   timestamptz not null default now(),
  constraint movimiento_inventario_lote_fk foreign key (lote_id, insumo_id)
    references public.lote (id, insumo_id) on delete restrict,
  constraint movimiento_inventario_signo check (
    (tipo in ('ENTRADA', 'REVERSION') and cantidad > 0)
    or (tipo in ('CONSUMO', 'MERMA', 'SALIDA_MANUAL') and cantidad < 0)
    or (tipo = 'AJUSTE' and cantidad <> 0)
  ),
  constraint movimiento_inventario_proveedor_en_entrada check ((tipo = 'ENTRADA') = (proveedor_id is not null)),
  constraint movimiento_inventario_motivo_requerido check (tipo not in ('MERMA', 'AJUSTE', 'SALIDA_MANUAL') or motivo is not null)
);
comment on table public.movimiento_inventario is 'Kardex (RF-28). Cada cambio de cantidad de un lote es una fila; insertar aquí es lo que cambia lote.cantidad_disponible. Solo-agregar.';
comment on column public.movimiento_inventario.cantidad is 'Con signo: positiva en ENTRADA y REVERSION; negativa en CONSUMO, MERMA y SALIDA_MANUAL; cualquiera distinta de 0 en AJUSTE.';
comment on column public.movimiento_inventario.saldo_lote is 'cantidad_disponible del lote después del movimiento (la calcula el trigger).';
comment on column public.movimiento_inventario.estudio_id is 'Estudio que provocó el CONSUMO, la REVERSION o la MERMA (M4-02).';
comment on column public.movimiento_inventario.proveedor_id is 'Proveedor del ingreso; solo en ENTRADA (obligatorio).';
comment on column public.movimiento_inventario.usuario_id is 'Quién lo registró (app.actor_actual()); NULL = sistema.';

create index movimiento_inventario_lote_idx on public.movimiento_inventario (lote_id, id);
create index movimiento_inventario_insumo_idx on public.movimiento_inventario (insumo_id, id);
create index movimiento_inventario_estudio_idx on public.movimiento_inventario (estudio_id) where estudio_id is not null;
create index movimiento_inventario_proveedor_idx on public.movimiento_inventario (proveedor_id) where proveedor_id is not null;
create index movimiento_inventario_usuario_idx on public.movimiento_inventario (usuario_id) where usuario_id is not null;

-- -----------------------------------------------------------------------------
-- 5. Triggers de integridad del kardex
-- -----------------------------------------------------------------------------

-- BEFORE INSERT en movimiento_inventario: bloquea el lote (FOR UPDATE: los
-- movimientos concurrentes del mismo lote se serializan), aplica la cantidad,
-- rechaza el stock negativo y fija saldo, usuario y fecha. SECURITY DEFINER:
-- escribe en lote aunque quien inserta no tenga permiso directo.
create function app.tg_movimiento_inventario_aplicar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_disponible numeric(12,3);
  v_saldo      numeric;
begin
  select l.cantidad_disponible into v_disponible
  from public.lote l
  where l.id = new.lote_id and l.insumo_id = new.insumo_id
  for update;
  if not found then
    raise exception using errcode = 'P0002', hint = 'NO_ENCONTRADO',
      message = 'El lote no existe o no corresponde al insumo.';
  end if;

  v_saldo := v_disponible + new.cantidad;
  if v_saldo < 0 then
    raise exception using errcode = 'P0001', hint = 'STOCK_INSUFICIENTE',
      message = format('No hay stock suficiente en el lote. Disponible: %s.', trim_scale(v_disponible)),
      detail = format('lote %s: disponible %s, movimiento %s', new.lote_id, v_disponible, new.cantidad);
  end if;

  new.saldo_lote := v_saldo;
  new.usuario_id := app.actor_actual();
  new.created_at := now();

  -- Único camino para cambiar la cantidad: app.tg_lote_proteger lo comprueba.
  perform set_config('app.kardex_lote', new.lote_id::text, true);
  update public.lote set cantidad_disponible = v_saldo where id = new.lote_id;
  perform set_config('app.kardex_lote', '', true);

  return new;
end;
$$;
comment on function app.tg_movimiento_inventario_aplicar() is 'Trigger BEFORE INSERT de movimiento_inventario: aplica la cantidad al lote (bloqueado FOR UPDATE), rechaza stock negativo (STOCK_INSUFICIENTE) y fija saldo_lote, usuario_id y created_at.';
revoke execute on function app.tg_movimiento_inventario_aplicar() from public, anon, authenticated;

create trigger movimiento_inventario_aplicar
  before insert on public.movimiento_inventario
  for each row execute function app.tg_movimiento_inventario_aplicar();

-- Kardex solo-agregar.
create trigger movimiento_inventario_sin_update
  before update on public.movimiento_inventario
  for each statement execute function app.tg_bloquear_modificacion();

-- BEFORE INSERT/UPDATE en lote: un lote nace en 0 y su cantidad solo cambia
-- desde el trigger del kardex. No cambian insumo, número, tipo ni caducidad.
-- Rige para todos los roles (también postgres y service_role).
create function app.tg_lote_proteger()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.cantidad_disponible <> 0 then
      raise exception using errcode = '42501', hint = 'KARDEX_REQUERIDO',
        message = 'Un lote se crea sin stock; la cantidad entra con un movimiento de inventario.';
    end if;
    new.created_at := now();
    new.created_by := app.actor_actual();
    return new;
  end if;

  if new.cantidad_disponible is distinct from old.cantidad_disponible
     and coalesce(current_setting('app.kardex_lote', true), '') is distinct from old.id::text then
    raise exception using errcode = '42501', hint = 'KARDEX_REQUERIDO',
      message = 'La cantidad de un lote solo cambia con un movimiento de inventario.';
  end if;

  if new.insumo_id is distinct from old.insumo_id
     or new.numero_lote is distinct from old.numero_lote
     or new.generico is distinct from old.generico
     or new.fecha_caducidad is distinct from old.fecha_caducidad
     or new.proveedor_id is distinct from old.proveedor_id
     or new.created_at is distinct from old.created_at
     or new.created_by is distinct from old.created_by then
    raise exception using errcode = '42501', hint = 'REGISTRO_INMUTABLE',
      message = 'Los datos del lote no se pueden modificar.';
  end if;
  return new;
end;
$$;
comment on function app.tg_lote_proteger() is 'Trigger BEFORE INSERT/UPDATE de lote: nace con cantidad 0; la cantidad solo la cambia app.tg_movimiento_inventario_aplicar (KARDEX_REQUERIDO); el resto de columnas no cambia.';
revoke execute on function app.tg_lote_proteger() from public, anon, authenticated;

create trigger lote_proteger
  before insert or update on public.lote
  for each row execute function app.tg_lote_proteger();

-- controla_caducidad no cambia si el insumo ya tiene lotes (dejaría lotes
-- genéricos con caducidad o lotes con fecha fuera del semáforo).
create function app.tg_insumo_validar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.controla_caducidad is distinct from old.controla_caducidad
     and exists (select 1 from public.lote l where l.insumo_id = old.id) then
    raise exception using errcode = 'P0001', hint = 'INSUMO_CON_LOTES',
      message = 'No se puede cambiar si el insumo controla caducidad porque ya tiene lotes registrados.';
  end if;
  return new;
end;
$$;
comment on function app.tg_insumo_validar() is 'Trigger BEFORE UPDATE de insumo: rechaza cambiar controla_caducidad si ya tiene lotes (INSUMO_CON_LOTES).';
revoke execute on function app.tg_insumo_validar() from public, anon, authenticated;

create trigger insumo_validar
  before update on public.insumo
  for each row execute function app.tg_insumo_validar();

-- -----------------------------------------------------------------------------
-- 6. Semáforo
-- -----------------------------------------------------------------------------
create function app.semaforo_lote(p_fecha_caducidad date, p_hoy date)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_fecha_caducidad is null or p_hoy is null then null
    when p_fecha_caducidad - p_hoy <= 0  then 'VENCIDO'
    when p_fecha_caducidad - p_hoy < 15  then 'ROJO'
    when p_fecha_caducidad - p_hoy <= 45 then 'AMARILLO'
    else 'VERDE'
  end
$$;
comment on function app.semaforo_lote(date, date) is 'Semáforo de caducidad (RF-32) con dias = caducidad − hoy: VERDE > 45, AMARILLO 15–45, ROJO 1–14, VENCIDO ≤ 0. NULL sin fecha (lote genérico). El "hoy" es parámetro para probar con fechas fijas.';
grant execute on function app.semaforo_lote(date, date) to authenticated;

create function app.icono_semaforo(p_semaforo text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_semaforo
    when 'VERDE' then '🟢'
    when 'AMARILLO' then '🟡'
    when 'ROJO' then '🔴'
    when 'VENCIDO' then '⛔'
  end
$$;
comment on function app.icono_semaforo(text) is 'Icono del semáforo: 🟢 🟡 🔴 ⛔.';
grant execute on function app.icono_semaforo(text) to authenticated;

-- -----------------------------------------------------------------------------
-- 7. Permisos y RLS. Todos los usuarios activos ven el inventario (P §2.4).
--    Insumo y proveedor los escribe el admin; lote y kardex, solo las RPC.
-- -----------------------------------------------------------------------------
revoke all on public.proveedor, public.insumo, public.lote, public.movimiento_inventario from anon, authenticated;
grant select on public.proveedor, public.insumo, public.lote, public.movimiento_inventario to authenticated;
grant insert (nombre, ruc, telefono, correo, contacto, activo),
      update (nombre, ruc, telefono, correo, contacto, activo)
  on public.proveedor to authenticated;
grant insert (codigo, nombre, categoria, unidad, area, stock_minimo, controla_caducidad, activo),
      update (codigo, nombre, categoria, unidad, area, stock_minimo, controla_caducidad, activo)
  on public.insumo to authenticated;

alter table public.proveedor enable row level security;
alter table public.insumo enable row level security;
alter table public.lote enable row level security;
alter table public.movimiento_inventario enable row level security;

create policy proveedor_select on public.proveedor
  for select to authenticated using ((select app.rol_actual()) is not null);
create policy proveedor_insert_admin on public.proveedor
  for insert to authenticated with check ((select app.es_admin()));
create policy proveedor_update_admin on public.proveedor
  for update to authenticated using ((select app.es_admin())) with check ((select app.es_admin()));

create policy insumo_select on public.insumo
  for select to authenticated using ((select app.rol_actual()) is not null);
create policy insumo_insert_admin on public.insumo
  for insert to authenticated with check ((select app.es_admin()));
create policy insumo_update_admin on public.insumo
  for update to authenticated using ((select app.es_admin())) with check ((select app.es_admin()));

create policy lote_select on public.lote
  for select to authenticated using ((select app.rol_actual()) is not null);

create policy movimiento_inventario_select on public.movimiento_inventario
  for select to authenticated using ((select app.rol_actual()) is not null);

select app.habilitar_auditoria('public.proveedor');
select app.habilitar_auditoria('public.insumo');
select app.habilitar_auditoria('public.lote');
select app.habilitar_auditoria('public.movimiento_inventario');

-- -----------------------------------------------------------------------------
-- 8. Vistas (security_invoker: aplican la RLS de quien consulta)
-- -----------------------------------------------------------------------------
create view public.v_lote_semaforo
with (security_invoker = true)
as
select
  l.id                                   as lote_id,
  l.insumo_id,
  i.codigo                               as insumo_codigo,
  i.nombre                               as insumo_nombre,
  i.categoria,
  i.area,
  i.unidad,
  l.numero_lote,
  l.fecha_caducidad,
  l.cantidad_disponible,
  l.fecha_caducidad - app.hoy()          as dias_para_vencer,
  app.semaforo_lote(l.fecha_caducidad, app.hoy()) as semaforo,
  app.icono_semaforo(app.semaforo_lote(l.fecha_caducidad, app.hoy())) as icono
from public.lote l
join public.insumo i on i.id = l.insumo_id
where not l.generico;
comment on view public.v_lote_semaforo is 'Semáforo de caducidad por lote (RF-32), sin lotes genéricos. Incluye lotes en 0: filtre cantidad_disponible > 0 para alertas.';

create view public.v_stock_insumo
with (security_invoker = true)
as
select
  i.id                as insumo_id,
  i.codigo,
  i.nombre,
  i.categoria,
  i.unidad,
  i.area,
  i.stock_minimo,
  i.controla_caducidad,
  i.activo,
  coalesce(s.stock_total, 0)      as stock_total,
  coalesce(s.stock_utilizable, 0) as stock_utilizable,
  coalesce(s.stock_utilizable, 0) < i.stock_minimo as bajo_minimo,
  coalesce(s.lotes_con_stock, 0)  as lotes_con_stock,
  p.fecha_caducidad   as proxima_caducidad,
  app.semaforo_lote(p.fecha_caducidad, app.hoy()) as semaforo_proximo,
  app.icono_semaforo(app.semaforo_lote(p.fecha_caducidad, app.hoy())) as icono_proximo
from public.insumo i
left join lateral (
  select
    sum(l.cantidad_disponible)::numeric(12,3) as stock_total,
    (sum(l.cantidad_disponible) filter (
      where l.generico or l.fecha_caducidad > app.hoy()))::numeric(12,3) as stock_utilizable,
    count(*) filter (where l.cantidad_disponible > 0)::integer as lotes_con_stock
  from public.lote l
  where l.insumo_id = i.id
) s on true
left join lateral (
  select l.fecha_caducidad
  from public.lote l
  where l.insumo_id = i.id and not l.generico and l.cantidad_disponible > 0
  order by l.fecha_caducidad
  limit 1
) p on true;
comment on view public.v_stock_insumo is 'Stock por insumo: total (todos los lotes), utilizable (sin vencidos), bajo_minimo (utilizable < stock_minimo) y semáforo del lote con stock que vence primero (vencidos incluidos).';

grant select on public.v_lote_semaforo, public.v_stock_insumo to authenticated;

-- -----------------------------------------------------------------------------
-- 9. Validación de cantidades
-- -----------------------------------------------------------------------------
create function app.cantidad_valida(p_cantidad numeric)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_cantidad is not null and p_cantidad > 0 and p_cantidad < 1000000000
     and p_cantidad = round(p_cantidad, 3)
$$;
comment on function app.cantidad_valida(numeric) is 'Cantidad de inventario > 0, con hasta 3 decimales y que cabe en NUMERIC(12,3).';

-- -----------------------------------------------------------------------------
-- 10. RPC: ingresar_lote (admin)
-- -----------------------------------------------------------------------------
create function public.ingresar_lote(
  p_insumo_id       bigint,
  p_proveedor_id    bigint,
  p_cantidad        numeric,
  p_numero_lote     text default null,
  p_fecha_caducidad date default null,
  p_motivo          text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_insumo     public.insumo;
  v_numero     text := nullif(btrim(p_numero_lote), '');
  v_motivo     text := nullif(btrim(regexp_replace(p_motivo, '\s+', ' ', 'g')), '');
  v_lote       public.lote;
  v_mov        public.movimiento_inventario;
begin
  perform app.exigir_rol('admin');

  if not app.cantidad_valida(p_cantidad) then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'La cantidad debe ser mayor que cero, con hasta 3 decimales.';
  end if;

  select i.* into v_insumo from public.insumo i where i.id = p_insumo_id;
  if v_insumo.id is null or not v_insumo.activo then
    raise exception using errcode = 'P0001', hint = 'INSUMO_NO_DISPONIBLE',
      message = 'El insumo no existe o está desactivado.';
  end if;

  if not exists (select 1 from public.proveedor p where p.id = p_proveedor_id and p.activo) then
    raise exception using errcode = 'P0001', hint = 'PROVEEDOR_NO_DISPONIBLE',
      message = 'El proveedor no existe o está desactivado.';
  end if;

  if v_insumo.controla_caducidad then
    if v_numero is null or p_fecha_caducidad is null then
      raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
        message = 'Ingrese el número de lote y la fecha de caducidad.';
    end if;
    if length(v_numero) > 40 or upper(v_numero) = 'GENERICO' then
      raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
        message = 'El número de lote no es válido.';
    end if;
    if p_fecha_caducidad <= app.hoy() then
      raise exception using errcode = 'P0001', hint = 'LOTE_VENCIDO',
        message = 'El lote ya está vencido. No se puede ingresar.';
    end if;
  else
    if v_numero is not null or p_fecha_caducidad is not null then
      raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
        message = 'Este insumo no controla caducidad: no indique lote ni fecha de caducidad.';
    end if;
    v_numero := 'GENERICO';
  end if;

  -- Lote existente (mismo número) o nuevo. ON CONFLICT: dos ingresos
  -- simultáneos del mismo lote no fallan por la clave única.
  insert into public.lote (insumo_id, numero_lote, fecha_caducidad, generico, proveedor_id)
  values (v_insumo.id, v_numero, p_fecha_caducidad, not v_insumo.controla_caducidad, p_proveedor_id)
  on conflict (insumo_id, numero_lote) do nothing;

  select l.* into v_lote from public.lote l
  where l.insumo_id = v_insumo.id and l.numero_lote = v_numero;

  if v_lote.fecha_caducidad is distinct from p_fecha_caducidad then
    raise exception using errcode = 'P0001', hint = 'LOTE_CADUCIDAD_DISTINTA',
      message = format('El lote %s ya está registrado con otra fecha de caducidad (%s). Revise los datos.',
                       v_numero, to_char(v_lote.fecha_caducidad, 'DD/MM/YYYY'));
  end if;

  insert into public.movimiento_inventario (lote_id, insumo_id, tipo, cantidad, saldo_lote, proveedor_id, motivo)
  values (v_lote.id, v_insumo.id, 'ENTRADA', p_cantidad, 0, p_proveedor_id, v_motivo)
  returning * into v_mov;

  return jsonb_build_object(
    'lote_id', v_lote.id,
    'movimiento_id', v_mov.id,
    'insumo_id', v_insumo.id,
    'numero_lote', v_lote.numero_lote,
    'fecha_caducidad', v_lote.fecha_caducidad,
    'cantidad_disponible', v_mov.saldo_lote,
    'semaforo', app.semaforo_lote(v_lote.fecha_caducidad, app.hoy())
  );
end;
$$;
comment on function public.ingresar_lote(bigint, bigint, numeric, text, date, text) is 'Ingreso de mercadería (admin): crea el lote o suma al existente con el mismo número y caducidad, y registra la ENTRADA en el kardex. Insumos sin caducidad: lote genérico.';
revoke execute on function public.ingresar_lote(bigint, bigint, numeric, text, date, text) from public, anon;
grant execute on function public.ingresar_lote(bigint, bigint, numeric, text, date, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 11. RPC: salida_manual (admin; técnico solo de su área)
-- -----------------------------------------------------------------------------
create function public.salida_manual(
  p_lote_id  bigint,
  p_cantidad numeric,
  p_motivo   text,
  p_tipo     text default 'SALIDA_MANUAL'
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_motivo text := nullif(btrim(regexp_replace(p_motivo, '\s+', ' ', 'g')), '');
  v_lote   public.lote;
  v_area   text;
  v_mov    public.movimiento_inventario;
begin
  perform app.exigir_rol('admin', 'tecnico');

  if p_tipo is null or p_tipo not in ('SALIDA_MANUAL', 'MERMA') then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El tipo de salida debe ser SALIDA_MANUAL o MERMA.';
  end if;
  if not app.cantidad_valida(p_cantidad) then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'La cantidad debe ser mayor que cero, con hasta 3 decimales.';
  end if;
  if v_motivo is null or length(v_motivo) > 300 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Ingrese el motivo de la salida (hasta 300 caracteres).';
  end if;

  select l.* into v_lote from public.lote l where l.id = p_lote_id;
  if v_lote.id is null then
    raise exception using errcode = 'P0002', hint = 'NO_ENCONTRADO',
      message = 'El lote no existe.';
  end if;
  select i.area into v_area from public.insumo i where i.id = v_lote.insumo_id;

  if not app.es_admin() and v_area is distinct from app.area_actual() then
    raise exception using errcode = '42501', hint = 'PERMISO_DENEGADO',
      message = 'Solo puede registrar salidas de insumos de su área.';
  end if;

  -- El trigger bloquea el lote y rechaza el stock negativo (STOCK_INSUFICIENTE).
  insert into public.movimiento_inventario (lote_id, insumo_id, tipo, cantidad, saldo_lote, motivo)
  values (v_lote.id, v_lote.insumo_id, p_tipo, -p_cantidad, 0, v_motivo)
  returning * into v_mov;

  return jsonb_build_object(
    'movimiento_id', v_mov.id,
    'lote_id', v_lote.id,
    'insumo_id', v_lote.insumo_id,
    'tipo', v_mov.tipo,
    'cantidad', v_mov.cantidad,
    'cantidad_disponible', v_mov.saldo_lote
  );
end;
$$;
comment on function public.salida_manual(bigint, numeric, text, text) is 'Salida manual de un lote con motivo (SALIDA_MANUAL o MERMA, p. ej. descarte de vencidos). Admin cualquier insumo; técnico solo los de su área. Sin stock negativo.';
revoke execute on function public.salida_manual(bigint, numeric, text, text) from public, anon;
grant execute on function public.salida_manual(bigint, numeric, text, text) to authenticated;
