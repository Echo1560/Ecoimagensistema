-- Reversión manual de 20261129030000_ordenes_turnos.sql.
-- Uso (solo desarrollo): psql "$DB_URL" -f supabase/rollbacks/20261129030000_ordenes_turnos.down.sql
-- y luego borrar la fila de supabase_migrations.schema_migrations con version = '20261129030000'.
-- Los triggers *_sin_delete / *_sin_truncate impiden borrar filas, pero no
-- impiden DROP TABLE (el trigger se va con la tabla).
begin;

drop function if exists public.crear_orden(bigint, bigint[], text, text, text);
drop policy if exists orden_select on public.orden;
drop table if exists public.turno;
drop table if exists public.estudio;
drop table if exists public.orden;
drop function if exists app.con_ceros(bigint, int);
drop function if exists app.siguiente_contador(text);
drop table if exists app.contador;

update public.area set prefijo_turno = v.prefijo
from (values ('LAB', 'L'), ('ECO', 'E'), ('RX', 'R'), ('DEN', 'D')) as v (codigo, prefijo)
where area.codigo = v.codigo;
comment on column public.area.prefijo_turno is 'Letra que antecede al número de turno del área (p. ej. L-001).';

commit;
