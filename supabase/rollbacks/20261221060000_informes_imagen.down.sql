-- Reversión manual de 20261221060000_informes_imagen.sql.
-- Uso (solo desarrollo): psql "$DB_URL" -f supabase/rollbacks/20261221060000_informes_imagen.down.sql
-- y luego borrar la fila de supabase_migrations.schema_migrations con version = '20261221060000'.
-- Las tablas tienen bloqueo de DELETE/TRUNCATE, por eso se eliminan con DROP TABLE.
-- cambiar_estado, validar_estudio y app.informe_lab_vigente vuelven a su definición
-- anterior (20261212230000, 20261207040000 y 20261214070000): reaplique esas funciones.
begin;

drop function if exists public.informe_imagen_estudio(bigint, int);
drop function if exists public.descartar_correccion_informe(bigint);
drop function if exists public.firmar_correccion_informe(bigint);
drop function if exists public.iniciar_correccion_informe(bigint, text);
drop function if exists public.guardar_informe_imagen(bigint, bigint, text, jsonb, text);
drop table if exists public.informe_imagen;
drop table if exists public.plantilla_informe;
drop function if exists app.exigir_informe_editable(public.estudio);
drop function if exists app.informe_imagen_json(public.informe_imagen);
drop function if exists app.tg_informe_imagen_validar();
drop function if exists app.tg_plantilla_informe_validar();
drop function if exists app.secciones_validas(jsonb);
commit;
