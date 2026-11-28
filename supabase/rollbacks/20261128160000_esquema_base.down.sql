-- Reversión manual de 20261128160000_esquema_base.sql.
-- Uso (solo desarrollo): psql "$DB_URL" -f supabase/rollbacks/20261128160000_esquema_base.down.sql
-- y luego borrar la fila de supabase_migrations.schema_migrations con version = '20261128160000'.
begin;

drop table if exists public.perfil_usuario;
drop table if exists public.area;

drop function if exists app.exigir_rol(text[]);
drop function if exists app.tiene_rol(text[]);
drop function if exists app.area_actual();
drop function if exists app.es_admin();
drop function if exists app.rol_actual();
drop function if exists app.tg_perfil_usuario_proteger();
drop function if exists app.tg_set_updated_at();
drop function if exists app.hoy(timestamptz);
drop function if exists app.ahora_local(timestamptz);
drop function if exists app.zona_horaria();

drop schema if exists app;

commit;
