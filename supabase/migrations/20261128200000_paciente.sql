-- =============================================================================
-- M1-01 — Pacientes (RF-01, RF-02, RF-03, RF-04, RNF-02).
--   * public.paciente: identificación (CEDULA | PASAPORTE | OTRO) única por
--     tipo, nombres, apellidos, sexo, fecha de nacimiento, TELÉFONO OBLIGATORIO
--     (celular, para WhatsApp), correo opcional, dirección y representante.
--   * app.cedula_valida(text): cédula ecuatoriana (10 dígitos, provincia 01–24
--     o 30, tercer dígito 0–5, dígito verificador módulo 10). Se usa en un
--     CHECK; antes, un trigger da el error en español con su código.
--   * app.edad(fecha_nacimiento[, al]) → años y meses. No hay columna edad.
--     public.edad(paciente) la expone a PostgREST como campo calculado.
--   * Búsqueda rápida en ventanilla: por identificación (exacta o prefijo) y
--     por apellidos/nombres sin tildes (trigramas). RPC public.buscar_pacientes.
--   * RLS: leen todos los usuarios activos; crean y editan admin y recepción.
--     Auditoría y sin DELETE.
--   * FK pendiente de M0-05: acceso_expediente.paciente_id → paciente.id.
-- Ver docs/convenciones-bd.md §8 y docs/contratos.md §6.
-- Reversión: supabase/rollbacks/20261128200000_paciente.down.sql
-- =============================================================================

create extension if not exists pg_trgm with schema extensions;

-- -----------------------------------------------------------------------------
-- Funciones puras (IMMUTABLE: se usan en CHECK, columnas generadas e índices).
-- -----------------------------------------------------------------------------

-- Cédula de identidad ecuatoriana de persona natural.
create function app.cedula_valida(p_cedula text)
returns boolean
language plpgsql
immutable
parallel safe
set search_path = ''
as $$
declare
  v_provincia int;
  v_suma      int := 0;
  v_digito    int;
  i           int;
begin
  if p_cedula is null or p_cedula !~ '^[0-9]{10}$' then
    return false;
  end if;

  v_provincia := substr(p_cedula, 1, 2)::int;
  if not (v_provincia between 1 and 24 or v_provincia = 30) then
    return false;
  end if;

  -- Tercer dígito 0–5: persona natural (6 y 9 son RUC de entidades).
  if substr(p_cedula, 3, 1)::int > 5 then
    return false;
  end if;

  -- Módulo 10: coeficientes 2,1,2,1,... sobre los 9 primeros dígitos;
  -- un producto mayor que 9 se reduce restándole 9.
  for i in 1..9 loop
    v_digito := substr(p_cedula, i, 1)::int * (case when i % 2 = 1 then 2 else 1 end);
    if v_digito > 9 then
      v_digito := v_digito - 9;
    end if;
    v_suma := v_suma + v_digito;
  end loop;

  return (10 - v_suma % 10) % 10 = substr(p_cedula, 10, 1)::int;
end;
$$;
comment on function app.cedula_valida(text) is 'true si el texto es una cédula ecuatoriana válida: 10 dígitos, provincia 01–24 o 30, tercer dígito 0–5 y dígito verificador módulo 10.';

