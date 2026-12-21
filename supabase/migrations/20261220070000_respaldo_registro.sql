-- =============================================================================
-- TITA-251 — Aviso visible si falla o falta el respaldo nocturno.
--   * public.respaldo_ejecucion: una fila por corrida de los scripts de
--     respaldo de deploy/local (inicio, fin, resultado, tamaño, tipo).
--   * Rol `respaldo_registro` (NOLOGIN): permiso mínimo para los scripts; solo
--     INSERT y UPDATE de resultado/fin/tamaño/detalle en esa tabla. Los
--     scripts se conectan como supabase_admin y hacen `set role` a él.
--   * app.instalacion_respaldo: marca que esta base es una instalación LOCAL
--     (la escribe `migrar`). En la demo en la nube no hay fila: no aplica.
--   * public.estado_respaldo(): SECURITY DEFINER, app.exigir_rol('admin','dueno').
--     FALLO si la última corrida terminada de un tipo falló; ATRASADO si no hay
--     una corrida OK en 26 h (diario) o 8 días (semanal); si no, OK.
-- Reversión: supabase/rollbacks/20261220070000_respaldo_registro.down.sql
-- =============================================================================

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'respaldo_registro') then
    create role respaldo_registro nologin;
  end if;
end $$;

create table public.respaldo_ejecucion (
  id            bigint generated always as identity primary key,
  tipo          text not null,
  inicio        timestamptz not null default now(),
  fin           timestamptz,
  resultado     text not null default 'EN_CURSO',
  tamano_bytes  bigint,
  detalle       text,
  constraint respaldo_ejecucion_tipo_valido check (tipo in ('diario', 'semanal')),
  constraint respaldo_ejecucion_resultado_valido check (resultado in ('EN_CURSO', 'OK', 'FALLO')),
  constraint respaldo_ejecucion_tamano_valido check (tamano_bytes is null or tamano_bytes >= 0),
  constraint respaldo_ejecucion_fin_coherente check (
    (resultado = 'EN_CURSO' and fin is null) or (resultado <> 'EN_CURSO' and fin is not null))
);
create index respaldo_ejecucion_tipo_inicio_idx on public.respaldo_ejecucion (tipo, inicio desc);

-- Auditoría y bloqueo de borrado, como el resto de las tablas de public.
select app.habilitar_auditoria('public.respaldo_ejecucion');

alter table public.respaldo_ejecucion enable row level security;
revoke all on public.respaldo_ejecucion from public, anon, authenticated;
revoke all on sequence public.respaldo_ejecucion_id_seq from public, anon, authenticated;

-- Permiso mínimo del script. Sin DELETE ni lectura de otras tablas.
revoke all on public.respaldo_ejecucion from respaldo_registro;
grant usage on schema public to respaldo_registro;
grant insert (tipo) on public.respaldo_ejecucion to respaldo_registro;
grant select (id, resultado) on public.respaldo_ejecucion to respaldo_registro;
grant update (fin, resultado, tamano_bytes, detalle) on public.respaldo_ejecucion to respaldo_registro;
-- Quien migra (postgres) puede asumir el rol: lo usan las pruebas pgTAP. Los scripts
-- de deploy/local entran como supabase_admin (superusuario) y no lo necesitan.
grant respaldo_registro to postgres;
create policy respaldo_ejecucion_script on public.respaldo_ejecucion
  for all to respaldo_registro using (true) with check (true);

-- Marca de instalación local (una sola fila).
create table app.instalacion_respaldo (
  id     boolean primary key default true,
  local  boolean not null default true,
  constraint instalacion_respaldo_unica check (id)
);
alter table app.instalacion_respaldo enable row level security;
revoke all on app.instalacion_respaldo from public, anon, authenticated;

create function public.estado_respaldo()
returns jsonb
language plpgsql
volatile -- valida y lanza (convenciones §5); no escribe
security definer
set search_path = ''
as $$
declare
  v_local   boolean;
  v_tipos   jsonb := '{}'::jsonb;
  v_tipo    text;
  v_ventana interval;
  v_ult     record;
  v_ok      timestamptz;
  v_estado  text;
  v_global  text := 'OK';
begin
  perform app.exigir_rol('admin', 'dueno');
  select i.local into v_local from app.instalacion_respaldo i;
  if not coalesce(v_local, false) then
    return jsonb_build_object('aplica', false, 'estado', 'NO_APLICA');
  end if;

  foreach v_tipo in array array['diario', 'semanal'] loop
    v_ventana := case v_tipo when 'diario' then interval '26 hours' else interval '8 days' end;
    select r.resultado, r.fin, r.detalle into v_ult from public.respaldo_ejecucion r
     where r.tipo = v_tipo and r.resultado <> 'EN_CURSO'
     order by r.inicio desc, r.id desc limit 1;
    select max(r.fin) into v_ok from public.respaldo_ejecucion r
     where r.tipo = v_tipo and r.resultado = 'OK';
    v_estado := case
      when v_ult.resultado = 'FALLO' then 'FALLO'
      when v_ok is null or v_ok < now() - v_ventana then 'ATRASADO'
      else 'OK' end;
    v_global := case
      when v_estado = 'FALLO' or v_global = 'FALLO' then 'FALLO'
      when v_estado = 'ATRASADO' then 'ATRASADO'
      else v_global end;
    v_tipos := v_tipos || jsonb_build_object(v_tipo, jsonb_build_object(
      'estado', v_estado,
      'ultimo_ok', v_ok,
      'ultima_corrida', v_ult.fin,
      'ultimo_resultado', v_ult.resultado,
      'tamano_bytes', (select r.tamano_bytes from public.respaldo_ejecucion r
                        where r.tipo = v_tipo and r.resultado = 'OK' order by r.fin desc limit 1),
      'detalle', v_ult.detalle));
    v_ult := null;
  end loop;
  return jsonb_build_object('aplica', true, 'estado', v_global) || v_tipos;
end;
$$;
revoke all on function public.estado_respaldo() from public, anon;
grant execute on function public.estado_respaldo() to authenticated;
