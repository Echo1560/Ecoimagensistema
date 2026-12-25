-- =============================================================================
-- M0-08 — Datos de demostración (SOLO desarrollo local y CI).
--
-- `supabase db reset` carga este archivo después de las migraciones
-- (config.toml → [db.seed]). `supabase db push` NO lo aplica: en la nube no
-- existen estos usuarios.
--
-- TODO es ficticio: nombres inventados, correos @ejemplo.test (dominio
-- reservado, RFC 2606) y cédulas inventadas con dígito verificador válido.
-- La contraseña es pública y solo sirve para la demo local (ver README).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Usuarios demo: uno por rol (y un técnico por área).
-- Contraseña de todos: Demo2026!
-- -----------------------------------------------------------------------------
create temporary table seed_usuario (
  id     uuid primary key,
  email  text not null unique,
  nombre text not null,
  rol    text not null,
  area   text,
  registro_profesional text
);

insert into seed_usuario (id, email, nombre, rol, area, registro_profesional) values
  ('00000000-0000-4000-8000-000000000001', 'admin@ejemplo.test',       'Andrea Demo Administradora', 'admin',     null,  null),
  ('00000000-0000-4000-8000-000000000002', 'recepcion@ejemplo.test',   'Rubén Demo Recepción',       'recepcion', null,  null),
  ('00000000-0000-4000-8000-000000000003', 'laboratorio@ejemplo.test', 'Lucía Demo Laboratorista',   'tecnico',   'LAB', 'DEMO-LAB-0001'),
  ('00000000-0000-4000-8000-000000000004', 'ecografia@ejemplo.test',   'Esteban Demo Ecografista',   'tecnico',   'ECO', 'DEMO-ECO-0001'),
  ('00000000-0000-4000-8000-000000000005', 'rx@ejemplo.test',          'Ramiro Demo Radiólogo',      'tecnico',   'RX',  'DEMO-RX-0001'),
  ('00000000-0000-4000-8000-000000000006', 'dental@ejemplo.test',      'Diana Demo Radiología Dental','tecnico',  'DEN', 'DEMO-DEN-0001'),
  ('00000000-0000-4000-8000-000000000007', 'dueno@ejemplo.test',       'Daniel Demo Dueño',          'dueno',     null,  'DEMO-DUE-0001');

-- Supabase Auth exige las columnas de token como '' (no NULL) para poder
-- iniciar sesión, y una identidad 'email' por usuario.
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change,
  email_change_token_current, phone_change, phone_change_token, reauthentication_token
)
select
  '00000000-0000-0000-0000-000000000000', s.id, 'authenticated', 'authenticated', s.email,
  extensions.crypt('Demo2026!', extensions.gen_salt('bf')), now(),
  '{"provider":"email","providers":["email"]}'::jsonb,
  jsonb_build_object('nombre', s.nombre),
  now(), now(),
  '', '', '', '', '', '', '', ''
from seed_usuario s;

insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
select
  s.id, s.id, s.id::text, 'email',
  jsonb_build_object('sub', s.id::text, 'email', s.email, 'email_verified', true),
  now(), now(), now()
from seed_usuario s;

insert into public.perfil_usuario (id, nombre, rol, area, registro_profesional)
select s.id, s.nombre, s.rol, s.area, s.registro_profesional
from seed_usuario s;

