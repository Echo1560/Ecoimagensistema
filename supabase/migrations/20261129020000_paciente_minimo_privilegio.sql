-- =============================================================================
-- TITA-191 — Seguimiento de la revisión del PR #20 (M1-01).
--   1. servicio usa el trigger genérico app.tg_exigir_rol('admin'); se elimina
--      el duplicado app.tg_exigir_admin().
--   2. app.tg_paciente_validar() deja de ser SECURITY DEFINER: solo escriben
--      admin y recepción, que ya ven todas las filas, así que la comprobación
--      de duplicados funciona con los permisos del usuario. Para fijar
--      created_by, authenticated y service_role pueden ejecutar
--      app.actor_actual() (con un JWT de usuario solo devuelve su auth.uid()).
--   3. Mínimo privilegio para técnicos: la tabla paciente solo la leen admin y
--      recepción. Los técnicos (y cualquier usuario activo) leen la vista
--      public.paciente_basico: identificación, nombres, apellidos, sexo, fecha
--      de nacimiento y edad. Sin teléfono, correo, dirección ni representante.
-- Ver docs/convenciones-bd.md §10 y docs/contratos.md §6.
-- Reversión: supabase/rollbacks/20261129020000_paciente_minimo_privilegio.down.sql
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Un solo trigger de rol.
-- -----------------------------------------------------------------------------
drop trigger servicio_solo_admin on public.servicio;
create trigger servicio_solo_admin
  before insert or update on public.servicio
  for each statement execute function app.tg_exigir_rol('admin');
drop function app.tg_exigir_admin();

-- -----------------------------------------------------------------------------
-- 2. tg_paciente_validar con los permisos del usuario.
--    Lo que llama: app.cedula_valida y app.hoy (ya concedidas), una lectura de
--    public.paciente (RLS: admin y recepción ven todo) y app.actor_actual().
-- -----------------------------------------------------------------------------
alter function app.tg_paciente_validar() security invoker;
grant execute on function app.actor_actual() to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 3. Lectura de pacientes: tabla completa solo para admin y recepción.
--    Los roles de aplicación comparten el rol de PostgreSQL authenticated, así
--    que los permisos por columna no distinguen técnico de recepción: se usa
--    una vista con las columnas permitidas.
-- -----------------------------------------------------------------------------
drop policy paciente_select on public.paciente;
create policy paciente_select_admin_recepcion on public.paciente
  for select to authenticated
  using ((select app.tiene_rol('admin', 'recepcion')));

-- Vista con los permisos de su dueño (no security_invoker): lee la tabla sin
-- su RLS y filtra ella misma a los usuarios activos. security_barrier impide
-- que un filtro del usuario se evalúe antes que el de la vista.
-- PostgREST la puede embeber desde las tablas con FK a paciente (orden, M1-03).
create view public.paciente_basico
with (security_barrier = true)
as
select
  p.id,
  p.tipo_identificacion,
  p.identificacion,
  p.nombres,
  p.apellidos,
  p.sexo,
  p.fecha_nacimiento,
  public.edad(p) as edad
from public.paciente p
where (select app.rol_actual()) is not null;
comment on view public.paciente_basico is 'Datos para identificar al paciente y hacer el estudio (sin contacto ni dirección). La leen todos los usuarios activos; los técnicos solo tienen esta vía. Sin escritura. Vista con permisos del dueño (lint 0010_security_definer_view) intencional: filtra por usuario activo; no cambiar a security_invoker, ver docs/convenciones-bd.md §10.';
comment on column public.paciente_basico.edad is 'Edad en texto ("35 años 2 meses"), calculada con public.edad(paciente).';

revoke all on public.paciente_basico from public, anon, authenticated;
grant select on public.paciente_basico to authenticated;
