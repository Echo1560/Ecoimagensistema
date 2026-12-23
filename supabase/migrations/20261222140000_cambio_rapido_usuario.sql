-- =============================================================================
-- TITA-246 — Cambio rápido de usuario con PIN (recomendación #8, riesgo R8).
--
-- Diseño (Backend Dev; lo valida Security Reviewer):
--   * app.pin_usuario: hash bcrypt (pgcrypto, `bf`, costo 10) del PIN de 4 a 6
--     dígitos de cada usuario y su contador de fallos. El PIN nunca se guarda
--     en claro ni en el navegador.
--   * app.dispositivo_usuario: «este usuario inició sesión CON CONTRASEÑA en
--     este navegador». El navegador guarda solo un secreto aleatorio propio
--     (32 bytes, hex); aquí se guarda su SHA-256. Vale 12 h contadas desde el
--     inicio de sesión con contraseña (claim `amr` del JWT), no desde el último
--     cambio por PIN: un cambio por PIN no extiende el plazo.
--   * El navegador NO guarda tokens de los otros usuarios: al bloquear se cierra
--     la sesión actual. Al escribir el PIN correcto, la Edge Function
--     `cambiar-usuario` emite una sesión nueva (service role). Un PIN incorrecto
--     no da acceso porque no hay nada guardado que usar.
--   * 5 PIN incorrectos seguidos bloquean el PIN. Solo se desbloquea iniciando
--     sesión con la contraseña (public.registrar_dispositivo) o definiendo un PIN
--     nuevo desde una sesión iniciada con contraseña.
--   * Sin registro del dispositivo para ese usuario, la verificación responde
--     NO_DISPONIBLE sin mirar el PIN: quien no tiene el secreto del navegador no
--     puede probar PINs ni gastar los intentos de otro.
--   * app.evento_cambio_usuario: registro inmutable de definir/quitar PIN,
--     cambios por PIN, fallos y bloqueos. Lo lee solo el admin del sistema con
--     public.eventos_cambio_usuario.
--   * Las tablas viven en `app` (no expuesto en la API) y no usan el trigger de
--     auditoría genérico para que el hash del PIN no se copie a audit_log.
-- Sin Realtime ni servicios externos: funciona en deploy/local sin internet.
-- Reversión: supabase/rollbacks/20261222140000_cambio_rapido_usuario.down.sql
-- =============================================================================

create extension if not exists pgcrypto with schema extensions;

-- -----------------------------------------------------------------------------
-- 1. Tablas
-- -----------------------------------------------------------------------------
create table app.pin_usuario (
  usuario_id        uuid primary key references auth.users (id) on delete restrict,
  pin_hash          text
                    constraint pin_usuario_hash_bcrypt check (pin_hash is null or pin_hash like '$2_$%'),
  intentos_fallidos integer not null default 0
                    constraint pin_usuario_intentos_validos check (intentos_fallidos between 0 and 5),
  bloqueado_at      timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
comment on table app.pin_usuario is 'PIN de cambio rápido de usuario (TITA-246). Solo el hash bcrypt. pin_hash NULL = sin PIN. Se escribe solo con las RPC de este módulo.';
comment on column app.pin_usuario.intentos_fallidos is 'PIN incorrectos seguidos desde el último acierto o desbloqueo. Al llegar a 5 se fija bloqueado_at.';
comment on column app.pin_usuario.bloqueado_at is 'PIN bloqueado por 5 fallos. Se quita al iniciar sesión con contraseña o al definir un PIN nuevo.';

create trigger pin_usuario_set_updated_at
  before update on app.pin_usuario
  for each row execute function app.tg_set_updated_at();

alter table app.pin_usuario enable row level security;
revoke all on app.pin_usuario from public, anon, authenticated, service_role;
select app.bloquear_borrado('app.pin_usuario');

create table app.dispositivo_usuario (
  id               bigint generated always as identity primary key,
  usuario_id       uuid not null references auth.users (id) on delete restrict,
  dispositivo_hash bytea not null
                   constraint dispositivo_usuario_hash_sha256 check (length(dispositivo_hash) = 32),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  expira_at        timestamptz not null,
  constraint dispositivo_usuario_unico unique (dispositivo_hash, usuario_id)
);
comment on table app.dispositivo_usuario is 'Navegadores donde cada usuario inició sesión con contraseña (TITA-246). Solo el SHA-256 del secreto del navegador. Vigente hasta expira_at (12 h desde ese inicio de sesión).';

create index dispositivo_usuario_usuario_id_idx on app.dispositivo_usuario (usuario_id);

create trigger dispositivo_usuario_set_updated_at
  before update on app.dispositivo_usuario
  for each row execute function app.tg_set_updated_at();

alter table app.dispositivo_usuario enable row level security;
revoke all on app.dispositivo_usuario from public, anon, authenticated, service_role;
select app.bloquear_borrado('app.dispositivo_usuario');

create table app.evento_cambio_usuario (
  id               bigint generated always as identity primary key,
  usuario_id       uuid not null references auth.users (id) on delete restrict,
  evento           text not null
                   constraint evento_cambio_usuario_evento_valido check (evento in (
                     'PIN_DEFINIDO', 'PIN_QUITADO', 'DISPOSITIVO_REGISTRADO',
                     'CAMBIO_PIN', 'PIN_INCORRECTO', 'PIN_BLOQUEADO', 'PIN_DESBLOQUEADO')),
  dispositivo_hash bytea
                   constraint evento_cambio_usuario_hash_sha256 check (dispositivo_hash is null or length(dispositivo_hash) = 32),
  fecha            timestamptz not null default now()
);
comment on table app.evento_cambio_usuario is 'Registro inmutable del cambio rápido de usuario (TITA-246). Lo lee solo el admin del sistema con public.eventos_cambio_usuario.';

create index evento_cambio_usuario_usuario_id_idx on app.evento_cambio_usuario (usuario_id, fecha desc);
create index evento_cambio_usuario_fecha_idx on app.evento_cambio_usuario (fecha desc);

alter table app.evento_cambio_usuario enable row level security;
revoke all on app.evento_cambio_usuario from public, anon, authenticated, service_role;
select app.bloquear_borrado('app.evento_cambio_usuario');
create trigger evento_cambio_usuario_sin_update
  before update on app.evento_cambio_usuario
  for each statement execute function app.tg_bloquear_modificacion();

-- -----------------------------------------------------------------------------
-- 2. Helpers internos
-- -----------------------------------------------------------------------------

-- Hora del inicio de sesión con contraseña de la sesión actual (claim `amr` del
-- JWT), o NULL si la sesión vino de un cambio por PIN (magic link) u otro medio.
create function app.inicio_con_contrasena()
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select max(to_timestamp((m ->> 'timestamp')::double precision))
  from jsonb_array_elements(
    case when jsonb_typeof(auth.jwt() -> 'amr') = 'array' then auth.jwt() -> 'amr' else '[]'::jsonb end
  ) as m
  where m ->> 'method' = 'password'
    and (m ->> 'timestamp') ~ '^[0-9]+(\.[0-9]+)?$'
$$;
comment on function app.inicio_con_contrasena() is 'Instante del inicio de sesión con contraseña de la sesión actual (claim amr del JWT). NULL si la sesión no se abrió con contraseña (p. ej. un cambio por PIN).';
revoke execute on function app.inicio_con_contrasena() from public;
grant execute on function app.inicio_con_contrasena() to authenticated;

-- Exige usuario activo con sesión iniciada con contraseña hace menos de 12 h.
create function app.exigir_sesion_con_contrasena()
returns timestamptz
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_inicio timestamptz := app.inicio_con_contrasena();
begin
  if app.rol_actual() is null then
    raise exception using errcode = '42501',
      message = 'No tiene permisos para realizar esta operación.', hint = 'PERMISO_DENEGADO';
  end if;
  if v_inicio is null or v_inicio <= now() - interval '12 hours' or v_inicio > now() + interval '5 minutes' then
    raise exception using errcode = '42501',
      message = 'Para esto debe iniciar sesión con su correo y contraseña.', hint = 'REQUIERE_CONTRASENA';
  end if;
  return v_inicio;
end;
$$;
comment on function app.exigir_sesion_con_contrasena() is 'Lanza 42501 REQUIERE_CONTRASENA si la sesión actual no se inició con contraseña en las últimas 12 h (p. ej. vino de un cambio por PIN). Devuelve la hora de ese inicio.';
revoke execute on function app.exigir_sesion_con_contrasena() from public;
grant execute on function app.exigir_sesion_con_contrasena() to authenticated;

-- SHA-256 del secreto del navegador; lanza 22023 si no son 64 hex.
create function app.hash_dispositivo(p_dispositivo text)
returns bytea
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_dispositivo is null or p_dispositivo !~ '^[0-9a-f]{64}$' then
    raise exception using errcode = '22023',
      message = 'El identificador del navegador no es válido. Vuelva a iniciar sesión.', hint = 'DATO_INVALIDO';
  end if;
  return extensions.digest(p_dispositivo, 'sha256');
end;
$$;
comment on function app.hash_dispositivo(text) is 'SHA-256 del secreto del navegador (64 caracteres hex en minúsculas). 22023 DATO_INVALIDO si no tiene ese formato.';
revoke execute on function app.hash_dispositivo(text) from public;
grant execute on function app.hash_dispositivo(text) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 3. RPC del usuario autenticado
-- -----------------------------------------------------------------------------

-- Registra el navegador tras iniciar sesión con contraseña. Desbloquea el PIN.
create function public.registrar_dispositivo(p_dispositivo text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_usuario uuid := auth.uid();
  v_inicio  timestamptz := app.exigir_sesion_con_contrasena();
  v_hash    bytea := app.hash_dispositivo(p_dispositivo);
  v_expira  timestamptz := v_inicio + interval '12 hours';
  v_pin     app.pin_usuario;
begin
  insert into app.dispositivo_usuario (usuario_id, dispositivo_hash, expira_at)
  values (v_usuario, v_hash, v_expira)
  on conflict (dispositivo_hash, usuario_id) do update
    set expira_at = greatest(app.dispositivo_usuario.expira_at, excluded.expira_at);

  insert into app.evento_cambio_usuario (usuario_id, evento, dispositivo_hash)
  values (v_usuario, 'DISPOSITIVO_REGISTRADO', v_hash);

  -- La contraseña correcta demuestra quién es: reinicia los fallos del PIN.
  select * into v_pin from app.pin_usuario where usuario_id = v_usuario for update;
  if found and (v_pin.intentos_fallidos > 0 or v_pin.bloqueado_at is not null) then
    update app.pin_usuario set intentos_fallidos = 0, bloqueado_at = null where usuario_id = v_usuario;
    if v_pin.bloqueado_at is not null then
      insert into app.evento_cambio_usuario (usuario_id, evento, dispositivo_hash)
      values (v_usuario, 'PIN_DESBLOQUEADO', v_hash);
    end if;
  end if;

  return jsonb_build_object(
    'expira_at', (select d.expira_at from app.dispositivo_usuario d
                  where d.dispositivo_hash = v_hash and d.usuario_id = v_usuario),
    'pin_definido', coalesce(v_pin.pin_hash is not null, false));
end;
$$;
comment on function public.registrar_dispositivo(text) is 'Llamarla justo después de iniciar sesión con contraseña, con el secreto del navegador (64 hex). Permite cambiar a este usuario con PIN en ese navegador durante 12 h desde ese inicio de sesión y desbloquea su PIN. 42501 REQUIERE_CONTRASENA si la sesión vino de un PIN. Devuelve {expira_at, pin_definido}.';
revoke execute on function public.registrar_dispositivo(text) from public, anon;
grant execute on function public.registrar_dispositivo(text) to authenticated;

-- Define o cambia el PIN propio.
create function public.definir_pin(p_pin text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_usuario uuid := auth.uid();
begin
  perform app.exigir_sesion_con_contrasena();
  if p_pin is null or p_pin !~ '^[0-9]{4,6}$' then
    raise exception using errcode = '22023',
      message = 'El PIN debe tener de 4 a 6 dígitos.', hint = 'DATO_INVALIDO';
  end if;
  -- Ni todos iguales (0000) ni seguidos (1234, 654321).
  if p_pin ~ '^(.)\1+$'
     or strpos('0123456789', p_pin) > 0
     or strpos('9876543210', p_pin) > 0 then
    raise exception using errcode = '22023',
      message = 'Elija un PIN menos obvio: no use dígitos repetidos ni seguidos.', hint = 'PIN_DEBIL';
  end if;

  insert into app.pin_usuario (usuario_id, pin_hash)
  values (v_usuario, extensions.crypt(p_pin, extensions.gen_salt('bf', 10)))
  on conflict (usuario_id) do update
    set pin_hash = excluded.pin_hash, intentos_fallidos = 0, bloqueado_at = null;

  insert into app.evento_cambio_usuario (usuario_id, evento) values (v_usuario, 'PIN_DEFINIDO');
end;
$$;
comment on function public.definir_pin(text) is 'Define o cambia el PIN (4 a 6 dígitos, no obvio) del usuario actual. Solo desde una sesión iniciada con contraseña (42501 REQUIERE_CONTRASENA). Guarda solo el hash bcrypt y desbloquea el PIN.';
revoke execute on function public.definir_pin(text) from public, anon;
grant execute on function public.definir_pin(text) to authenticated;

-- Quita el PIN propio.
create function public.quitar_pin()
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_usuario uuid := auth.uid();
begin
  if app.rol_actual() is null then
    raise exception using errcode = '42501',
      message = 'No tiene permisos para realizar esta operación.', hint = 'PERMISO_DENEGADO';
  end if;
  update app.pin_usuario set pin_hash = null, intentos_fallidos = 0, bloqueado_at = null
  where usuario_id = v_usuario and pin_hash is not null;
  if found then
    insert into app.evento_cambio_usuario (usuario_id, evento) values (v_usuario, 'PIN_QUITADO');
  end if;
end;
$$;
comment on function public.quitar_pin() is 'Quita el PIN del usuario actual: ya no podrá entrar por cambio rápido hasta definir otro.';
revoke execute on function public.quitar_pin() from public, anon;
grant execute on function public.quitar_pin() to authenticated;

-- Estado del PIN propio (para «Mi cuenta»).
create function public.estado_pin()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'pin_definido', coalesce(p.pin_hash is not null, false),
    'bloqueado', coalesce(p.pin_hash is not null and p.bloqueado_at is not null, false),
    'sesion_con_contrasena', coalesce(app.inicio_con_contrasena() > now() - interval '12 hours', false))
  from (select 1) as x
  left join app.pin_usuario p on p.usuario_id = auth.uid()
  where app.rol_actual() is not null
$$;
comment on function public.estado_pin() is '{pin_definido, bloqueado, sesion_con_contrasena} del usuario actual. NULL si no es un usuario activo. sesion_con_contrasena = false indica que para definir el PIN debe volver a iniciar sesión con contraseña.';
revoke execute on function public.estado_pin() from public, anon;
grant execute on function public.estado_pin() to authenticated;

-- Auditoría (solo admin del sistema).
create function public.eventos_cambio_usuario(p_desde timestamptz default null, p_limite int default 200)
returns table (id bigint, fecha timestamptz, usuario_id uuid, usuario text, evento text, dispositivo text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app.es_admin_sistema() then
    raise exception using errcode = '42501',
      message = 'No tiene permisos para realizar esta operación.', hint = 'PERMISO_DENEGADO';
  end if;
  return query
    select e.id, e.fecha, e.usuario_id, p.nombre, e.evento,
           left(encode(e.dispositivo_hash, 'hex'), 8)
    from app.evento_cambio_usuario e
    left join public.perfil_usuario p on p.id = e.usuario_id
    where p_desde is null or e.fecha >= p_desde
    order by e.fecha desc, e.id desc
    limit least(greatest(coalesce(p_limite, 200), 1), 1000);
end;
$$;
comment on function public.eventos_cambio_usuario(timestamptz, int) is 'Solo admin: registro del cambio rápido de usuario (PIN definido/quitado, navegador registrado, cambios por PIN, fallos, bloqueos y desbloqueos). dispositivo = 8 primeros hex del hash del navegador.';
revoke execute on function public.eventos_cambio_usuario(timestamptz, int) from public, anon;
grant execute on function public.eventos_cambio_usuario(timestamptz, int) to authenticated;

-- -----------------------------------------------------------------------------
-- 4. RPC de la Edge Function `cambiar-usuario` (solo service_role)
-- -----------------------------------------------------------------------------

-- Usuarios que pueden entrar con PIN en este navegador ahora mismo.
create function public.usuarios_cambio_rapido(p_dispositivo text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', d.usuario_id, 'nombre', p.nombre, 'rol', p.rol, 'area', p.area,
           'pin_definido', coalesce(pin.pin_hash is not null, false),
           'bloqueado', coalesce(pin.pin_hash is not null and pin.bloqueado_at is not null, false),
           'expira_at', d.expira_at)
         order by p.nombre), '[]'::jsonb)
  from app.dispositivo_usuario d
  join public.perfil_usuario p on p.id = d.usuario_id and p.activo
  left join app.pin_usuario pin on pin.usuario_id = d.usuario_id
  where d.dispositivo_hash = app.hash_dispositivo(p_dispositivo)
    and d.expira_at > now()
$$;
comment on function public.usuarios_cambio_rapido(text) is 'Solo service_role (Edge Function cambiar-usuario): [{id, nombre, rol, area, pin_definido, bloqueado, expira_at}] de los usuarios activos que iniciaron sesión con contraseña en ese navegador en las últimas 12 h.';
revoke execute on function public.usuarios_cambio_rapido(text) from public, anon, authenticated;
grant execute on function public.usuarios_cambio_rapido(text) to service_role;

-- Verifica el PIN. Nunca lanza por un PIN incorrecto: el contador debe quedar
-- guardado (una excepción lo revertiría).
create function public.verificar_pin_cambio(p_usuario_id uuid, p_dispositivo text, p_pin text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_hash   bytea := app.hash_dispositivo(p_dispositivo);
  v_pin    app.pin_usuario;
  v_correo text;
  v_fallos integer;
begin
  -- Usuario activo, con sesión por contraseña vigente en este navegador.
  select u.email into v_correo
  from auth.users u
  join public.perfil_usuario p on p.id = u.id and p.activo
  join app.dispositivo_usuario d on d.usuario_id = u.id
   and d.dispositivo_hash = v_hash and d.expira_at > now()
  where u.id = p_usuario_id;
  if v_correo is null then
    return jsonb_build_object('estado', 'NO_DISPONIBLE');
  end if;

  select * into v_pin from app.pin_usuario where usuario_id = p_usuario_id for update;
  if not found or v_pin.pin_hash is null then
    return jsonb_build_object('estado', 'SIN_PIN');
  end if;
  if v_pin.bloqueado_at is not null then
    return jsonb_build_object('estado', 'BLOQUEADO');
  end if;

  if p_pin is not null and p_pin ~ '^[0-9]{4,6}$'
     and extensions.crypt(p_pin, v_pin.pin_hash) = v_pin.pin_hash then
    update app.pin_usuario set intentos_fallidos = 0 where usuario_id = p_usuario_id and intentos_fallidos <> 0;
    insert into app.evento_cambio_usuario (usuario_id, evento, dispositivo_hash)
    values (p_usuario_id, 'CAMBIO_PIN', v_hash);
    return jsonb_build_object('estado', 'OK', 'correo', v_correo);
  end if;

  v_fallos := v_pin.intentos_fallidos + 1;
  insert into app.evento_cambio_usuario (usuario_id, evento, dispositivo_hash)
  values (p_usuario_id, 'PIN_INCORRECTO', v_hash);
  if v_fallos >= 5 then
    update app.pin_usuario set intentos_fallidos = 5, bloqueado_at = now() where usuario_id = p_usuario_id;
    insert into app.evento_cambio_usuario (usuario_id, evento, dispositivo_hash)
    values (p_usuario_id, 'PIN_BLOQUEADO', v_hash);
    return jsonb_build_object('estado', 'BLOQUEADO');
  end if;
  update app.pin_usuario set intentos_fallidos = v_fallos where usuario_id = p_usuario_id;
  return jsonb_build_object('estado', 'PIN_INCORRECTO', 'intentos_restantes', 5 - v_fallos);
end;
$$;
comment on function public.verificar_pin_cambio(uuid, text, text) is 'Solo service_role (Edge Function cambiar-usuario). {estado: OK (+correo) | PIN_INCORRECTO (+intentos_restantes) | BLOQUEADO | SIN_PIN | NO_DISPONIBLE}. NO_DISPONIBLE (usuario inactivo o sin inicio con contraseña en ese navegador en 12 h) no mira el PIN ni gasta intentos. 5 fallos seguidos bloquean el PIN hasta iniciar sesión con contraseña.';
revoke execute on function public.verificar_pin_cambio(uuid, text, text) from public, anon, authenticated;
grant execute on function public.verificar_pin_cambio(uuid, text, text) to service_role;

-- Al cerrar sesión del todo, el usuario deja de aparecer en la pantalla de
-- bloqueo de ese navegador.
create function public.olvidar_dispositivo(p_dispositivo text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if app.rol_actual() is null then
    raise exception using errcode = '42501',
      message = 'No tiene permisos para realizar esta operación.', hint = 'PERMISO_DENEGADO';
  end if;
  update app.dispositivo_usuario set expira_at = now()
  where usuario_id = auth.uid() and dispositivo_hash = app.hash_dispositivo(p_dispositivo)
    and expira_at > now();
end;
$$;
comment on function public.olvidar_dispositivo(text) is 'Llamarla al «Cerrar sesión» (no al bloquear): el usuario actual deja de poder entrar con PIN en ese navegador hasta volver a iniciar sesión con contraseña.';
revoke execute on function public.olvidar_dispositivo(text) from public, anon;
grant execute on function public.olvidar_dispositivo(text) to authenticated;