-- -----------------------------------------------------------------------------
-- Pacientes ficticios (10). La tabla `paciente` se crea en M1-01; mientras no
-- exista este bloque no hace nada. Columnas según el ER de docs/PLAN.md §2.
-- Cédulas inventadas con dígito verificador módulo 10 válido.
-- -----------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.paciente') is null then
    raise notice 'seed: public.paciente aún no existe (M1-01); se omiten los pacientes demo.';
    return;
  end if;

  execute $sql$
    insert into public.paciente
      (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono, correo, direccion, representante)
    values
      ('CEDULA', '1331106656', 'María Fernanda', 'Zambrano Ficticio', 'F', date '1988-03-14', '0990000001', 'maria.zambrano@ejemplo.test', 'Calle Pichincha y Sucre, Rocafuerte', null),
      ('CEDULA', '1340351731', 'José Luis',      'Mendoza Inventado', 'M', date '1975-11-02', '0990000002', null,                           'Barrio San Pedro, Rocafuerte',         null),
      ('CEDULA', '1334590815', 'Carmen Rosa',    'Vera Demo',         'F', date '1960-07-21', '0990000003', 'carmen.vera@ejemplo.test',     'Av. Eloy Alfaro, Rocafuerte',          null),
      ('CEDULA', '1316669520', 'Luis Alberto',   'Cedeño Prueba',     'M', date '1992-01-30', '0990000004', null,                           'Sitio Resbalón, Rocafuerte',           null),
      ('CEDULA', '1305933606', 'Ana Gabriela',   'Loor Ficticia',     'F', date '2001-09-09', '0990000005', 'ana.loor@ejemplo.test',        'Calle Bolívar, Rocafuerte',            null),
      ('CEDULA', '1312664434', 'Mateo',          'Intriago Demo',     'M', date '2018-05-17', '0990000006', null,                           'Calle Olmedo, Rocafuerte',             'Patricia Intriago Demo (madre)'),
      ('CEDULA', '0953884756', 'Pedro Antonio',  'Alcívar Inventado', 'M', date '1983-12-05', '0990000007', null,                           'Portoviejo',                           null),
      ('CEDULA', '1710331115', 'Sofía',          'Moreira Prueba',    'F', date '1995-04-25', '0990000008', 'sofia.moreira@ejemplo.test',   'Charapotó',                            null),
      ('CEDULA', '1309510608', 'Rosa Elena',     'Pico Ficticia',     'F', date '1949-08-12', '0990000009', null,                           'Sitio El Ceibal, Rocafuerte',          null),
      ('PASAPORTE', 'DEMO12345', 'John',         'Example Demo',      'M', date '1980-02-29', '0990000010', 'john.example@ejemplo.test',    'Crucita',                              null)
  $sql$;
end;
$$;

drop table seed_usuario;

-- Parámetros, rangos y límites críticos de laboratorio de ejemplo: están en
-- demo/parametros-lab.sql (también lo usa la demo en línea); `db reset` lo
-- carga después de este archivo.

-- =============================================================================
-- M4-01 — Inventario DE EJEMPLO: proveedores, insumos y lotes ficticios.
--
-- Nombres, RUC y teléfonos inventados. Las caducidades son relativas a hoy
-- para que el semáforo muestre todos los colores en la demo: 🟢 (> 45 días),
-- 🟡 (15–45), 🔴 (< 15) y un lote ⛔ vencido con stock.
-- El stock entra por el kardex (movimiento_inventario), como en producción;
-- el lote vencido se crea directo porque ingresar_lote rechaza vencidos.
-- =============================================================================
insert into public.proveedor (nombre, ruc, telefono, correo, contacto) values
  ('Distribuidora Andina de Reactivos (ficticia)', '1799999999001', '022000001', 'ventas@reactivos-andina.ejemplo.test', 'Lucía Ficticia'),
  ('Imagen Dental Suministros (ficticia)',         '0999999999001', '042000002', 'pedidos@imagendental.ejemplo.test', 'Pedro Inventado'),
  ('Limpieza Total Manabí (ficticia)',             '1399999999001', '052000003', null, null);

insert into public.insumo (codigo, nombre, categoria, unidad, area, stock_minimo, controla_caducidad) values
  ('REA-GLU',   'Reactivo glucosa (kit 500 pruebas)',    'REACTIVO',     'prueba', 'LAB', 100, true),
  ('REA-COL',   'Reactivo colesterol (kit 250 pruebas)', 'REACTIVO',     'prueba', 'LAB',  50, true),
  ('REA-HCG',   'Prueba rápida β-hCG',                   'REACTIVO',     'prueba', 'LAB',  10, true),
  ('LAB-TIRA',  'Tiras reactivas de orina',              'REACTIVO',     'tira',   'LAB',  50, true),
  ('LAB-EDTA',  'Tubo tapa lila EDTA',                   'REACTIVO',     'unidad', 'LAB', 100, true),
  ('ECO-GEL',   'Gel para ecografía (galón)',            'RADIOLOGIA',   'galón',  'ECO',   2, true),
  ('ECO-PAPEL', 'Papel térmico para ecógrafo',           'RADIOLOGIA',   'rollo',  'ECO',   3, false),
  ('RX-PLACA',  'Placa radiográfica 35x43 cm',           'RADIOLOGIA',   'placa',  'RX',   20, true),
  ('DEN-PAN',   'Placa panorámica dental',               'RADIOLOGIA',   'placa',  'DEN',  10, true),
  ('DEN-PER',   'Película periapical',                   'RADIOLOGIA',   'unidad', 'DEN',  50, true),
  ('ASE-GUANTE','Guantes de nitrilo (caja x100)',        'ASEO_GENERAL', 'caja',   null,    5, false),
  ('ASE-ALCOH', 'Alcohol antiséptico 70 % (litro)',      'ASEO_GENERAL', 'litro',  null,    4, false);

