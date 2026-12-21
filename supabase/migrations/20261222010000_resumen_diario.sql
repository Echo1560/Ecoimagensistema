-- =============================================================================
-- TITA-250 — Resumen diario automático para el dueño (recomendación #12).
--
--   * public.resumen_diario: UN resumen por jornada (PK fecha) con sus cifras
--     (ingresos por forma de pago y por área, órdenes y estudios por área,
--     egresos, utilidad) y una foto de las alertas al generarlo (estudios
--     atrasados, inventario, cajas abiertas). `huella` = md5 de las cifras:
--     si al regenerar no cambian, no se hace nada; si cambian, sube `version`
--     y se vuelve a avisar.
--   * Cifras = las del Panel del negocio para el mismo día: salen de los mismos
--     helpers (app.panel_cifras → estado_resultados, app.panel_movimientos).
--   * Cuándo se genera:
--       - al cerrar la ÚLTIMA caja abierta de la jornada (trigger en
--         sesion_caja; si falla, el cierre de caja NO se cae);
--       - respaldo programado: pg_cron cada 5 min llama a
--         app.resumen_diario_programado(), que actúa una vez por jornada a
--         partir de la hora configurada (config_resumen_diario.hora, 21:00);
--       - a pedido (admin o dueño): public.generar_resumen_diario().
--   * Cómo llega: se encola en public.notificacion (tipo RESUMEN_DIARIO, canal
--     EMAIL) para cada admin o dueño activo suscrito (suscripcion_resumen_diario,
--     «Mi cuenta»). Sin correo configurado o sin internet queda en la cola como
--     cualquier otra notificación (docs/notificaciones.md). Una fila por
--     usuario, jornada y versión; al salir una versión nueva, las pendientes de
--     la anterior se cancelan.
--   * Recepción no ve en la cola los RESUMEN_DIARIO (cifras del negocio).
-- Ver docs/contratos.md y docs/notificaciones.md.
-- Reversión: supabase/rollbacks/20261222010000_resumen_diario.down.sql
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Tablas
-- -----------------------------------------------------------------------------
create table public.resumen_diario (
  fecha         date primary key,
  datos         jsonb not null,
  huella        text not null
                constraint resumen_diario_huella_valida check (huella ~ '^[0-9a-f]{32}$'),
  version       integer not null default 1
                constraint resumen_diario_version_positiva check (version >= 1),
  origen        text not null
                constraint resumen_diario_origen_valido check (origen in ('CIERRE_CAJA', 'PROGRAMADO', 'MANUAL')),
  generado_at   timestamptz not null default now(),
  programado_at timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
comment on table public.resumen_diario is 'Resumen diario para el dueño (TITA-250): uno por jornada. Lo escribe solo app.generar_resumen_diario() (cierre de la última caja, respaldo programado o a pedido). Lo leen admin y dueño.';
comment on column public.resumen_diario.datos is 'Cifras del día (mismas que el Panel del negocio) y una foto de las alertas al generarlo.';
comment on column public.resumen_diario.huella is 'md5 de las cifras (datos sin alertas). Si al regenerar no cambia, no se crea versión ni se vuelve a avisar.';
comment on column public.resumen_diario.version is 'Sube cada vez que las cifras cambian (p. ej. se reabre y se vuelve a cerrar una caja con movimientos nuevos).';
comment on column public.resumen_diario.origen is 'Qué generó la versión vigente: CIERRE_CAJA | PROGRAMADO | MANUAL.';
comment on column public.resumen_diario.programado_at is 'Cuándo lo revisó el respaldo programado (una sola vez por jornada).';

create trigger resumen_diario_set_updated_at
  before update on public.resumen_diario
  for each row execute function app.tg_set_updated_at();

alter table public.resumen_diario enable row level security;
revoke all on public.resumen_diario from anon, authenticated;
grant select on public.resumen_diario to authenticated;
create policy resumen_diario_select_admin_dueno on public.resumen_diario
  for select to authenticated
  using ((select app.es_admin()));
select app.habilitar_auditoria('public.resumen_diario', 'fecha');

-- Configuración (una sola fila).
create table public.config_resumen_diario (
  id          boolean primary key default true
              constraint config_resumen_diario_una_fila check (id),
  hora        time not null default time '21:00',
  updated_at  timestamptz not null default now()
);
comment on table public.config_resumen_diario is 'Configuración del resumen diario (una fila). hora = desde qué hora (Ecuador) el respaldo programado genera el resumen del día si no se cerró la última caja. Se cambia con public.configurar_hora_resumen_diario().';

create trigger config_resumen_diario_set_updated_at
  before update on public.config_resumen_diario
  for each row execute function app.tg_set_updated_at();

alter table public.config_resumen_diario enable row level security;
revoke all on public.config_resumen_diario from anon, authenticated;
grant select on public.config_resumen_diario to authenticated;
create policy config_resumen_diario_select_admin_dueno on public.config_resumen_diario
  for select to authenticated
  using ((select app.es_admin()));
select app.habilitar_auditoria('public.config_resumen_diario', 'id');

insert into public.config_resumen_diario (id) values (true);

-- Quién lo recibe por correo («Mi cuenta»).
create table public.suscripcion_resumen_diario (
  usuario_id  uuid primary key
              references public.perfil_usuario (id) on delete restrict,
  activo      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
comment on table public.suscripcion_resumen_diario is 'Admin y dueños que reciben el resumen diario por correo (TITA-250). Cada uno se suscribe o se da de baja en «Mi cuenta» con public.suscribir_resumen_diario(); el correo es el de su cuenta (auth.users.email).';

create trigger suscripcion_resumen_diario_set_updated_at
  before update on public.suscripcion_resumen_diario
  for each row execute function app.tg_set_updated_at();

alter table public.suscripcion_resumen_diario enable row level security;
revoke all on public.suscripcion_resumen_diario from anon, authenticated;
grant select on public.suscripcion_resumen_diario to authenticated;
create policy suscripcion_resumen_diario_select_propia on public.suscripcion_resumen_diario
  for select to authenticated
  using (usuario_id = (select auth.uid()) and (select app.es_admin()));
select app.habilitar_auditoria('public.suscripcion_resumen_diario', 'usuario_id');

-- -----------------------------------------------------------------------------
-- 2. La cola de notificaciones admite RESUMEN_DIARIO (destinatario = usuario)
-- -----------------------------------------------------------------------------
alter table public.notificacion
  alter column paciente_id drop not null,
  alter column orden_id drop not null,
  add column usuario_id uuid references public.perfil_usuario (id) on delete restrict,
  add column resumen_fecha date references public.resumen_diario (fecha) on delete restrict,
  add column resumen_version integer;

alter table public.notificacion drop constraint notificacion_tipo_valido;
alter table public.notificacion add constraint notificacion_tipo_valido
  check (tipo in ('TURNO', 'RESULTADO', 'RESUMEN_DIARIO'));
alter table public.notificacion add constraint notificacion_destino_segun_tipo check (
  case when tipo = 'RESUMEN_DIARIO'
       then usuario_id is not null and resumen_fecha is not null and resumen_version is not null
            and paciente_id is null and orden_id is null
       else paciente_id is not null and orden_id is not null
            and usuario_id is null and resumen_fecha is null and resumen_version is null
  end);

comment on column public.notificacion.tipo is 'TURNO (confirmación de la orden y sus turnos) | RESULTADO (aviso de un estudio completado) | RESUMEN_DIARIO (resumen del día para un admin o dueño, TITA-250).';
comment on column public.notificacion.destinatario is 'Correo del paciente (TURNO, RESULTADO) o del usuario (RESUMEN_DIARIO). Se toma al encolar y se actualiza con el correo vigente en cada intento.';
comment on column public.notificacion.usuario_id is 'RESUMEN_DIARIO: usuario (admin o dueño) que lo recibe. NULL en los demás tipos.';
comment on column public.notificacion.resumen_fecha is 'RESUMEN_DIARIO: jornada del resumen. NULL en los demás tipos.';
comment on column public.notificacion.resumen_version is 'RESUMEN_DIARIO: versión del resumen que originó el aviso. Hay una fila por usuario, jornada y versión.';

create index notificacion_usuario_id_idx on public.notificacion (usuario_id) where usuario_id is not null;
create index notificacion_resumen_fecha_idx on public.notificacion (resumen_fecha) where resumen_fecha is not null;
create unique index notificacion_resumen_unico_idx
  on public.notificacion (resumen_fecha, usuario_id, resumen_version, canal)
  where tipo = 'RESUMEN_DIARIO';

-- Recepción ve la cola de los pacientes, no los resúmenes del negocio.
alter policy notificacion_select_admin_recepcion on public.notificacion
  using ((select app.tiene_rol('admin', 'recepcion'))
         and (tipo <> 'RESUMEN_DIARIO' or (select app.es_admin())));

-- -----------------------------------------------------------------------------
-- 3. Datos del resumen (interno)
-- -----------------------------------------------------------------------------
-- Cifras (entran en la huella): mismas fuentes que public.panel_negocio.
-- Alertas (foto al generar, fuera de la huella): mismas reglas que las
-- secciones «operación» y «control» del panel.
create function app.resumen_diario_datos(p_fecha date)
returns jsonb
language plpgsql
volatile -- llama a panel_cifras (volatile)
set search_path = ''
as $$
declare
  v_c      jsonb := app.panel_cifras(p_fecha, p_fecha);
  v_hoy    date := app.hoy();
  v_formas jsonb;
  v_areas  jsonb;
  v_otros  numeric(14,2);
  v_atr    jsonb;
  v_inv    jsonb;
  v_cajas  integer;
begin
  -- Ingresos netos por forma de pago (EFECTIVO y TRANSFERENCIA siempre).
  select jsonb_agg(jsonb_build_object(
           'metodo', x.metodo,
           'monto', coalesce((select sum(m.monto) from app.panel_movimientos(p_fecha, p_fecha) m
                              where m.metodo = x.metodo), 0)::numeric(14,2)
         ) order by x.orden, x.metodo)
    into v_formas
  from (
    select y.metodo, min(y.orden) as orden
    from (select 'EFECTIVO' as metodo, 1 as orden
          union all select 'TRANSFERENCIA', 2
          union all select m.metodo, 3 from app.panel_movimientos(p_fecha, p_fecha) m) y
    group by y.metodo
  ) x;

  -- Por área: ingresos (reparto del panel), órdenes y estudios atendidos.
  select jsonb_agg(jsonb_build_object(
           'area', a.codigo,
           'nombre', a.nombre,
           'ingresos', coalesce((select sum(m.monto) from app.panel_movimientos(p_fecha, p_fecha) m
                                 where m.area = a.codigo), 0)::numeric(14,2),
           'ordenes', coalesce(e.ordenes, 0),
           'estudios', coalesce(e.estudios, 0)
         ) order by case a.codigo when 'LAB' then 1 when 'ECO' then 2 when 'RX' then 3 when 'DEN' then 4 else 5 end, a.codigo)
    into v_areas
  from public.area a
  left join (
    select e.area, count(*) as estudios, count(distinct e.orden_id) as ordenes
    from public.estudio e
    join public.orden o on o.id = e.orden_id
    where o.estado_pago = 'PAGADO' and e.estado <> 'ANULADO' and o.fecha = p_fecha
    group by e.area
  ) e on e.area = a.codigo;

  select coalesce(sum(m.monto), 0)::numeric(14,2) into v_otros
  from app.panel_movimientos(p_fecha, p_fecha) m where m.area is null;

  -- Alertas (situación al generar).
  select jsonb_agg(jsonb_build_object('area', a.codigo, 'nombre', a.nombre, 'cantidad', coalesce(x.n, 0))
           order by case a.codigo when 'LAB' then 1 when 'ECO' then 2 when 'RX' then 3 when 'DEN' then 4 else 5 end, a.codigo)
    into v_atr
  from public.area a
  left join (
    select e.area, count(*) as n
    from public.estudio e
    where e.estado in ('PENDIENTE', 'EN_PROCESO', 'POR_VALIDAR') and e.fecha_compromiso < now()
    group by e.area
  ) x on x.area = a.codigo;

  select jsonb_build_object(
    'lotes_vencidos', (select count(*) from public.lote l
                       where not l.generico and l.cantidad_disponible > 0
                         and app.semaforo_lote(l.fecha_caducidad, v_hoy) = 'VENCIDO'),
    'lotes_por_vencer', (select count(*) from public.lote l
                         where not l.generico and l.cantidad_disponible > 0
                           and app.semaforo_lote(l.fecha_caducidad, v_hoy) in ('ROJO', 'AMARILLO')),
    'reposicion_pendiente', (select count(*) from public.lista_reposicion r where r.estado = 'PENDIENTE'),
    'bajo_minimo', (select count(*) from public.v_stock_insumo s where s.activo and s.bajo_minimo),
    'faltantes', (select count(*) from public.faltante_consumo f where not f.resuelto)
  ) into v_inv;

  select count(*) into v_cajas from public.sesion_caja s where s.estado in ('ABIERTA', 'REABIERTA');

  return jsonb_build_object(
    'fecha', p_fecha,
    'ingresos', (v_c ->> 'ingresos')::numeric(14,2),
    'egresos', (v_c ->> 'egresos')::numeric(14,2),
    'utilidad', (v_c ->> 'utilidad')::numeric(14,2),
    'ordenes', (v_c ->> 'ordenes')::integer,
    'estudios', (v_c ->> 'estudios')::integer,
    'formas_pago', coalesce(v_formas, '[]'::jsonb),
    'areas', coalesce(v_areas, '[]'::jsonb),
    'otros_ingresos', v_otros,
    'alertas', jsonb_build_object(
      'atrasados', (select coalesce(sum((x ->> 'cantidad')::integer), 0) from jsonb_array_elements(v_atr) x),
      'atrasados_por_area', coalesce(v_atr, '[]'::jsonb),
      'inventario', v_inv,
      'cajas_abiertas', v_cajas
    )
  );
end;
$$;
comment on function app.resumen_diario_datos(date) is 'Datos del resumen diario de la jornada p_fecha (TITA-250): cifras con las mismas fuentes que public.panel_negocio y alertas al momento (atrasados, inventario, cajas abiertas). Interna: no valida rol.';

-- -----------------------------------------------------------------------------
-- 4. Generar (interno): un resumen por jornada; nueva versión solo si cambia
-- -----------------------------------------------------------------------------
create function app.generar_resumen_diario(p_fecha date, p_origen text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_datos     jsonb;
  v_huella    text;
  v_prev      public.resumen_diario%rowtype;
  v_version   integer;
  v_encoladas integer := 0;
begin
  -- Serializa por jornada: dos cierres simultáneos no crean dos versiones.
  perform pg_advisory_xact_lock(250, p_fecha - date '2000-01-01');

  v_datos := app.resumen_diario_datos(p_fecha);
  v_huella := md5((v_datos - 'alertas')::text);

  select * into v_prev from public.resumen_diario r where r.fecha = p_fecha for update;
  if found and v_prev.huella = v_huella then
    return jsonb_build_object('fecha', p_fecha, 'version', v_prev.version, 'cambio', false, 'encoladas', 0);
  end if;

  if found then
    update public.resumen_diario
    set datos = v_datos, huella = v_huella, version = version + 1, origen = p_origen, generado_at = now()
    where fecha = p_fecha
    returning version into v_version;

    -- Lo que aún no salió de la versión anterior ya no hace falta.
    update public.notificacion n
    set estado = 'CANCELADA', ultimo_error = 'Hay una versión más reciente de este resumen.'
    where n.tipo = 'RESUMEN_DIARIO' and n.resumen_fecha = p_fecha
      and n.estado in ('PENDIENTE', 'NO_CONFIGURADA');
  else
    insert into public.resumen_diario (fecha, datos, huella, origen)
    values (p_fecha, v_datos, v_huella, p_origen)
    returning version into v_version;
  end if;

  insert into public.notificacion (tipo, usuario_id, resumen_fecha, resumen_version, destinatario, vence_at)
  select 'RESUMEN_DIARIO', s.usuario_id, p_fecha, v_version, btrim(u.email), now() + interval '2 days'
  from public.suscripcion_resumen_diario s
  join public.perfil_usuario pu on pu.id = s.usuario_id
  join auth.users u on u.id = s.usuario_id
  where s.activo and pu.activo and pu.rol in ('admin', 'dueno')
    and nullif(btrim(u.email), '') is not null and length(btrim(u.email)) <= 120
  on conflict (resumen_fecha, usuario_id, resumen_version, canal) where tipo = 'RESUMEN_DIARIO' do nothing;
  get diagnostics v_encoladas = row_count;

  return jsonb_build_object('fecha', p_fecha, 'version', v_version, 'cambio', true, 'encoladas', v_encoladas);
end;
$$;
comment on function app.generar_resumen_diario(date, text) is 'Genera o actualiza el resumen de la jornada p_fecha (TITA-250). Si las cifras no cambiaron (misma huella) no hace nada; si cambiaron, sube la versión, cancela los avisos pendientes de la anterior y encola uno por cada admin o dueño activo suscrito con correo. Devuelve {fecha, version, cambio, encoladas}. Interna: no valida rol.';

-- Al cerrar la última caja abierta de la jornada.
create function app.tg_resumen_al_cerrar_caja()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.sesion_caja s
    where s.jornada = new.jornada and s.id <> new.id and s.estado in ('ABIERTA', 'REABIERTA')
  ) then
    -- El resumen nunca impide cerrar la caja.
    begin
      perform app.generar_resumen_diario(new.jornada, 'CIERRE_CAJA');
    exception when others then
      raise warning 'No se pudo generar el resumen diario de %: %', new.jornada, sqlerrm;
    end;
  end if;
  return null;
end;
$$;
comment on function app.tg_resumen_al_cerrar_caja() is 'Trigger AFTER UPDATE en sesion_caja: al cerrarse la última caja abierta de la jornada genera (o actualiza) su resumen diario. Un error del resumen no revierte el cierre.';

create trigger sesion_caja_resumen_diario
  after update of estado on public.sesion_caja
  for each row
  when (new.estado = 'CERRADA' and old.estado is distinct from 'CERRADA')
  execute function app.tg_resumen_al_cerrar_caja();

-- Respaldo programado (pg_cron cada 5 min): una vez por jornada, desde la hora
-- configurada. Si el resumen ya existe, solo lo actualiza si cambió.
create function app.resumen_diario_programado()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_hoy  date := app.hoy();
  v_hora time;
  v_r    jsonb;
begin
  select c.hora into v_hora from public.config_resumen_diario c;
  if (now() at time zone app.zona_horaria())::time < coalesce(v_hora, time '21:00') then
    return null;
  end if;
  if exists (select 1 from public.resumen_diario r where r.fecha = v_hoy and r.programado_at is not null) then
    return null;
  end if;

  v_r := app.generar_resumen_diario(v_hoy, 'PROGRAMADO');
  update public.resumen_diario set programado_at = now() where fecha = v_hoy;
  return v_r;
end;
$$;
comment on function app.resumen_diario_programado() is 'La llama pg_cron cada 5 minutos: a partir de config_resumen_diario.hora (Ecuador) genera o actualiza el resumen de hoy, una sola vez por jornada. NULL si todavía no es hora o ya se hizo.';

-- -----------------------------------------------------------------------------
-- 5. La cola: contenido y despacho de RESUMEN_DIARIO
-- -----------------------------------------------------------------------------
create or replace function app.contenido_notificacion(p_id bigint)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tipo  text;
  v_fecha date;
  v_uid   uuid;
  v       jsonb;
begin
  select n.tipo, n.resumen_fecha, n.usuario_id into v_tipo, v_fecha, v_uid
  from public.notificacion n where n.id = p_id;
  if v_tipo is null then
    return null;
  end if;

  if v_tipo = 'RESUMEN_DIARIO' then
    -- Siempre la versión vigente del resumen.
    select r.datos || jsonb_build_object('version', r.version, 'generado_at', r.generado_at,
                                         'usuario', pu.nombre)
      into v
    from public.resumen_diario r, public.perfil_usuario pu
    where r.fecha = v_fecha and pu.id = v_uid;
    return v;
  end if;

  select jsonb_build_object(
    'paciente', p.nombres || ' ' || p.apellidos,
    'orden', o.codigo,
    'fecha', to_char(o.fecha, 'YYYY-MM-DD'),
    'turnos', case when n.tipo = 'TURNO' then coalesce((
      select jsonb_agg(jsonb_build_object(
               'codigo', t.codigo,
               'area', a.nombre,
               'servicios', (select jsonb_agg(s.nombre order by s.nombre)
                             from public.estudio e
                             join public.servicio s on s.id = e.servicio_id
                             where e.orden_id = o.id and e.area = t.area)
             ) order by t.area)
      from public.turno t
      join public.area a on a.codigo = t.area
      where t.orden_id = o.id), '[]'::jsonb) end,
    'servicio', case when n.tipo = 'RESULTADO' then (
      select s.nombre from public.estudio e join public.servicio s on s.id = e.servicio_id
      where e.id = n.estudio_id) end,
    'area', case when n.tipo = 'RESULTADO' then (
      select a.nombre from public.estudio e join public.area a on a.codigo = e.area
      where e.id = n.estudio_id) end
  ) into v
  from public.notificacion n
  join public.orden o on o.id = n.orden_id
  join public.paciente p on p.id = n.paciente_id
  where n.id = p_id;
  return v;
end;
$$;
comment on function app.contenido_notificacion(bigint) is 'Datos del mensaje de una notificación: paciente, orden, fecha y turnos (TURNO) o servicio y área (RESULTADO), sin resultados clínicos; RESUMEN_DIARIO: la versión vigente del resumen del día + nombre del usuario.';
revoke execute on function app.contenido_notificacion(bigint) from public, anon, authenticated;

-- Despachador: igual que en 20261214080000 salvo:
--   * paso 2: cancela los RESUMEN_DIARIO pendientes de usuarios que se dieron
--     de baja, se desactivaron o ya no son admin ni dueño;
--   * paso 3: el destinatario de RESUMEN_DIARIO es el correo de la cuenta.
create or replace function app.despachar_notificaciones(p_limite integer default 20)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_url        text;
  v_secreto    text;
  r            record;
  v_contenido  jsonb;
  v_enlace     jsonb;
  v_solicitud  bigint;
  v_estado     text;
  v_enviadas   integer := 0;
  v_reintentos integer := 0;
  v_fallidas   integer := 0;
  v_canceladas integer := 0;
  v_no_configuradas integer := 0;
  v_solicitadas integer := 0;
begin
  -- 1. Respuestas de los envíos en curso.
  for r in
    select n.id, n.proximo_intento_at, h.id as respuesta_id, h.status_code, h.content,
           h.timed_out, h.error_msg
    from public.notificacion n
    left join net._http_response h on h.id = n.solicitud_id
    where n.estado = 'ENVIANDO'
    order by n.id
    for update of n skip locked
  loop
    if r.respuesta_id is null then
      if now() >= r.proximo_intento_at then
        v_estado := app.reprogramar_notificacion(r.id, 'Sin respuesta de la función de envío.');
        if v_estado = 'FALLIDA' then v_fallidas := v_fallidas + 1; else v_reintentos := v_reintentos + 1; end if;
      end if;
    elsif r.status_code = 200 then
      update public.notificacion
      set estado = 'ENVIADA', enviada_at = now(), ultimo_error = null
      where id = r.id;
      v_enviadas := v_enviadas + 1;
    elsif r.status_code = 503 and app.codigo_respuesta(r.content) = 'CORREO_NO_CONFIGURADO' then
      update public.notificacion
      set estado = 'NO_CONFIGURADA',
          intentos = greatest(intentos - 1, 0),
          solicitud_id = null,
          proximo_intento_at = now(),
          ultimo_error = coalesce(app.mensaje_respuesta(r.content),
                                  'El correo no está configurado.')
      where id = r.id;
      v_no_configuradas := v_no_configuradas + 1;
    elsif r.status_code = 422 then
      update public.notificacion
      set estado = 'FALLIDA',
          ultimo_error = coalesce(app.mensaje_respuesta(r.content), 'El proveedor rechazó el correo.')
      where id = r.id;
      v_fallidas := v_fallidas + 1;
    else
      v_estado := app.reprogramar_notificacion(r.id, coalesce(
        app.mensaje_respuesta(r.content),
        left(r.error_msg, 500),
        case when r.timed_out then 'Tiempo de espera agotado.' end,
        'HTTP ' || r.status_code));
      if v_estado = 'FALLIDA' then v_fallidas := v_fallidas + 1; else v_reintentos := v_reintentos + 1; end if;
    end if;
  end loop;

  -- 2. Canceladas (orden anulada o paciente sin correo; resumen de un usuario
  --    que ya no lo recibe) y vencidas.
  with c as (
    update public.notificacion n
    set estado = 'CANCELADA',
        ultimo_error = case when o.anulado_at is not null then 'La orden fue anulada.'
                            else 'El paciente ya no tiene correo.' end
    from public.orden o, public.paciente p
    where n.estado = 'PENDIENTE' and n.canal = 'EMAIL'
      and o.id = n.orden_id and p.id = n.paciente_id
      and (o.anulado_at is not null or p.correo is null)
    returning n.id
  )
  select count(*) into v_canceladas from c;

  with c as (
    update public.notificacion n
    set estado = 'CANCELADA', ultimo_error = 'El usuario ya no recibe el resumen diario.'
    where n.estado = 'PENDIENTE' and n.tipo = 'RESUMEN_DIARIO'
      and not exists (
        select 1
        from public.suscripcion_resumen_diario s
        join public.perfil_usuario pu on pu.id = s.usuario_id
        join auth.users u on u.id = s.usuario_id
        where s.usuario_id = n.usuario_id and s.activo and pu.activo and pu.rol in ('admin', 'dueno')
          and nullif(btrim(u.email), '') is not null)
    returning n.id
  )
  select v_canceladas + count(*) into v_canceladas from c;

  with v as (
    update public.notificacion n
    set estado = 'FALLIDA',
        ultimo_error = left('Venció sin poder enviarse.' || coalesce(' Último error: ' || n.ultimo_error, ''), 500)
    where n.estado = 'PENDIENTE' and n.vence_at <= now()
    returning n.id
  )
  select v_fallidas + count(*) into v_fallidas from v;

  -- 3. Envíos nuevos.
  select s.decrypted_secret into v_url
  from vault.decrypted_secrets s where s.name = 'notificaciones_url';
  select s.decrypted_secret into v_secreto
  from vault.decrypted_secrets s where s.name = 'notificaciones_secreto';

  if v_url is null or v_secreto is null then
    raise notice 'Notificaciones sin configurar (faltan los secretos de Vault): quedan PENDIENTE.';
  else
    for r in
      select n.id, n.tipo,
             case when n.tipo = 'RESUMEN_DIARIO' then btrim(u.email) else p.correo end as correo
      from public.notificacion n
      left join public.paciente p on p.id = n.paciente_id
      left join auth.users u on u.id = n.usuario_id
      where n.estado = 'PENDIENTE' and n.canal = 'EMAIL' and n.proximo_intento_at <= now()
        and (case when n.tipo = 'RESUMEN_DIARIO' then nullif(btrim(u.email), '') else p.correo end) is not null
      order by n.proximo_intento_at, n.id
      limit greatest(least(coalesce(p_limite, 20), 100), 1)
      for update of n skip locked
    loop
      v_contenido := app.contenido_notificacion(r.id);
      -- El token no se guarda en payload: solo viaja en la petición.
      v_enlace := case when r.tipo = 'RESULTADO' then app.enlace_para_notificacion(r.id) end;
      v_solicitud := net.http_post(
        url := v_url,
        body := jsonb_strip_nulls(jsonb_build_object(
          'id', r.id, 'tipo', r.tipo, 'destinatario', r.correo, 'datos', v_contenido,
          'enlace', v_enlace)),
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-notificaciones-secreto', v_secreto),
        timeout_milliseconds := 30000
      );
      update public.notificacion
      set estado = 'ENVIANDO',
          intentos = intentos + 1,
          destinatario = r.correo,
          payload = v_contenido,
          solicitud_id = v_solicitud,
          proximo_intento_at = now() + interval '10 minutes'
      where id = r.id;
      v_solicitadas := v_solicitadas + 1;
    end loop;
  end if;

  return jsonb_build_object(
    'enviadas', v_enviadas,
    'reintentos', v_reintentos,
    'fallidas', v_fallidas,
    'canceladas', v_canceladas,
    'no_configuradas', v_no_configuradas,
    'solicitadas', v_solicitadas);
end;
$$;
comment on function app.despachar_notificaciones(integer) is 'La llama pg_cron cada 2 minutos: procesa las respuestas de pg_net (ENVIADA / FALLIDA / NO_CONFIGURADA / reintento), cancela y vence, y envía hasta p_limite (máx. 100) PENDIENTE a la Edge Function enviar-notificaciones con la URL y el secreto de Vault. Los RESULTADO llevan el enlace de resultados (M6-02); los RESUMEN_DIARIO van al correo de la cuenta del usuario (TITA-250). Devuelve un resumen.';
revoke execute on function app.despachar_notificaciones(integer) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 6. RPC (admin y dueño)
-- -----------------------------------------------------------------------------
create function public.mi_resumen_diario()
returns jsonb
language plpgsql
volatile -- valida y lanza (convenciones §5)
security definer
set search_path = ''
as $$
begin
  perform app.exigir_rol('admin', 'dueno');
  return jsonb_build_object(
    'suscrito', coalesce((select s.activo from public.suscripcion_resumen_diario s where s.usuario_id = auth.uid()), false),
    'correo', (select u.email from auth.users u where u.id = auth.uid()),
    'hora', (select to_char(c.hora, 'HH24:MI') from public.config_resumen_diario c)
  );
end;
$$;
comment on function public.mi_resumen_diario() is 'Para «Mi cuenta» (TITA-250): {suscrito, correo, hora} del usuario actual. Admin y dueño. Errores: PERMISO_DENEGADO.';

create function public.suscribir_resumen_diario(p_activo boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform app.exigir_rol('admin', 'dueno');
  if p_activo is null then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Indique si desea recibir el resumen diario.';
  end if;

  insert into public.suscripcion_resumen_diario (usuario_id, activo)
  values (auth.uid(), p_activo)
  on conflict (usuario_id) do update set activo = excluded.activo
  where public.suscripcion_resumen_diario.activo is distinct from excluded.activo;

  if not p_activo then
    update public.notificacion n
    set estado = 'CANCELADA', ultimo_error = 'El usuario ya no recibe el resumen diario.'
    where n.tipo = 'RESUMEN_DIARIO' and n.usuario_id = auth.uid()
      and n.estado in ('PENDIENTE', 'NO_CONFIGURADA');
  end if;

  return public.mi_resumen_diario();
end;
$$;
comment on function public.suscribir_resumen_diario(boolean) is 'Activa o desactiva el resumen diario por correo para el usuario actual (TITA-250). Al desactivarlo cancela sus avisos pendientes. Admin y dueño. Devuelve {suscrito, correo, hora}. Errores: PERMISO_DENEGADO, DATO_INVALIDO.';

create function public.configurar_hora_resumen_diario(p_hora time)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform app.exigir_rol('admin', 'dueno');
  if p_hora is null then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Indique la hora del resumen diario.';
  end if;
  update public.config_resumen_diario set hora = date_trunc('minute', p_hora)::time where id;
  return public.mi_resumen_diario();
end;
$$;
comment on function public.configurar_hora_resumen_diario(time) is 'Cambia la hora (Ecuador) del respaldo programado del resumen diario (TITA-250; por defecto 21:00). Admin y dueño. Devuelve {suscrito, correo, hora}. Errores: PERMISO_DENEGADO, DATO_INVALIDO.';

-- Resumen de una jornada (por defecto, ayer) para la tarjeta de Inicio.
create function public.resumen_diario(p_fecha date default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_fecha date := coalesce(p_fecha, app.hoy() - 1);
  v_r     public.resumen_diario%rowtype;
begin
  perform app.exigir_rol('admin', 'dueno');
  if v_fecha > app.hoy() then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'La fecha del resumen no puede ser futura.';
  end if;

  select * into v_r from public.resumen_diario r where r.fecha = v_fecha;
  if found then
    return jsonb_build_object('fecha', v_fecha, 'guardado', true, 'version', v_r.version,
                              'origen', v_r.origen, 'generado_at', v_r.generado_at, 'datos', v_r.datos);
  end if;
  -- Aún no generado (p. ej. no se cerró caja): se calcula al vuelo, sin guardar ni avisar.
  return jsonb_build_object('fecha', v_fecha, 'guardado', false, 'version', null,
                            'origen', null, 'generado_at', now(), 'datos', app.resumen_diario_datos(v_fecha));
end;
$$;
comment on function public.resumen_diario(date) is 'Resumen de la jornada p_fecha (por defecto ayer) para la tarjeta «Resumen de ayer» de Inicio (TITA-250): {fecha, guardado, version, origen, generado_at, datos}. Si no se generó aún lo calcula al vuelo (guardado = false) sin encolar avisos. Admin y dueño. Errores: PERMISO_DENEGADO, DATO_INVALIDO.';

-- Generar a pedido.
create function public.generar_resumen_diario(p_fecha date default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_fecha date := coalesce(p_fecha, app.hoy());
begin
  perform app.exigir_rol('admin', 'dueno');
  if v_fecha > app.hoy() then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'La fecha del resumen no puede ser futura.';
  end if;
  return app.generar_resumen_diario(v_fecha, 'MANUAL');
end;
$$;
comment on function public.generar_resumen_diario(date) is 'Genera o actualiza a pedido el resumen de la jornada p_fecha (por defecto hoy) y, si cambió, lo encola por correo a los suscritos (TITA-250). Admin y dueño. Devuelve {fecha, version, cambio, encoladas}. Errores: PERMISO_DENEGADO, DATO_INVALIDO.';

-- -----------------------------------------------------------------------------
-- 7. Permisos y programación
-- -----------------------------------------------------------------------------
revoke execute on function
  app.resumen_diario_datos(date),
  app.generar_resumen_diario(date, text),
  app.tg_resumen_al_cerrar_caja(),
  app.resumen_diario_programado()
from public, anon, authenticated;

revoke execute on function
  public.mi_resumen_diario(),
  public.suscribir_resumen_diario(boolean),
  public.configurar_hora_resumen_diario(time),
  public.resumen_diario(date),
  public.generar_resumen_diario(date)
from public, anon;
grant execute on function
  public.mi_resumen_diario(),
  public.suscribir_resumen_diario(boolean),
  public.configurar_hora_resumen_diario(time),
  public.resumen_diario(date),
  public.generar_resumen_diario(date)
to authenticated;

select cron.schedule('resumen-diario', '*/5 * * * *', 'select app.resumen_diario_programado()');
