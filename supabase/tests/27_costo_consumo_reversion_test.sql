-- pgTAP — TITA-210 (seguimiento de M5-02): en costo_consumo, la REVERSION se
-- valora al costo del CONSUMO que revierte, no al de su propia jornada. Así un
-- consumo revertido neta $0.00 aunque el costo del insumo cambie entre medio.
-- La reversión sale de la anulación real (anular_orden → revertir_consumo_orden).
-- Los movimientos se mueven a abril de 2020 para no mezclarse con el seed.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(9);

-- ---------------------------------------------------------------------------
-- Datos de prueba (ficticios)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-f210-000000000001', 'admin.t210@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area) values
  ('00000000-0000-4000-f210-000000000001', 'Admin T210 Prueba', 'admin', null);
insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono, direccion) values
  ('PASAPORTE', 'T210TEST01', 'Rita', 'Reversión Ficticia', 'F', date '1988-05-06', '0990000210', 'Calle Ficticia 210');
insert into public.servicio (codigo, nombre, area, precio, tiempo_entrega, horas_estimadas) values
  ('TEST-T210-LAB', 'Servicio de prueba reversión T210', 'LAB', 10.00, 'RUTINA', 24);
insert into public.proveedor (nombre, ruc) values ('Proveedor T210 (ficticio)', '1799999999210');

-- REA: costo 0.50 desde el 1, 0.80 desde el 11 (cambia entre consumo y reversión).
-- SIN: sin costo al consumir; costo 0.90 desde el 11 (llega antes de revertir).
-- MAN: reversión manual sin estudio: sigue al costo de su propia jornada.
insert into public.insumo (codigo, nombre, categoria, unidad, area, controla_caducidad) values
  ('TEST-T210-REA', 'Reactivo de prueba T210',        'REACTIVO',     'prueba', 'LAB', false),
  ('TEST-T210-SIN', 'Insumo sin costo previo T210',   'REACTIVO',     'prueba', 'LAB', false),
  ('TEST-T210-MAN', 'Insumo con reversión manual T210', 'ASEO_GENERAL', 'unidad', null,  false);
insert into public.lote (insumo_id, numero_lote, generico, proveedor_id)
select i.id, 'GENERICO', true, (select id from public.proveedor where ruc = '1799999999210')
from public.insumo i where i.codigo like 'TEST-T210-%';
insert into public.movimiento_inventario (lote_id, insumo_id, tipo, cantidad, saldo_lote, proveedor_id, motivo)
select l.id, l.insumo_id, 'ENTRADA', 100, 0, l.proveedor_id, 'Ingreso de prueba'
from public.lote l join public.insumo i on i.id = l.insumo_id where i.codigo like 'TEST-T210-%';

create temp table t_o (r jsonb) on commit drop;
grant select, insert on t_o to authenticated;
create function pg_temp.como(p_uid text) returns void language sql
as $$ select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p_uid), true) $$;
create function pg_temp.linea(p_desde date, p_hasta date, p_codigo text) returns jsonb language sql
as $$ select l from jsonb_array_elements(public.costo_consumo(p_desde, p_hasta) -> 'lineas') l
      where l ->> 'codigo' = p_codigo $$;

set local role authenticated;
select pg_temp.como('00000000-0000-4000-f210-000000000001');
insert into t_o select public.crear_orden(
  (select id from public.paciente where identificacion = 'T210TEST01'),
  array[(select id from public.servicio where codigo = 'TEST-T210-LAB')]);
select public.registrar_costo_insumo((select id from public.insumo where codigo = 'TEST-T210-REA'), 0.50, date '2020-04-01', 'FAC-T210-1');
reset role;

-- El estudio consume el 10: REA 10 en dos movimientos (6 + 4) y SIN 2.
-- Reversión y movimientos manuales de MAN, el 11.
insert into public.movimiento_inventario (lote_id, insumo_id, tipo, cantidad, saldo_lote, estudio_id, motivo)
select l.id, l.insumo_id, 'CONSUMO', v.cantidad, 0,
       (select e.id from public.estudio e where e.orden_id = (select (r ->> 'orden_id')::bigint from t_o)), null
from (values ('TEST-T210-REA', -6.000), ('TEST-T210-REA', -4.000), ('TEST-T210-SIN', -2.000)) v (codigo, cantidad)
join public.insumo i on i.codigo = v.codigo
join public.lote l on l.insumo_id = i.id;
insert into public.movimiento_inventario (lote_id, insumo_id, tipo, cantidad, saldo_lote, motivo)
select l.id, l.insumo_id, v.tipo, v.cantidad, 0, 'T210-MAN'
from (values ('CONSUMO', -3.000), ('REVERSION', 3.000)) v (tipo, cantidad)
join public.insumo i on i.codigo = 'TEST-T210-MAN'
join public.lote l on l.insumo_id = i.id;

-- Kardex solo-agregar: se desactiva el bloqueo de UPDATE solo en esta
-- transacción de prueba para fechar los movimientos (se deshace con el rollback).
alter table public.movimiento_inventario disable trigger movimiento_inventario_sin_update;
update public.movimiento_inventario m set created_at = timestamptz '2020-04-10 10:00:00-05'
 where m.tipo = 'CONSUMO' and m.insumo_id in (select id from public.insumo where codigo in ('TEST-T210-REA', 'TEST-T210-SIN'));
