-- Reversión de supabase/migrations/20261220040000_panel_negocio.sql (TITA-235).
-- Solo funciones de lectura: no hay datos que conservar.
drop function if exists public.panel_negocio(date, date);
drop function if exists app.panel_movimientos(date, date);
drop function if exists app.panel_variacion(numeric, numeric);
drop function if exists app.panel_cifras(date, date);
drop function if exists app.periodo_anterior(date, date);
