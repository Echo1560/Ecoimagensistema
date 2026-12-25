-- Reversión de 20261224020000_usuarios_auditar_acceso.sql. Las filas ya
-- escritas en audit_log se conservan (es inmutable).
drop function public.registrar_cambio_acceso(uuid, boolean, boolean);
