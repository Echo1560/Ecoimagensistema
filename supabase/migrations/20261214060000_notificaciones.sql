-- M6-01 — Outbox de notificaciones con reintentos y envío por correo
-- (RF-37, RF-38, RNF-12, RNF-17). TITA-173.
--
--   * public.notificacion: cola persistente (outbox). Canal EMAIL|WHATSAPP,
--     tipo TURNO|RESULTADO, estado, intentos y próximo intento.
--   * Se encola sola, en la misma transacción que la origina:
--       - TURNO: al crear la orden (trigger AFTER INSERT en orden).
--       - RESULTADO: cuando un estudio pasa a COMPLETADO (firmado).
--     Solo si el paciente tiene correo. Una por orden (TURNO) y una por estudio
--     (RESULTADO) y canal.
--   * app.despachar_notificaciones(): la ejecuta pg_cron cada 2 minutos como
--     sistema (sin JWT: la auditoría queda con usuario NULL). En cada pasada:
--       1. lee las respuestas de pg_net de los envíos anteriores y marca
--          ENVIADA, FALLIDA (rechazo definitivo) o PENDIENTE con espera
--          creciente (fallo transitorio: sin internet, proveedor caído);
--       2. cancela las de órdenes anuladas o pacientes sin correo y marca
--          FALLIDA las que vencieron sin poder enviarse;
--       3. envía las PENDIENTE vencidas su espera: por cada una, un POST (pg_net)
--          a la Edge Function enviar-notificaciones, que solo habla con el
--          proveedor de correo y no toca la base de datos.
--     Sin internet, las notificaciones quedan PENDIENTE con sus intentos y
--     salen solas cuando vuelve la conexión (hasta su vencimiento).
--   * La URL y el secreto de la función se leen de Vault
--     (notificaciones_url, notificaciones_secreto); si faltan, no se envía nada
--     y todo queda PENDIENTE. Ver docs/notificaciones.md.
--
-- Reversión: supabase/rollbacks/20261214060000_notificaciones.down.sql

-- -----------------------------------------------------------------------------
-- Tabla
-- -----------------------------------------------------------------------------
create table public.notificacion (
  id                 bigint generated always as identity primary key,
  paciente_id        bigint not null
                     references public.paciente (id) on delete restrict,
  orden_id           bigint not null
                     references public.orden (id) on delete restrict,
  estudio_id         bigint
                     references public.estudio (id) on delete restrict,
  canal              text not null default 'EMAIL'
                     constraint notificacion_canal_valido check (canal in ('EMAIL', 'WHATSAPP')),
  tipo               text not null
                     constraint notificacion_tipo_valido check (tipo in ('TURNO', 'RESULTADO')),
  destinatario       text not null
                     constraint notificacion_destinatario_valido
                     check (btrim(destinatario) <> '' and length(destinatario) <= 120),
  payload            jsonb,
  estado             text not null default 'PENDIENTE'
                     constraint notificacion_estado_valido
                     check (estado in ('PENDIENTE', 'ENVIANDO', 'ENVIADA', 'FALLIDA', 'CANCELADA')),
  intentos           integer not null default 0
                     constraint notificacion_intentos_no_negativos check (intentos >= 0),
  proximo_intento_at timestamptz not null default now(),
  vence_at           timestamptz not null,
  solicitud_id       bigint,
  ultimo_error       text
                     constraint notificacion_ultimo_error_valido check (length(ultimo_error) <= 500),
  enviada_at         timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint notificacion_estudio_segun_tipo check ((tipo = 'RESULTADO') = (estudio_id is not null)),
  constraint notificacion_enviada_segun_estado check ((estado = 'ENVIADA') = (enviada_at is not null)),
  constraint notificacion_solicitud_al_enviar check (estado <> 'ENVIANDO' or solicitud_id is not null)
);
comment on table public.notificacion is 'Outbox de notificaciones al paciente (RF-37, RF-38, RNF-17). Se encola sola al crear la orden (TURNO) y al completar un estudio (RESULTADO) si el paciente tiene correo; la despacha app.despachar_notificaciones() (pg_cron) con reintentos. Ver docs/notificaciones.md.';
comment on column public.notificacion.canal is 'EMAIL | WHATSAPP. Hoy solo se despacha EMAIL; WHATSAPP queda para la API de WhatsApp (fase posterior).';
comment on column public.notificacion.tipo is 'TURNO (confirmación de la orden y sus turnos) | RESULTADO (aviso de un estudio completado).';
comment on column public.notificacion.destinatario is 'Correo del paciente. Se toma al encolar y se actualiza con el correo vigente en cada intento.';
comment on column public.notificacion.payload is 'Datos con los que se armó el último mensaje enviado (paciente, orden, turnos o servicio). NULL hasta el primer intento.';
comment on column public.notificacion.estado is 'PENDIENTE (espera su próximo intento) | ENVIANDO (petición en curso) | ENVIADA | FALLIDA (rechazo definitivo o vencida) | CANCELADA (orden anulada o paciente sin correo).';
comment on column public.notificacion.intentos is 'Intentos de envío hechos (cada POST a la Edge Function cuenta uno).';
comment on column public.notificacion.proximo_intento_at is 'PENDIENTE: no se intenta antes de esta hora (espera creciente: 1, 2, 4… hasta 60 min). ENVIANDO: hasta cuándo se espera la respuesta.';
comment on column public.notificacion.vence_at is 'Después de esta hora ya no se intenta: TURNO 2 días, RESULTADO 7 días (lo que dura el enlace de resultados).';
comment on column public.notificacion.solicitud_id is 'Id de la última petición de pg_net (net._http_response.id).';

