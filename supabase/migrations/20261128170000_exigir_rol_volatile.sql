-- TITA-183: app.exigir_rol pasa a VOLATILE.
-- Con STABLE el planificador puede omitir o reordenar la llamada cuando aparece
-- dentro de un WHERE o un CASE (no se espera que tenga efectos), y la
-- validación de rol no llegaría a ejecutarse. Una función que puede lanzar
-- una excepción como efecto deseado debe ser VOLATILE.
alter function app.exigir_rol(text[]) volatile;
