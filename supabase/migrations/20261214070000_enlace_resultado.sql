-- M6-02 — Enlace seguro de resultados con página de descarga
-- (RF-38, RNF-08, RNF-09). TITA-174.
--
--   * public.enlace_resultado: enlace a los resultados de UNA orden. En la base
--     solo queda el hash SHA-256 del token (nunca el token). Vence a los 7 días.
--     Tras 5 fechas de nacimiento incorrectas seguidas se bloquea 15 minutos; a
--     los 20 fallos en total queda bloqueado (el paciente debe acercarse).
--   * public.descarga_resultado: registro inmutable de cada descarga (informe
--     de laboratorio o archivo) hecha con un enlace.
--   * Se crean de dos formas:
--       - crear_enlace_resultado(orden): Recepción/admin (botón de WhatsApp,
--         M6-03). Devuelve el token una sola vez.
--       - Automático en el aviso de RESULTADO por correo (M6-01): el despachador
--         crea un enlace por notificación. Su token se deriva con HMAC de la
--         clave de Vault `enlaces_resultado_clave` y el id de la notificación:
--         así un reintento manda el MISMO enlace (el correo sigue siendo
--         idempotente) sin guardar el token.
--   * Acceso del paciente (rol anon; los llama la Edge Function
--     resultados-paciente con la anon key, sin sesión):
--       - estado_enlace_resultado(token): ¿válido, vencido, bloqueado?
--       - abrir_enlace_resultado(token, fecha_nacimiento): lista de estudios.
--       - descargar_resultado(token, fecha_nacimiento, estudio, archivo):
--         registra la descarga y devuelve el informe o la ruta del archivo
--         (la Edge Function la firma con la service role).
--     No lanzan excepciones por fecha incorrecta: devuelven {estado}, para que
--     el contador de intentos se guarde (una excepción lo revertiría).
--
-- Reversión: supabase/rollbacks/20261214070000_enlace_resultado.down.sql

-- -----------------------------------------------------------------------------
-- Tablas
-- -----------------------------------------------------------------------------
create table public.enlace_resultado (
  id                bigint generated always as identity primary key,
  orden_id          bigint not null
                    references public.orden (id) on delete restrict,
  notificacion_id   bigint
                    constraint enlace_resultado_notificacion_unica unique
                    references public.notificacion (id) on delete restrict,
  token_hash        bytea not null
                    constraint enlace_resultado_token_hash_unico unique
                    constraint enlace_resultado_token_hash_valido check (octet_length(token_hash) = 32),
  expira_at         timestamptz not null,
  intentos_fallidos integer not null default 0
                    constraint enlace_resultado_intentos_validos check (intentos_fallidos between 0 and 5),
  fallos_totales    integer not null default 0
                    constraint enlace_resultado_fallos_validos check (fallos_totales >= 0),
  bloqueado_hasta   timestamptz,
  ultimo_acceso_at  timestamptz,
  created_at        timestamptz not null default now(),
  created_by        uuid references auth.users (id) on delete restrict,
  updated_at        timestamptz not null default now(),
  constraint enlace_resultado_expira_posterior check (expira_at > created_at)
);
comment on table public.enlace_resultado is 'Enlace seguro a los resultados de una orden (RF-38, RNF-08/09). Solo se guarda el hash SHA-256 del token. Vence a los 7 días; 5 fechas de nacimiento incorrectas seguidas lo bloquean 15 minutos y 20 en total lo bloquean del todo. Ver docs/enlace-resultados.md.';
comment on column public.enlace_resultado.notificacion_id is 'Aviso de RESULTADO por correo que lo creó (token derivado por HMAC). NULL si lo creó Recepción.';
comment on column public.enlace_resultado.token_hash is 'SHA-256 del token (64 caracteres hexadecimales). El token no se guarda.';
comment on column public.enlace_resultado.intentos_fallidos is 'Fechas de nacimiento incorrectas seguidas desde el último acierto o bloqueo. Al llegar a 5 se bloquea 15 minutos y vuelve a 0.';
comment on column public.enlace_resultado.fallos_totales is 'Fechas incorrectas en toda la vida del enlace. A los 20 el enlace queda bloqueado definitivamente.';
comment on column public.enlace_resultado.bloqueado_hasta is 'Bloqueo temporal por intentos fallidos. Mientras dure no se revisa la fecha.';
comment on column public.enlace_resultado.created_by is 'Usuario que lo creó (Recepción/admin). NULL = el sistema (aviso por correo).';