create index notificacion_paciente_id_idx on public.notificacion (paciente_id);
create index notificacion_orden_id_idx on public.notificacion (orden_id);
create index notificacion_estudio_id_idx on public.notificacion (estudio_id);
create unique index notificacion_turno_unico_idx on public.notificacion (orden_id, canal) where tipo = 'TURNO';
create unique index notificacion_resultado_unico_idx on public.notificacion (estudio_id, canal) where tipo = 'RESULTADO';
create index notificacion_cola_idx on public.notificacion (proximo_intento_at)
  where estado in ('PENDIENTE', 'ENVIANDO');

create trigger notificacion_set_updated_at
  before update on public.notificacion
  for each row execute function app.tg_set_updated_at();

-- RLS: admin y Recepción ven la cola (el contacto del paciente es de ellos,
-- §10). Nadie escribe con su sesión: solo los triggers y el despachador.
alter table public.notificacion enable row level security;
revoke all on public.notificacion from anon, authenticated;
grant select on public.notificacion to authenticated;
create policy notificacion_select_admin_recepcion on public.notificacion
  for select to authenticated
  using ((select app.tiene_rol('admin', 'recepcion')));

select app.habilitar_auditoria('public.notificacion');

-- -----------------------------------------------------------------------------
-- Encolar
-- -----------------------------------------------------------------------------
-- SECURITY DEFINER: un técnico completa el estudio y no ve el correo del
-- paciente (§10), pero la notificación debe encolarse igual.
create function app.tg_notificacion_turno()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_correo text;
begin
  select p.correo into v_correo from public.paciente p where p.id = new.paciente_id;
  if v_correo is not null then
    insert into public.notificacion (paciente_id, orden_id, tipo, destinatario, vence_at)
    values (new.paciente_id, new.id, 'TURNO', v_correo, now() + interval '2 days')
    on conflict (orden_id, canal) where tipo = 'TURNO' do nothing;
  end if;
  return null;
end;
$$;
comment on function app.tg_notificacion_turno() is 'Trigger AFTER INSERT en orden: encola la confirmación de turno por correo si el paciente tiene correo.';
revoke execute on function app.tg_notificacion_turno() from public, anon, authenticated;

create trigger orden_notificar_turno
  after insert on public.orden
  for each row execute function app.tg_notificacion_turno();

create function app.tg_notificacion_resultado()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_paciente_id bigint;
  v_correo      text;
begin
  select o.paciente_id, p.correo into v_paciente_id, v_correo
  from public.orden o
  join public.paciente p on p.id = o.paciente_id
  where o.id = new.orden_id;
  if v_correo is not null then
    insert into public.notificacion (paciente_id, orden_id, estudio_id, tipo, destinatario, vence_at)
    values (v_paciente_id, new.orden_id, new.id, 'RESULTADO', v_correo, now() + interval '7 days')
    on conflict (estudio_id, canal) where tipo = 'RESULTADO' do nothing;
  end if;
  return null;
end;
$$;
comment on function app.tg_notificacion_resultado() is 'Trigger AFTER UPDATE en estudio: al pasar a COMPLETADO encola el aviso de resultados por correo si el paciente tiene correo.';
revoke execute on function app.tg_notificacion_resultado() from public, anon, authenticated;

create trigger estudio_notificar_resultado
  after update of estado on public.estudio
  for each row
  when (new.estado = 'COMPLETADO' and old.estado is distinct from 'COMPLETADO')
  execute function app.tg_notificacion_resultado();

-- -----------------------------------------------------------------------------
-- Contenido del mensaje (lo arma la Edge Function con estos datos)
-- -----------------------------------------------------------------------------
create function app.contenido_notificacion(p_id bigint)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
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
  )
  from public.notificacion n
  join public.orden o on o.id = n.orden_id
  join public.paciente p on p.id = n.paciente_id
  where n.id = p_id;
