-- Reversión manual de 20261128200000_paciente.sql.
-- Uso (solo desarrollo): psql "$DB_URL" -f supabase/rollbacks/20261128200000_paciente.down.sql
-- y luego borrar la fila de supabase_migrations.schema_migrations con version = '20261128200000'.
-- Ojo: se pierden los pacientes (su historial en audit_log se conserva) y
-- falla si otras tablas (orden, M1-03) ya referencian a paciente.
begin;

alter table public.acceso_expediente drop constraint if exists acceso_expediente_paciente_id_fkey;

drop function if exists public.buscar_pacientes(text, int);
drop function if exists public.edad(public.paciente);
drop table if exists public.paciente;

drop function if exists app.tg_exigir_rol();
drop function if exists app.tg_paciente_validar();
drop function if exists app.edad(date, date);
drop function if exists app.normalizar_busqueda(text);
drop function if exists app.cedula_valida(text);

-- pg_trgm se deja instalada: es inofensiva y otras migraciones podrían usarla.

commit;