create index enlace_resultado_orden_id_idx on public.enlace_resultado (orden_id);
create index enlace_resultado_created_by_idx on public.enlace_resultado (created_by) where created_by is not null;

create trigger enlace_resultado_set_updated_at
  before update on public.enlace_resultado
  for each row execute function app.tg_set_updated_at();

alter table public.enlace_resultado enable row level security;
revoke all on public.enlace_resultado from anon, authenticated;
grant select on public.enlace_resultado to authenticated;
create policy enlace_resultado_select_admin_recepcion on public.enlace_resultado
  for select to authenticated
  using ((select app.tiene_rol('admin', 'recepcion')));

select app.habilitar_auditoria('public.enlace_resultado');

create table public.descarga_resultado (
  id          bigint generated always as identity primary key,
  enlace_id   bigint not null
              references public.enlace_resultado (id) on delete restrict,
  estudio_id  bigint not null
              references public.estudio (id) on delete restrict,
  archivo_id  bigint
              references public.archivo_estudio (id) on delete restrict,
  recurso     text not null
              constraint descarga_resultado_recurso_valido check (btrim(recurso) <> '' and length(recurso) <= 200),
  fecha       timestamptz not null default now()
);
comment on table public.descarga_resultado is 'Registro inmutable de cada descarga de resultados hecha por el paciente con un enlace (informe_lab:<estudio>:v<n> o archivo_estudio:<id>). Equivale a acceso_expediente para quien no tiene usuario. Solo lo lee el admin.';

create index descarga_resultado_enlace_id_idx on public.descarga_resultado (enlace_id, fecha desc);
create index descarga_resultado_estudio_id_idx on public.descarga_resultado (estudio_id);
create index descarga_resultado_archivo_id_idx on public.descarga_resultado (archivo_id) where archivo_id is not null;

-- Como acceso_expediente: solo agregar y solo el admin lee.
alter table public.descarga_resultado enable row level security;
revoke all on public.descarga_resultado from anon, authenticated;
revoke insert, update, delete, truncate on public.descarga_resultado from service_role;
grant select on public.descarga_resultado to authenticated;
create policy descarga_resultado_select_admin on public.descarga_resultado
  for select to authenticated
  using ((select app.es_admin()));
create trigger descarga_resultado_sin_update
  before update on public.descarga_resultado
  for each statement execute function app.tg_bloquear_modificacion();
-- Auditada como toda tabla de negocio (incluye el bloqueo de DELETE/TRUNCATE).
select app.habilitar_auditoria('public.descarga_resultado');

-- -----------------------------------------------------------------------------
-- Clave HMAC de los enlaces de los correos (Vault). Se crea una sola vez y no se
-- rota en cada deploy: así los reintentos de un aviso generan el mismo enlace.
-- -----------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'enlaces_resultado_clave') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'),
      'enlaces_resultado_clave', 'Clave HMAC de los enlaces de resultados de los correos (M6-02).');
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- Funciones internas
-- -----------------------------------------------------------------------------
create function app.hash_token_enlace(p_token text)
returns bytea
language sql
immutable
set search_path = ''
as $$
  select case when p_token ~ '^[0-9a-f]{64}$'
              then extensions.digest(p_token, 'sha256') end
$$;
comment on function app.hash_token_enlace(text) is 'SHA-256 de un token de enlace (64 hex en minúsculas). NULL si el formato no es válido.';
revoke execute on function app.hash_token_enlace(text) from public, anon, authenticated;

-- Hay resultados que entregar: algún estudio COMPLETADO o ENTREGADO.
create function app.orden_tiene_resultados(p_orden_id bigint)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.estudio e
                 where e.orden_id = p_orden_id and e.estado in ('COMPLETADO', 'ENTREGADO'))
$$;
revoke execute on function app.orden_tiene_resultados(bigint) from public, anon, authenticated;

-- Token del enlace de una notificación de RESULTADO. Crea el enlace la primera
-- vez (vence 7 días después). NULL si falta la clave en Vault o la orden ya no
-- tiene resultados que mostrar. La usa solo el despachador.
create function app.enlace_para_notificacion(p_notificacion_id bigint)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_clave  text;
  v_token  text;
  v_orden  bigint;
  v_expira timestamptz;