create temp table seed_lote (insumo text, proveedor text, numero text, dias int, cantidad numeric);
insert into seed_lote values
  ('REA-GLU',   'Distribuidora Andina de Reactivos (ficticia)', 'GLU-2401', 180, 400),
  ('REA-GLU',   'Distribuidora Andina de Reactivos (ficticia)', 'GLU-2312',  30, 120),
  ('REA-COL',   'Distribuidora Andina de Reactivos (ficticia)', 'COL-2402', 120,  40),
  ('REA-HCG',   'Distribuidora Andina de Reactivos (ficticia)', 'HCG-2311',  10,  15),
  ('REA-HCG',   'Distribuidora Andina de Reactivos (ficticia)', 'HCG-2403', 200,  25),
  ('LAB-TIRA',  'Distribuidora Andina de Reactivos (ficticia)', 'TIR-2405', 365, 300),
  ('LAB-EDTA',  'Distribuidora Andina de Reactivos (ficticia)', 'EDT-2310',  -5,  20),
  ('LAB-EDTA',  'Distribuidora Andina de Reactivos (ficticia)', 'EDT-2406', 400, 500),
  ('ECO-GEL',   'Imagen Dental Suministros (ficticia)',         'GEL-2404', 300,   6),
  ('ECO-PAPEL', 'Imagen Dental Suministros (ficticia)',         'GENERICO', null,  8),
  ('RX-PLACA',  'Imagen Dental Suministros (ficticia)',         'PLA-2402',  40,  60),
  ('DEN-PAN',   'Imagen Dental Suministros (ficticia)',         'PAN-2403',  90,   8),
  ('DEN-PER',   'Imagen Dental Suministros (ficticia)',         'PER-2401',  14, 100),
  ('ASE-GUANTE','Limpieza Total Manabí (ficticia)',             'GENERICO', null, 12),
  ('ASE-ALCOH', 'Limpieza Total Manabí (ficticia)',             'GENERICO', null,  3);

insert into public.lote (insumo_id, numero_lote, fecha_caducidad, generico, proveedor_id)
select i.id, s.numero, app.hoy() + s.dias, s.dias is null, p.id
from seed_lote s
join public.insumo i on i.codigo = s.insumo
join public.proveedor p on p.nombre = s.proveedor;

insert into public.movimiento_inventario (lote_id, insumo_id, tipo, cantidad, saldo_lote, proveedor_id, motivo)
select l.id, l.insumo_id, 'ENTRADA', s.cantidad, 0, l.proveedor_id, 'Stock inicial de la demo (ficticio)'
from seed_lote s
join public.insumo i on i.codigo = s.insumo
join public.lote l on l.insumo_id = i.id and l.numero_lote = s.numero
order by l.id;

-- Una salida manual de ejemplo para que el kardex no tenga solo entradas.
insert into public.movimiento_inventario (lote_id, insumo_id, tipo, cantidad, saldo_lote, motivo)
select l.id, l.insumo_id, 'SALIDA_MANUAL', -1, 0, 'Placa dañada al revelar (ejemplo)'
from public.lote l join public.insumo i on i.id = l.insumo_id
where i.codigo = 'RX-PLACA';

drop table seed_lote;

-- =============================================================================
-- M4-02 — Recetas (BOM) DE EJEMPLO: qué insumos consume cada servicio al
-- pasar el estudio a EN_PROCESO. Cantidades ilustrativas, no clínicas.
-- 'LAB-HCG' usa REA-HCG, que tiene un lote 🔴 sin autorizar: en la demo, FEFO
-- lo salta y consume del lote 🟢.
-- =============================================================================
insert into public.receta_servicio (servicio_id, insumo_id, cantidad)
select s.id, i.id, r.cantidad
from (values
  ('LAB-BH',  'LAB-EDTA',   1),
  ('LAB-GLU', 'REA-GLU',    1),
  ('LAB-COL', 'REA-COL',    1),
  ('LAB-LIP', 'REA-COL',    1),
  ('LAB-HCG', 'REA-HCG',    1),
  ('LAB-EMO', 'LAB-TIRA',   1),
  ('ECO-ABD', 'ECO-GEL',    0.05),
  ('ECO-ABD', 'ECO-PAPEL',  0.02),
  ('ECO-OBS', 'ECO-GEL',    0.05),
  ('ECO-OBS', 'ECO-PAPEL',  0.02),
  ('RX-TOR',  'RX-PLACA',   1),
  ('RX-ROD',  'RX-PLACA',   1),
  ('DEN-PAN', 'DEN-PAN',    1),
  ('DEN-PER', 'DEN-PER',    1)
) as r (servicio, insumo, cantidad)
join public.servicio s on s.codigo = r.servicio
join public.insumo i on i.codigo = r.insumo;