-- Texto para buscar: minúsculas, sin tildes ni diéresis, ñ → n, espacios simples.
create function app.normalizar_busqueda(p_texto text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select btrim(regexp_replace(
    translate(lower(p_texto),
              'ÁÀÄÂÉÈËÊÍÌÏÎÓÒÖÔÚÙÜÛÑÇáàäâéèëêíìïîóòöôúùüûñç',
              'aaaaeeeeiiiioooouuuuncaaaaeeeeiiiioooouuuunc'),
    '\s+', ' ', 'g'))
$$;
comment on function app.normalizar_busqueda(text) is 'Normaliza un texto para búsqueda: minúsculas, sin tildes, ñ→n, espacios simples. El frontend puede enviar el texto tal cual a public.buscar_pacientes.';

-- Edad en años y meses cumplidos a una fecha (por defecto, hoy en Ecuador).
create function app.edad(p_fecha_nacimiento date, p_al date default null, out anios int, out meses int)
language sql
stable
parallel safe
set search_path = ''
as $$
  select extract(year from a)::int, extract(month from a)::int
  from (select age(coalesce(p_al, app.hoy()), p_fecha_nacimiento) as a) x
$$;
comment on function app.edad(date, date) is 'Edad (años y meses cumplidos) a la fecha p_al; por defecto app.hoy() (jornada en Ecuador). No existe columna edad: siempre se calcula.';

-- -----------------------------------------------------------------------------
-- Tabla
-- -----------------------------------------------------------------------------
create table public.paciente (
  id                  bigint generated always as identity primary key,
  tipo_identificacion text not null
                      constraint paciente_tipo_identificacion_valido
                      check (tipo_identificacion in ('CEDULA', 'PASAPORTE', 'OTRO')),
  identificacion      text not null,
  nombres             text not null
                      constraint paciente_nombres_validos check (btrim(nombres) <> '' and length(nombres) <= 100),
  apellidos           text not null
                      constraint paciente_apellidos_validos check (btrim(apellidos) <> '' and length(apellidos) <= 100),
  sexo                text not null
                      constraint paciente_sexo_valido check (sexo in ('F', 'M')),
  fecha_nacimiento    date not null
                      constraint paciente_fecha_nacimiento_rango check (fecha_nacimiento >= date '1900-01-01'),
  telefono            text not null
                      constraint paciente_telefono_valido check (telefono ~ '^(09[0-9]{8}|\+[1-9][0-9]{7,14})$'),
  correo              text
                      constraint paciente_correo_valido
                      check (correo ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(correo) <= 120),
  direccion           text
                      constraint paciente_direccion_valida check (btrim(direccion) <> '' and length(direccion) <= 200),
  representante       text
                      constraint paciente_representante_valido check (btrim(representante) <> '' and length(representante) <= 150),
  busqueda            text generated always as (app.normalizar_busqueda(apellidos || ' ' || nombres)) stored,
  created_at          timestamptz not null default now(),
  created_by          uuid references auth.users (id) on delete restrict,
  updated_at          timestamptz not null default now(),
  constraint paciente_identificacion_unica unique (tipo_identificacion, identificacion),
  constraint paciente_identificacion_valida check (
    case tipo_identificacion
      when 'CEDULA'    then app.cedula_valida(identificacion)
      when 'PASAPORTE' then identificacion ~ '^[A-Z0-9]{5,20}$'
      else                  identificacion ~ '^[A-Z0-9]+(-[A-Z0-9]+)*$' and length(identificacion) <= 30
    end
  )
);
comment on table public.paciente is 'Pacientes del centro. No se borran. La edad no se guarda: public.edad(paciente) / app.edad(fecha_nacimiento).';
comment on column public.paciente.tipo_identificacion is 'CEDULA (validada con módulo 10) | PASAPORTE (alfanumérico) | OTRO (p. ej. menor sin cédula: identificación del representante + sufijo -1, -2).';
comment on column public.paciente.identificacion is 'Sin espacios, en MAYÚSCULAS. Única por tipo de identificación.';
comment on column public.paciente.telefono is 'Obligatorio (celular, para WhatsApp): 09XXXXXXXX o internacional +<código><número>. Se guarda sin espacios ni guiones.';
comment on column public.paciente.representante is 'Nombre (y parentesco) del representante, para menores o pacientes que no se representan solos.';
comment on column public.paciente.busqueda is 'Columna generada: apellidos + nombres normalizados (app.normalizar_busqueda). Solo para el índice de búsqueda.';
comment on column public.paciente.created_by is 'Usuario que registró al paciente (app.actor_actual()); NULL si lo hizo el sistema (seed, migración).';

-- Búsqueda por identificación sin tipo (la unique empieza por tipo) y por prefijo.
create index paciente_identificacion_idx on public.paciente (identificacion text_pattern_ops);
-- Búsqueda por apellidos/nombres: prefijo (btree) y contiene (trigramas).
create index paciente_busqueda_idx on public.paciente (busqueda text_pattern_ops);
create index paciente_busqueda_trgm_idx on public.paciente using gin (busqueda extensions.gin_trgm_ops);
create index paciente_created_by_idx on public.paciente (created_by) where created_by is not null;

-- -----------------------------------------------------------------------------
-- Normalización y validación con mensajes en español. Va ANTES de los CHECK
-- (que quedan como red de seguridad): así el usuario recibe un texto claro y
-- un código en lugar del genérico de 23514/23502.
-- -----------------------------------------------------------------------------
create function app.tg_paciente_validar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Normalización
  new.tipo_identificacion := upper(btrim(new.tipo_identificacion));
  new.identificacion      := upper(regexp_replace(new.identificacion, '\s', '', 'g'));
  new.nombres             := btrim(regexp_replace(new.nombres, '\s+', ' ', 'g'));
  new.apellidos           := btrim(regexp_replace(new.apellidos, '\s+', ' ', 'g'));
  new.sexo                := upper(btrim(new.sexo));
  new.telefono            := regexp_replace(new.telefono, '[\s().-]', '', 'g');
  new.correo              := nullif(lower(btrim(new.correo)), '');
  new.direccion           := nullif(btrim(regexp_replace(new.direccion, '\s+', ' ', 'g')), '');
  new.representante       := nullif(btrim(regexp_replace(new.representante, '\s+', ' ', 'g')), '');

  -- Identificación
  if new.identificacion is null or new.identificacion = '' then
    raise exception using errcode = '22023', hint = 'IDENTIFICACION_INVALIDA',
      message = 'Ingrese la identificación del paciente.';
  end if;
  if new.tipo_identificacion is null or new.tipo_identificacion not in ('CEDULA', 'PASAPORTE', 'OTRO') then
    raise exception using errcode = '22023', hint = 'IDENTIFICACION_INVALIDA',
      message = 'El tipo de identificación debe ser cédula, pasaporte u otro.';
  elsif new.tipo_identificacion = 'CEDULA' and not app.cedula_valida(new.identificacion) then
    raise exception using errcode = '22023', hint = 'CEDULA_INVALIDA',
      message = 'La cédula no es válida. Revise que tenga 10 dígitos y que el último (verificador) sea correcto.';
  elsif new.tipo_identificacion = 'PASAPORTE' and new.identificacion !~ '^[A-Z0-9]{5,20}$' then
    raise exception using errcode = '22023', hint = 'IDENTIFICACION_INVALIDA',
      message = 'El pasaporte debe tener entre 5 y 20 letras o números, sin símbolos.';
  elsif new.tipo_identificacion = 'OTRO'
        and (new.identificacion !~ '^[A-Z0-9]+(-[A-Z0-9]+)*$' or length(new.identificacion) > 30) then
    raise exception using errcode = '22023', hint = 'IDENTIFICACION_INVALIDA',
      message = 'La identificación solo puede tener letras, números y guiones (p. ej. 1710034065-1), hasta 30 caracteres.';
  end if;

  -- Teléfono (obligatorio)
  if new.telefono is null or new.telefono = '' then
    raise exception using errcode = '22023', hint = 'TELEFONO_INVALIDO',
      message = 'El teléfono del paciente es obligatorio.';
  end if;
  if new.telefono !~ '^(09[0-9]{8}|\+[1-9][0-9]{7,14})$' then
    raise exception using errcode = '22023', hint = 'TELEFONO_INVALIDO',
      message = 'El teléfono debe ser un celular de 10 dígitos que empiece con 09, o un número internacional que empiece con +.';
  end if;

  -- Otros datos
  if new.nombres is null or new.nombres = '' or new.apellidos is null or new.apellidos = '' then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Ingrese los nombres y los apellidos del paciente.';
  end if;
  if new.sexo is null or new.sexo not in ('F', 'M') then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Indique el sexo del paciente (F o M).';
  end if;
  if new.fecha_nacimiento is null
     or new.fecha_nacimiento > app.hoy()
     or new.fecha_nacimiento < date '1900-01-01' then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'La fecha de nacimiento no es válida.';
  end if;
  if new.correo is not null and new.correo !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El correo electrónico no es válido.';
  end if;

  -- Duplicado (la unique es la garantía; esto solo da un mensaje claro y
  -- no revela de quién es la identificación).
  if exists (
    select 1 from public.paciente p
    where p.tipo_identificacion = new.tipo_identificacion
      and p.identificacion = new.identificacion
      and (tg_op = 'INSERT' or p.id <> new.id)
  ) then
    raise exception using errcode = 'P0001', hint = 'PACIENTE_DUPLICADO',
      message = 'Ya existe un paciente registrado con esa identificación.';
  end if;

  -- Quién y cuándo lo registró: no se pueden falsear ni cambiar.
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.created_by := app.actor_actual();
  else
    new.created_at := old.created_at;
    new.created_by := old.created_by;
  end if;

  return new;
end;
$$;
comment on function app.tg_paciente_validar() is 'Trigger BEFORE INSERT/UPDATE de paciente: normaliza, valida con mensajes en español (CEDULA_INVALIDA, IDENTIFICACION_INVALIDA, TELEFONO_INVALIDO, PACIENTE_DUPLICADO, DATO_INVALIDO) y fija created_at/created_by.';

create trigger paciente_validar
  before insert or update on public.paciente
  for each row execute function app.tg_paciente_validar();

create trigger paciente_set_updated_at
  before update on public.paciente
  for each row execute function app.tg_set_updated_at();

-- -----------------------------------------------------------------------------
-- Solo admin y recepción escriben. Trigger por SENTENCIA con los roles como
-- argumentos: rechaza con 42501 / PERMISO_DENEGADO aunque la RLS filtre todas
-- las filas (sin él, un UPDATE de un técnico devolvería "0 filas"). Sin JWT
-- de usuario (migraciones, seeds, psql, service role) no aplica.
-- Reutilizable: ... execute function app.tg_exigir_rol('admin', 'recepcion').
-- -----------------------------------------------------------------------------
create function app.tg_exigir_rol()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and not app.tiene_rol(variadic tg_argv) then
    raise exception using
      errcode = '42501',
      message = 'No tiene permisos para realizar esta operación.',
      hint = 'PERMISO_DENEGADO',
      detail = format('%s en %I.%I', tg_op, tg_table_schema, tg_table_name);
  end if;
  return null;
end;
$$;
comment on function app.tg_exigir_rol() is 'Trigger BEFORE ... FOR EACH STATEMENT: rechaza (42501, PERMISO_DENEGADO) la escritura de un usuario autenticado cuyo rol no está en los argumentos del trigger.';

create trigger paciente_exigir_rol
  before insert or update on public.paciente
  for each statement execute function app.tg_exigir_rol('admin', 'recepcion');

-- -----------------------------------------------------------------------------
-- Campo calculado para PostgREST: select=*,edad  →  "35 años 2 meses".
-- -----------------------------------------------------------------------------
create function public.edad(p public.paciente)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when e.anios = 0 and e.meses = 0 then
      (app.hoy() - p.fecha_nacimiento)::text
        || case when app.hoy() - p.fecha_nacimiento = 1 then ' día' else ' días' end
    when e.anios = 0 then
      e.meses::text || case when e.meses = 1 then ' mes' else ' meses' end
    else
      e.anios::text || case when e.anios = 1 then ' año' else ' años' end
        || case when e.meses = 0 then ''
                when e.meses = 1 then ' 1 mes'
                else ' ' || e.meses::text || ' meses' end
  end
  from app.edad(p.fecha_nacimiento) e
$$;
comment on function public.edad(public.paciente) is 'Edad del paciente en texto ("35 años 2 meses", "8 meses", "12 días"). Campo calculado de PostgREST: select=*,edad.';

-- -----------------------------------------------------------------------------
-- Búsqueda de ventanilla (RF-02, RNF-02). Un solo campo: identificación
-- (exacta o prefijo) o apellidos/nombres (sin tildes, en cualquier orden de
-- palabras). SECURITY INVOKER: respeta la RLS del usuario.
-- -----------------------------------------------------------------------------
create function public.buscar_pacientes(p_texto text, p_limite int default 20)
returns setof public.paciente
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_crudo    text := btrim(coalesce(p_texto, ''));
  v_id       text := upper(v_crudo);
  v_texto    text := app.normalizar_busqueda(v_crudo);
  v_limite   int  := least(greatest(coalesce(p_limite, 20), 1), 100);
  v_patrones text[];
begin
  if length(v_texto) < 2 then
    return;
  end if;

  -- Una sola palabra con algún dígito: parece una identificación.
  -- Exacta primero, luego por prefijo (incluye menores con sufijo -1, -2).
  if v_crudo !~ '\s' and v_crudo ~ '[0-9]' then
    return query
      select p.* from public.paciente p
      where p.identificacion like replace(replace(replace(v_id, '\', '\\'), '%', '\%'), '_', '\_') || '%'
      order by (p.identificacion = v_id) desc, p.identificacion
      limit v_limite;
    if found then
      return;
    end if;
  end if;

  -- Por nombre: todas las palabras deben aparecer en apellidos + nombres.
  select array_agg('%' || replace(replace(replace(w, '\', '\\'), '%', '\%'), '_', '\_') || '%')
    into v_patrones
    from unnest(string_to_array(v_texto, ' ')) w;

  return query
    select p.* from public.paciente p
    -- La primera palabra por separado: GIN (trigramas) no soporta LIKE ALL,
    -- así el planificador puede usar paciente_busqueda_trgm_idx.
    where p.busqueda like v_patrones[1]
      and p.busqueda like all (v_patrones)
    order by (p.busqueda like v_texto || '%') desc, p.busqueda
    limit v_limite;
end;
$$;
comment on function public.buscar_pacientes(text, int) is 'Búsqueda de ventanilla: por identificación (exacta o prefijo, si es una sola palabra con dígitos; si no hay coincidencias, busca por nombre) o por apellidos/nombres sin tildes. Máximo 100 resultados (20 por defecto). Respeta la RLS.';

-- -----------------------------------------------------------------------------
-- Permisos y RLS
-- -----------------------------------------------------------------------------
revoke execute on function
  app.cedula_valida(text),
  app.normalizar_busqueda(text),
  app.edad(date, date),
  app.tg_paciente_validar(),
  app.tg_exigir_rol(),
  public.edad(public.paciente),
  public.buscar_pacientes(text, int)
from public, anon;
-- Las funciones puras las usan las políticas, CHECK y RPC de authenticated.
grant execute on function
  app.cedula_valida(text),
  app.normalizar_busqueda(text),
  app.edad(date, date),
  public.edad(public.paciente),
  public.buscar_pacientes(text, int)
to authenticated;
revoke execute on function app.tg_paciente_validar(), app.tg_exigir_rol() from authenticated;

revoke all on public.paciente from anon, authenticated;
grant select on public.paciente to authenticated;
-- Columnas escribibles: id, busqueda, created_* y updated_at las pone el sistema.
grant insert (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento,
              telefono, correo, direccion, representante)
  on public.paciente to authenticated;
grant update (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento,
              telefono, correo, direccion, representante)
  on public.paciente to authenticated;

alter table public.paciente enable row level security;

-- Todos los usuarios activos (admin, recepción, técnicos) ven a los pacientes:
-- los técnicos necesitan identificar a quién atienden.
create policy paciente_select on public.paciente
  for select to authenticated
  using ((select app.rol_actual()) is not null);

create policy paciente_insert_admin_recepcion on public.paciente
  for insert to authenticated
  with check ((select app.tiene_rol('admin', 'recepcion')));

create policy paciente_update_admin_recepcion on public.paciente
  for update to authenticated
  using ((select app.tiene_rol('admin', 'recepcion')))
  with check ((select app.tiene_rol('admin', 'recepcion')));

select app.habilitar_auditoria('public.paciente');

-- -----------------------------------------------------------------------------
-- FK pendiente desde M0-05.
-- -----------------------------------------------------------------------------
alter table public.acceso_expediente
  add constraint acceso_expediente_paciente_id_fkey
  foreign key (paciente_id) references public.paciente (id) on delete restrict;