begin
  select s.decrypted_secret into v_clave
  from vault.decrypted_secrets s where s.name = 'enlaces_resultado_clave';
  if v_clave is null then
    return null;
  end if;

  select n.orden_id into v_orden from public.notificacion n
  where n.id = p_notificacion_id and n.tipo = 'RESULTADO';
  if v_orden is null or not app.orden_tiene_resultados(v_orden) then
    return null;
  end if;

  v_token := encode(extensions.hmac('notificacion:' || p_notificacion_id, v_clave, 'sha256'), 'hex');

  insert into public.enlace_resultado (orden_id, notificacion_id, token_hash, expira_at)
  values (v_orden, p_notificacion_id, extensions.digest(v_token, 'sha256'), now() + interval '7 days')
  on conflict (notificacion_id) do nothing;

  select e.expira_at into v_expira from public.enlace_resultado e
  where e.notificacion_id = p_notificacion_id and e.token_hash = extensions.digest(v_token, 'sha256');
  if v_expira is null then
    -- La clave cambió después de crear el enlace: el token ya no coincide.
    return null;
  end if;

  return jsonb_build_object('token', v_token, 'expira_at', v_expira);
end;
$$;
comment on function app.enlace_para_notificacion(bigint) is 'Token {token, expira_at} del enlace de resultados de un aviso RESULTADO: HMAC(enlaces_resultado_clave, notificación), estable entre reintentos. Crea el enlace (7 días) la primera vez. NULL sin clave en Vault o sin resultados listos.';
revoke execute on function app.enlace_para_notificacion(bigint) from public, anon, authenticated;

-- Valida token + fecha de nacimiento y lleva la cuenta de intentos.
-- estado: OK | NO_ENCONTRADO | VENCIDO | BLOQUEADO | FECHA_INCORRECTA.
create function app.validar_enlace_resultado(
  p_token text,
  p_fecha_nacimiento date,
  out estado text,
  out enlace_id bigint,
  out orden_id bigint,
  out bloqueado_hasta timestamptz,
  out intentos_restantes integer
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_enlace public.enlace_resultado;
  v_fecha  date;
begin
  select e.* into v_enlace from public.enlace_resultado e
  where e.token_hash = app.hash_token_enlace(p_token)
  for update;
  -- Una orden anulada no muestra resultados: el enlace deja de existir.
  if not found or exists (select 1 from public.orden o where o.id = v_enlace.orden_id and o.anulado_at is not null) then
    estado := 'NO_ENCONTRADO';
    return;
  end if;
  if now() >= v_enlace.expira_at then
    estado := 'VENCIDO';
    return;
  end if;
  if v_enlace.fallos_totales >= 20 then
    estado := 'BLOQUEADO';
    return;
  end if;
  if v_enlace.bloqueado_hasta is not null and now() < v_enlace.bloqueado_hasta then
    estado := 'BLOQUEADO';
    bloqueado_hasta := v_enlace.bloqueado_hasta;
    return;
  end if;
  if p_fecha_nacimiento is null then
    -- Solo se consultó el estado (al abrir la página).
    estado := 'OK';
    enlace_id := v_enlace.id;
    orden_id := v_enlace.orden_id;
    intentos_restantes := 5 - v_enlace.intentos_fallidos;
    return;
  end if;

  select p.fecha_nacimiento into v_fecha
  from public.orden o join public.paciente p on p.id = o.paciente_id
  where o.id = v_enlace.orden_id;

  if v_fecha is distinct from p_fecha_nacimiento then
    update public.enlace_resultado e
    set intentos_fallidos = case when e.intentos_fallidos + 1 >= 5 then 0 else e.intentos_fallidos + 1 end,
        fallos_totales = e.fallos_totales + 1,
        bloqueado_hasta = case when e.intentos_fallidos + 1 >= 5 then now() + interval '15 minutes'
                               else e.bloqueado_hasta end
    where e.id = v_enlace.id
    returning e.* into v_enlace;
    if v_enlace.fallos_totales >= 20 then
      estado := 'BLOQUEADO';
    elsif v_enlace.intentos_fallidos = 0 then
      estado := 'BLOQUEADO';
      bloqueado_hasta := v_enlace.bloqueado_hasta;
    else
      estado := 'FECHA_INCORRECTA';
      intentos_restantes := 5 - v_enlace.intentos_fallidos;
    end if;
    return;
  end if;

  update public.enlace_resultado e
  set intentos_fallidos = 0, bloqueado_hasta = null, ultimo_acceso_at = now()
  where e.id = v_enlace.id;
  estado := 'OK';
  enlace_id := v_enlace.id;
  orden_id := v_enlace.orden_id;
end;
$$;
comment on function app.validar_enlace_resultado(text, date) is 'Valida el token y la fecha de nacimiento del paciente de la orden. Sin fecha solo informa el estado del enlace. Fecha incorrecta: suma intentos (5 seguidos = bloqueo de 15 min; 20 en total = bloqueo definitivo). Acierto: reinicia los intentos.';
revoke execute on function app.validar_enlace_resultado(text, date) from public, anon, authenticated;

-- Respuesta pública cuando el enlace no sirve (sin datos del paciente).
create function app.respuesta_enlace_no_valido(p_estado text, p_bloqueado_hasta timestamptz, p_restantes integer)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'estado', p_estado,
    'bloqueado_hasta', p_bloqueado_hasta,
    'intentos_restantes', p_restantes))