-- =============================================================================
-- M4-03 — Lista de reposición DE EJEMPLO. El trigger del kardex ya dejó en
-- PENDIENTE los insumos que entraron bajo su mínimo (REA-COL, DEN-PAN,
-- ASE-ALCOH). Uno se marca PEDIDO para que la demo muestre ese estado; el
-- RECIBIDO aparece al ingresar un lote de cualquiera de ellos.
-- =============================================================================
update public.lista_reposicion r
   set estado = 'PEDIDO', pedido_at = now()
  from public.insumo i
 where i.id = r.insumo_id and i.codigo = 'REA-COL' and r.estado = 'PENDIENTE';

-- =============================================================================
-- M5-01 — Egresos e ingresos extraordinarios DE EJEMPLO (ficticios).
-- Solo movimientos sin sesión de caja: la caja chica y los ingresos en
-- efectivo se registran en la demo con la caja abierta (registrar_egreso /
-- registrar_ingreso_extraordinario). Fechas relativas a hoy (hora Ecuador).
-- =============================================================================
insert into public.egreso (categoria, concepto, monto, forma_pago, comprobante, ruc, proveedor_id, fecha_pago, created_by)
select e.categoria, e.concepto, e.monto, e.forma_pago, e.comprobante, e.ruc,
       (select p.id from public.proveedor p where p.ruc = e.proveedor_ruc),
       app.hoy() - e.dias, '00000000-0000-4000-8000-000000000001'::uuid
from (values
  ('GASTOS_FIJOS',      'Alquiler del local (ficticio)',            450.00, 'TRANSFERENCIA', 'FAC-DEMO-0001',     '1399999999101', null,            10),
  ('GASTOS_FIJOS',      'Nómina de recepción (ficticia)',           600.00, 'TRANSFERENCIA', null,                null,            null,             5),
  ('GASTOS_FIJOS',      'Energía eléctrica (ficticia)',              85.40, 'TRANSFERENCIA', 'FAC-DEMO-0002',     '1399999999102', null,             3),
  ('INSUMOS_REACTIVOS', 'Kits de glucosa y colesterol (ficticio)',  320.75, 'TRANSFERENCIA', '001-001-000000101', '1799999999001', '1799999999001',  7),
  ('MANTENIMIENTO',     'Mantenimiento del ecógrafo (ficticio)',    120.00, 'EFECTIVO',      'NV-DEMO-0003',      null,            null,             2)
) as e (categoria, concepto, monto, forma_pago, comprobante, ruc, proveedor_ruc, dias);

insert into public.ingreso_extraordinario (concepto, monto, forma_pago, referencia, fecha, created_by) values
  ('Reembolso de aseguradora (ficticio)', 75.00, 'TRANSFERENCIA', 'BCO-DEMO-0001', app.hoy() - 4, '00000000-0000-4000-8000-000000000001');

-- =============================================================================
-- M5-02 — Costos unitarios DE EJEMPLO (ficticios) para el reporte de costo de
-- consumo. Historial con vigencia: REA-GLU subió de precio hace 5 días.
-- ASE-ALCOH queda sin costo a propósito (el reporte lo marca sin_costo).
-- =============================================================================
insert into public.costo_insumo (insumo_id, costo_unitario, vigente_desde, nota, created_by)
select i.id, c.costo, app.hoy() - c.dias, c.nota, '00000000-0000-4000-8000-000000000001'::uuid
from (values
  ('REA-GLU',     0.1800, 30, 'FAC-DEMO-0101 (ficticia)'),
  ('REA-GLU',     0.2100,  5, 'FAC-DEMO-0115 (ficticia)'),
  ('REA-COL',     0.4500, 30, 'FAC-DEMO-0101 (ficticia)'),
  ('REA-HCG',     1.2500, 30, null),
  ('LAB-TIRA',    0.3000, 30, null),
  ('LAB-EDTA',    0.1500, 30, null),
  ('ECO-GEL',    12.0000, 30, null),
  ('ECO-PAPEL',   8.5000, 30, null),
  ('RX-PLACA',    2.7500, 30, 'FAC-DEMO-0102 (ficticia)'),
  ('DEN-PAN',     3.1000, 30, null),
  ('DEN-PER',     0.9000, 30, null),
  ('ASE-GUANTE',  9.8000, 30, null)
) as c (insumo, costo, dias, nota)
join public.insumo i on i.codigo = c.insumo;
