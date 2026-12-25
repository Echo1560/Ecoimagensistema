-- Revierte 20261224040000_usuarios_roles_sesion_contrasena.sql (TITA-289).
drop trigger perfil_usuario_exigir_contrasena on public.perfil_usuario;
drop function app.tg_perfil_usuario_exigir_contrasena();
drop function public.retirar_anuncio_cambio_acceso(uuid);