$$;
revoke execute on function app.respuesta_enlace_no_valido(text, timestamptz, integer) from public, anon, authenticated;

-- Informe de laboratorio vigente (última versión firmada) de un estudio, con
-- los mismos campos que usa el informe impreso del sistema. NULL si no hay.
create function app.informe_lab_vigente(p_estudio_id bigint)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_estudio    public.estudio;
  v_correccion public.correccion_informe;
  v_parametros jsonb;
begin
  select e.* into v_estudio from public.estudio e where e.id = p_estudio_id;
  if v_estudio.estado not in ('COMPLETADO', 'ENTREGADO') or v_estudio.validado_at is null then
    return null;
  end if;
  select c.* into v_correccion from public.correccion_informe c where c.id = app.correccion_vigente(p_estudio_id);

  select jsonb_agg(jsonb_build_object(
           'codigo', p.codigo,
           'nombre', r.nombre,
           'tipo', p.tipo,
           'unidad', r.unidad,
           'rango_minimo', r.rango_minimo,
           'rango_maximo', r.rango_maximo,
           'rango_texto', r.rango_texto,
           'valor', r.valor,
           'fuera_rango', r.fuera_rango,
           'bandera', r.bandera
         ) order by p.posicion, p.id)
  into v_parametros
  from public.resultado_lab r
  join public.parametro_lab p on p.id = r.parametro_id
  where r.estudio_id = p_estudio_id
    and r.correccion_id is not distinct from v_correccion.id
    and r.valor is not null;
  if v_parametros is null then
    return null;
  end if;

  return (
    select jsonb_build_object(
      'estudio_id', v_estudio.id,
      'version', coalesce(v_correccion.version, 1),
      'motivo_correccion', v_correccion.motivo,
      'validado_at', coalesce(v_correccion.firmado_at, v_estudio.validado_at),
      'validado_nombre', coalesce(v_correccion.firmado_nombre, v_estudio.validado_nombre),
      'validado_registro', case when v_correccion.id is null then v_estudio.validado_registro
                                else v_correccion.firmado_registro end,
      'servicio', s.nombre,
      'orden', o.codigo,
      'paciente', jsonb_build_object(
        'nombre', p.apellidos || ' ' || p.nombres,
        'identificacion', p.identificacion,
        'sexo', case p.sexo when 'F' then 'Femenino' when 'M' then 'Masculino' else p.sexo end,
        'edad', public.edad(p)),
      'parametros', v_parametros)
    from public.orden o
    join public.paciente p on p.id = o.paciente_id
    join public.servicio s on s.id = v_estudio.servicio_id
    where o.id = v_estudio.orden_id);
end;
$$;
comment on function app.informe_lab_vigente(bigint) is 'Informe de laboratorio firmado vigente de un estudio COMPLETADO o ENTREGADO (paciente, firma, parámetros con valor). NULL si no hay. Lo usa descargar_resultado.';
revoke execute on function app.informe_lab_vigente(bigint) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- RPC: Recepción / admin crean un enlace (botón de WhatsApp, M6-03)
-- -----------------------------------------------------------------------------
create function public.crear_enlace_resultado(p_orden_id bigint)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_orden  public.orden;
  v_token  text;
  v_expira timestamptz := now() + interval '7 days';