$$;
comment on function app.contenido_notificacion(bigint) is 'Datos del mensaje de una notificación: paciente, orden, fecha y turnos (TURNO) o servicio y área (RESULTADO). Sin resultados clínicos.';
revoke execute on function app.contenido_notificacion(bigint) from public, anon, authenticated;

-- Mensaje de error legible de la respuesta de la Edge Function.
create function app.mensaje_respuesta(p_contenido text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
begin
  return left(nullif(btrim(p_contenido::jsonb ->> 'message'), ''), 500);
exception when others then
  return left(nullif(btrim(p_contenido), ''), 200);
end;
$$;
comment on function app.mensaje_respuesta(text) is 'Extrae "message" del JSON de respuesta (o el texto recortado si no es JSON).';
revoke execute on function app.mensaje_respuesta(text) from public, anon, authenticated;

-- Fallo transitorio: vuelve a PENDIENTE con espera creciente (1, 2, 4, …, 60
-- min) o, si ya venció, queda FALLIDA.
create function app.reprogramar_notificacion(p_id bigint, p_error text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_estado text;
begin
  update public.notificacion n
  set estado = case when now() >= n.vence_at then 'FALLIDA' else 'PENDIENTE' end,
      proximo_intento_at = now() + least(
        interval '1 minute' * power(2, greatest(n.intentos - 1, 0))::integer,
        interval '60 minutes'),
      ultimo_error = left(case when now() >= n.vence_at
                               then 'Venció sin poder enviarse. Último error: ' || coalesce(p_error, 'desconocido')
                               else coalesce(p_error, 'Error desconocido') end, 500)
  where n.id = p_id
  returning n.estado into v_estado;
  return v_estado;
end;
$$;
comment on function app.reprogramar_notificacion(bigint, text) is 'Fallo transitorio de un envío: PENDIENTE con espera creciente (máximo 60 min), o FALLIDA si ya pasó vence_at.';
revoke execute on function app.reprogramar_notificacion(bigint, text) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Despachador (pg_cron)
-- -----------------------------------------------------------------------------
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

create function app.despachar_notificaciones(p_limite integer default 20)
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
  v_solicitud  bigint;
  v_estado     text;
  v_enviadas   integer := 0;
  v_reintentos integer := 0;
  v_fallidas   integer := 0;
  v_canceladas integer := 0;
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
      -- Sin respuesta todavía. Si pasó el plazo, se reintenta (la respuesta se
      -- perdió o pg_net no llegó a la función).
      if now() >= r.proximo_intento_at then
        v_estado := app.reprogramar_notificacion(r.id, 'Sin respuesta de la función de envío.');
        if v_estado = 'FALLIDA' then v_fallidas := v_fallidas + 1; else v_reintentos := v_reintentos + 1; end if;
      end if;
    elsif r.status_code = 200 then
      update public.notificacion
      set estado = 'ENVIADA', enviada_at = now(), ultimo_error = null
      where id = r.id;
      v_enviadas := v_enviadas + 1;
    elsif r.status_code = 422 then
      -- Rechazo definitivo del proveedor (p. ej. dirección inválida).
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

  -- 2. Canceladas (orden anulada o paciente sin correo) y vencidas.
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
      select n.id, n.tipo, p.correo
      from public.notificacion n
      join public.paciente p on p.id = n.paciente_id
      where n.estado = 'PENDIENTE' and n.canal = 'EMAIL' and n.proximo_intento_at <= now()
      order by n.proximo_intento_at, n.id
      limit greatest(least(coalesce(p_limite, 20), 100), 1)
      for update of n skip locked
    loop
      v_contenido := app.contenido_notificacion(r.id);
      v_solicitud := net.http_post(
        url := v_url,
        body := jsonb_build_object('id', r.id, 'tipo', r.tipo, 'destinatario', r.correo, 'datos', v_contenido),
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
    'solicitadas', v_solicitadas);
end;
$$;
comment on function app.despachar_notificaciones(integer) is 'La llama pg_cron cada 2 minutos: procesa las respuestas de pg_net (ENVIADA / FALLIDA / reintento), cancela y vence, y envía hasta p_limite (máx. 100) PENDIENTE a la Edge Function enviar-notificaciones con la URL y el secreto de Vault (notificaciones_url, notificaciones_secreto). Devuelve un resumen.';
revoke execute on function app.despachar_notificaciones(integer) from public, anon, authenticated;

select cron.schedule('enviar-notificaciones', '*/2 * * * *', 'select app.despachar_notificaciones()');
