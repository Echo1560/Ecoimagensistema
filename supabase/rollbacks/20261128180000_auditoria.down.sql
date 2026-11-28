-- Reversión manual de 20261128180000_auditoria.sql.
-- Uso (solo desarrollo): psql "$DB_URL" -f supabase/rollbacks/20261128180000_auditoria.down.sql
-- y luego borrar la fila de supabase_migrations.schema_migrations con version = '20261128180000'.
-- Ojo: se pierde el historial de auditoría y de accesos.
begin;

drop trigger if exists area_auditar on public.area;
drop trigger if exists area_sin_delete on public.area;
drop trigger if exists area_sin_truncate on public.area;
drop trigger if exists perfil_usuario_auditar on public.perfil_usuario;
drop trigger if exists perfil_usuario_sin_delete on public.perfil_usuario;
drop trigger if exists perfil_usuario_sin_truncate on public.perfil_usuario;

drop table if exists public.acceso_expediente;
drop table if exists public.audit_log;

drop function if exists app.registrar_acceso(bigint, text);
drop function if exists app.habilitar_auditoria(regclass, text);
drop function if exists app.bloquear_borrado(regclass);
drop function if exists app.tg_bloquear_modificacion();
drop function if exists app.tg_bloquear_borrado();
drop function if exists app.tg_auditar();
drop function if exists app.actor_actual();

commit;
