-- TITA-212 (follow-ups de M6-01): correo no configurado como estado propio.
--
-- Antes, si la Edge Function enviar-notificaciones no tenía CORREO_API_KEY /
-- CORREO_REMITENTE (o el remitente no era válido), respondía 503 y la
-- notificación se reintentaba con espera creciente hasta vencer: gastaba
-- intentos y llenaba audit_log con dos entradas por intento sin información.
--
-- Ahora la función responde 503 con {"codigo":"CORREO_NO_CONFIGURADO"} y el
-- despachador deja la notificación en el estado NO_CONFIGURADA:
--   * no se reintenta sola ni descuenta el intento;
--   * deja una sola entrada clara en audit_log (ultimo_error explica qué falta);
--   * cuando el dueño configura el correo, app.reanudar_notificaciones_no_configuradas()
--     la devuelve a PENDIENTE (o FALLIDA si ya venció).
-- La demo sigue funcionando sin Resend: las notificaciones quedan NO_CONFIGURADA.
--
-- Reversión: supabase/rollbacks/20261214080000_notificaciones_no_configuradas.down.sql

-- -----------------------------------------------------------------------------
-- Estado NO_CONFIGURADA
-- -----------------------------------------------------------------------------
alter table public.notificacion drop constraint notificacion_estado_valido;
alter table public.notificacion add constraint notificacion_estado_valido
  check (estado in ('PENDIENTE', 'ENVIANDO', 'ENVIADA', 'FALLIDA', 'CANCELADA', 'NO_CONFIGURADA'));
comment on column public.notificacion.estado is 'PENDIENTE (espera su próximo intento) | ENVIANDO (petición en curso) | ENVIADA | FALLIDA (rechazo definitivo o vencida) | CANCELADA (orden anulada o paciente sin correo) | NO_CONFIGURADA (el correo de la Edge Function no está configurado; no se reintenta hasta app.reanudar_notificaciones_no_configuradas()).';

-- Código de la respuesta JSON de la Edge Function ("codigo"), o NULL.
create function app.codigo_respuesta(p_contenido text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
begin
  return left(nullif(btrim(p_contenido::jsonb ->> 'codigo'), ''), 60);
exception when others then
  return null;
end;
$$;
comment on function app.codigo_respuesta(text) is 'Extrae "codigo" del JSON de respuesta de la Edge Function (NULL si no hay o no es JSON).';
revoke execute on function app.codigo_respuesta(text) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Reanudar después de configurar el correo
-- -----------------------------------------------------------------------------
create function app.reanudar_notificaciones_no_configuradas()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_reanudadas integer;
  v_vencidas   integer;
begin
  with v as (
    update public.notificacion n
    set estado = 'FALLIDA',
        ultimo_error = left('Venció sin poder enviarse. Último error: ' || coalesce(n.ultimo_error, 'El correo no está configurado.'), 500)
    where n.estado = 'NO_CONFIGURADA' and n.vence_at <= now()
    returning n.id
  )
  select count(*) into v_vencidas from v;

  with r as (
    update public.notificacion n
    set estado = 'PENDIENTE', proximo_intento_at = now(), ultimo_error = null
    where n.estado = 'NO_CONFIGURADA'
    returning n.id
  )
  select count(*) into v_reanudadas from r;

  return jsonb_build_object('reanudadas', v_reanudadas, 'vencidas', v_vencidas);
end;
$$;
comment on function app.reanudar_notificaciones_no_configuradas() is 'Después de configurar CORREO_API_KEY / CORREO_REMITENTE: devuelve a PENDIENTE las notificaciones NO_CONFIGURADA vigentes (salen en la siguiente pasada) y marca FALLIDA las vencidas. Solo postgres (SQL Editor o psql). Ver docs/notificaciones.md.';
revoke execute on function app.reanudar_notificaciones_no_configuradas() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Despachador: único cambio respecto de 20261214070000 = la rama
-- CORREO_NO_CONFIGURADO del paso 1 y el contador no_configuradas del resumen.
-- -----------------------------------------------------------------------------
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
      -- Correo sin configurar en la Edge Function: no es un fallo del envío.
      -- Se aparca sin gastar el intento (un solo UPDATE y una sola entrada de
      -- auditoría) hasta app.reanudar_notificaciones_no_configuradas().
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
comment on function app.despachar_notificaciones(integer) is 'La llama pg_cron cada 2 minutos: procesa las respuestas de pg_net (ENVIADA / FALLIDA / NO_CONFIGURADA / reintento), cancela y vence, y envía hasta p_limite (máx. 100) PENDIENTE a la Edge Function enviar-notificaciones con la URL y el secreto de Vault (notificaciones_url, notificaciones_secreto). Los RESULTADO llevan el enlace de resultados {token, expira_at} (M6-02). Devuelve un resumen.';
revoke execute on function app.despachar_notificaciones(integer) from public, anon, authenticated;