begin
  perform app.exigir_rol('admin', 'recepcion');

  select o.* into v_orden from public.orden o where o.id = p_orden_id;
  if not found then
    raise exception using errcode = 'P0002', hint = 'NO_ENCONTRADO',
      message = 'No se encontró la orden.';
  end if;
  if v_orden.anulado_at is not null then
    raise exception using errcode = 'P0001', hint = 'ORDEN_ANULADA',
      message = 'La orden está anulada.';
  end if;
  if not app.orden_tiene_resultados(p_orden_id) then
    raise exception using errcode = 'P0001', hint = 'SIN_RESULTADOS_LISTOS',
      message = 'La orden todavía no tiene resultados listos para enviar.';
  end if;

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.enlace_resultado (orden_id, token_hash, expira_at, created_by)
  values (p_orden_id, extensions.digest(v_token, 'sha256'), v_expira, auth.uid());

  return jsonb_build_object('token', v_token, 'expira_at', v_expira);
end;
$$;
comment on function public.crear_enlace_resultado(bigint) is 'Admin o Recepción. Crea un enlace a los resultados de la orden (válido 7 días) y devuelve {token, expira_at}. El token se muestra una sola vez (en la base solo queda su hash). La página pública es <app>/#/r/<token>. Errores: NO_ENCONTRADO, ORDEN_ANULADA, SIN_RESULTADOS_LISTOS.';
revoke execute on function public.crear_enlace_resultado(bigint) from public, anon;
grant execute on function public.crear_enlace_resultado(bigint) to authenticated;

-- -----------------------------------------------------------------------------
-- RPC públicas (anon): las llama la Edge Function resultados-paciente
-- -----------------------------------------------------------------------------
create function public.estado_enlace_resultado(p_token text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v record;
begin
  select * into v from app.validar_enlace_resultado(p_token, null);
  return app.respuesta_enlace_no_valido(v.estado, v.bloqueado_hasta, v.intentos_restantes);
end;
$$;
comment on function public.estado_enlace_resultado(text) is 'Público (anon). Estado de un enlace sin pedir la fecha: {estado: OK | NO_ENCONTRADO | VENCIDO | BLOQUEADO, bloqueado_hasta?, intentos_restantes?}. No devuelve datos del paciente.';
revoke execute on function public.estado_enlace_resultado(text) from public, authenticated;
grant execute on function public.estado_enlace_resultado(text) to anon;

create function public.abrir_enlace_resultado(p_token text, p_fecha_nacimiento date)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v record;
begin
  if p_fecha_nacimiento is null then
    return app.respuesta_enlace_no_valido('FECHA_INCORRECTA', null, null);
  end if;
  select * into v from app.validar_enlace_resultado(p_token, p_fecha_nacimiento);
  if v.estado <> 'OK' then
    return app.respuesta_enlace_no_valido(v.estado, v.bloqueado_hasta, v.intentos_restantes);
  end if;

  return (
    select jsonb_build_object(
      'estado', 'OK',
      'paciente', p.nombres || ' ' || p.apellidos,
      'orden', o.codigo,
      'fecha', to_char(o.fecha, 'YYYY-MM-DD'),
      'expira_at', (select e.expira_at from public.enlace_resultado e where e.id = v.enlace_id),
      'estudios', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', e.id,
                 'servicio', s.nombre,
                 'area', a.nombre,
                 'listo', e.estado in ('COMPLETADO', 'ENTREGADO'),
                 'informe', e.estado in ('COMPLETADO', 'ENTREGADO') and app.informe_lab_vigente(e.id) is not null,
                 'archivos', case when e.estado in ('COMPLETADO', 'ENTREGADO') then coalesce((
                   select jsonb_agg(jsonb_build_object(
                            'id', f.id, 'nombre', f.nombre_original, 'tipo_mime', f.tipo_mime,
                            'tamano_bytes', f.tamano_bytes) order by f.created_at, f.id)
                   from public.archivo_estudio f where f.estudio_id = e.id), '[]'::jsonb)
                   else '[]'::jsonb end
               ) order by a.nombre, s.nombre, e.id)
        from public.estudio e
        join public.servicio s on s.id = e.servicio_id
        join public.area a on a.codigo = e.area
        where e.orden_id = o.id and e.estado <> 'ANULADO'), '[]'::jsonb))
    from public.orden o
    join public.paciente p on p.id = o.paciente_id
    where o.id = v.orden_id);