update public.movimiento_inventario m set created_at = timestamptz '2020-04-10 11:00:00-05'
 where m.tipo = 'CONSUMO' and m.insumo_id = (select id from public.insumo where codigo = 'TEST-T210-MAN');
update public.movimiento_inventario m set created_at = timestamptz '2020-04-11 09:00:00-05'
 where m.tipo = 'REVERSION' and m.insumo_id = (select id from public.insumo where codigo = 'TEST-T210-MAN');
alter table public.movimiento_inventario enable trigger movimiento_inventario_sin_update;

-- El costo cambia el 11 y después se anula la orden: todo vuelve al lote.
set local role authenticated;
select pg_temp.como('00000000-0000-4000-f210-000000000001');
select public.registrar_costo_insumo((select id from public.insumo where codigo = 'TEST-T210-REA'), 0.80, date '2020-04-11', 'FAC-T210-2');
select public.registrar_costo_insumo((select id from public.insumo where codigo = 'TEST-T210-SIN'), 0.90, date '2020-04-11', 'FAC-T210-3');
select public.registrar_costo_insumo((select id from public.insumo where codigo = 'TEST-T210-MAN'), 1.00, date '2020-04-01');
select public.registrar_costo_insumo((select id from public.insumo where codigo = 'TEST-T210-MAN'), 2.00, date '2020-04-11');
select public.anular_orden((select (r ->> 'orden_id')::bigint from t_o), 'Orden de prueba anulada (T210)');
reset role;

alter table public.movimiento_inventario disable trigger movimiento_inventario_sin_update;
update public.movimiento_inventario m set created_at = timestamptz '2020-04-11 09:00:00-05'
 where m.tipo = 'REVERSION' and m.estudio_id is not null
   and m.insumo_id in (select id from public.insumo where codigo in ('TEST-T210-REA', 'TEST-T210-SIN'));
alter table public.movimiento_inventario enable trigger movimiento_inventario_sin_update;

select is(
  (select count(*)::int from public.movimiento_inventario m join public.insumo i on i.id = m.insumo_id
   where m.tipo = 'REVERSION' and m.estudio_id is not null and i.codigo in ('TEST-T210-REA', 'TEST-T210-SIN')),
  2, 'la anulación generó una REVERSION por (estudio, insumo, lote)'
);

-- ---------------------------------------------------------------------------
-- Valoración
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.como('00000000-0000-4000-f210-000000000001');

select is(
  pg_temp.linea(date '2020-04-10', date '2020-04-11', 'TEST-T210-REA') ->> 'costo_consumo', '0.00',
  'criterio: consumo a $0.50, cambio de costo a $0.80 y reversión → neto $0.00'
);
select is(
  pg_temp.linea(date '2020-04-10', date '2020-04-11', 'TEST-T210-REA') ->> 'cantidad_consumo', '0.000',
  'y la cantidad neta también es 0'
);
select is(
  pg_temp.linea(date '2020-04-10', date '2020-04-10', 'TEST-T210-REA') ->> 'costo_consumo', '5.00',
  'el día del consumo: 10 × 0.50 = $5.00'
);
select is(
  pg_temp.linea(date '2020-04-11', date '2020-04-11', 'TEST-T210-REA') ->> 'costo_consumo', '-5.00',
  'el día de la reversión: −10 × 0.50 (costo del consumo, no 0.80) = −$5.00'
);
select is(
  pg_temp.linea(date '2020-04-10', date '2020-04-11', 'TEST-T210-SIN') - 'insumo_id' - 'nombre' - 'codigo' - 'unidad' - 'categoria',
  '{"cantidad_consumo": 0.000, "cantidad_merma": 0.000, "cantidad_salida_manual": 0.000,
    "costo_consumo": 0.00, "costo_merma": 0.00, "costo_salida_manual": 0.00, "costo_total": 0.00,
    "sin_costo": true}'::jsonb,
  'consumo sin costo y costo registrado antes de revertir: la reversión hereda el NULL (no −$1.80) y sin_costo'
);
select is(
  pg_temp.linea(date '2020-04-11', date '2020-04-11', 'TEST-T210-MAN') ->> 'costo_consumo', '-6.00',
  'REVERSION sin estudio (sin CONSUMO enlazado): al costo de su propia jornada, −3 × 2.00'
);
select is(
  (public.costo_consumo(date '2020-04-10', date '2020-04-11') ->> 'costo_total')::numeric, -3.00,
  'costo_total del rango: REA 0 + SIN 0 + MAN (3 × 1.00 − 3 × 2.00) = −$3.00'
);
reset role;

select ok(
  obj_description('public.costo_consumo(date, date)'::regprocedure, 'pg_proc') like '%REVERSION, al costo de los CONSUMO que revierte%'
  and obj_description('public.costo_consumo(date, date)'::regprocedure, 'pg_proc') like '%se valora NULL, no suma a los totales (cuenta como 0)%',
  'el comentario de costo_consumo describe la valoración de la REVERSION y el caso sin costo'
);

select * from finish();
rollback;