end;
$$;
comment on function public.abrir_enlace_resultado(text, date) is 'Público (anon). Con el token y la fecha de nacimiento correcta devuelve {estado: OK, paciente, orden, fecha, expira_at, estudios[{id, servicio, area, listo, informe, archivos[]}]}. Si no: {estado: NO_ENCONTRADO | VENCIDO | BLOQUEADO | FECHA_INCORRECTA, bloqueado_hasta?, intentos_restantes?}. 5 fechas incorrectas seguidas bloquean el enlace 15 minutos.';
revoke execute on function public.abrir_enlace_resultado(text, date) from public, authenticated;
grant execute on function public.abrir_enlace_resultado(text, date) to anon;

create function public.descargar_resultado(
  p_token text,
  p_fecha_nacimiento date,
  p_estudio_id bigint,
  p_archivo_id bigint default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v         record;
  v_estudio public.estudio;
  v_archivo public.archivo_estudio;
  v_informe jsonb;
begin
  if p_fecha_nacimiento is null then
    return app.respuesta_enlace_no_valido('FECHA_INCORRECTA', null, null);
  end if;
  select * into v from app.validar_enlace_resultado(p_token, p_fecha_nacimiento);
  if v.estado <> 'OK' then
    return app.respuesta_enlace_no_valido(v.estado, v.bloqueado_hasta, v.intentos_restantes);
  end if;

  select e.* into v_estudio from public.estudio e
  where e.id = p_estudio_id and e.orden_id = v.orden_id and e.estado in ('COMPLETADO', 'ENTREGADO');
  if not found then
    return jsonb_build_object('estado', 'NO_DISPONIBLE');
  end if;

  if p_archivo_id is not null then
    select f.* into v_archivo from public.archivo_estudio f
    where f.id = p_archivo_id and f.estudio_id = v_estudio.id;
    if not found then
      return jsonb_build_object('estado', 'NO_DISPONIBLE');
    end if;
    insert into public.descarga_resultado (enlace_id, estudio_id, archivo_id, recurso)
    values (v.enlace_id, v_estudio.id, v_archivo.id, 'archivo_estudio:' || v_archivo.id);
    return jsonb_build_object(
      'estado', 'OK',
      'tipo', 'ARCHIVO',
      'ruta', v_archivo.ruta,
      'nombre', v_archivo.nombre_original,
      'tipo_mime', v_archivo.tipo_mime);
  end if;

  v_informe := app.informe_lab_vigente(v_estudio.id);
  if v_informe is null then
    return jsonb_build_object('estado', 'NO_DISPONIBLE');
  end if;
  insert into public.descarga_resultado (enlace_id, estudio_id, recurso)
  values (v.enlace_id, v_estudio.id, 'informe_lab:' || v_estudio.id || ':v' || (v_informe ->> 'version'));
  return jsonb_build_object('estado', 'OK', 'tipo', 'INFORME', 'informe', v_informe);
end;
$$;
comment on function public.descargar_resultado(text, date, bigint, bigint) is 'Público (anon). Valida token y fecha como abrir_enlace_resultado, registra la descarga en descarga_resultado y devuelve {estado: OK, tipo: ARCHIVO, ruta, nombre, tipo_mime} (p_archivo_id; la Edge Function firma la ruta) o {estado: OK, tipo: INFORME, informe} (sin p_archivo_id: informe de laboratorio vigente). Un estudio que no es de la orden o no está listo: {estado: NO_DISPONIBLE}.';
revoke execute on function public.descargar_resultado(text, date, bigint, bigint) from public, authenticated;
grant execute on function public.descargar_resultado(text, date, bigint, bigint) to anon;

-- -----------------------------------------------------------------------------
-- Despachador: el aviso de RESULTADO lleva el enlace (M6-01 → M6-02).
-- Único cambio respecto de 20261214060000: el body incluye "enlace".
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
    'solicitadas', v_solicitadas);
end;
$$;
comment on function app.despachar_notificaciones(integer) is 'La llama pg_cron cada 2 minutos: procesa las respuestas de pg_net (ENVIADA / FALLIDA / reintento), cancela y vence, y envía hasta p_limite (máx. 100) PENDIENTE a la Edge Function enviar-notificaciones con la URL y el secreto de Vault (notificaciones_url, notificaciones_secreto). Los RESULTADO llevan el enlace de resultados {token, expira_at} (M6-02). Devuelve un resumen.';
revoke execute on function app.despachar_notificaciones(integer) from public, anon, authenticated;
