-- =============================================================================
-- M1-02 — Catálogo de servicios (RF-09).
--   * public.servicio: código, nombre, área, precio, tiempo de entrega,
--     horas estimadas y activo. Las áreas (LAB, ECO, RX, DEN con su prefijo de
--     turno) ya existen desde M0-04.
--   * Todos leen el catálogo; solo el admin crea o edita servicios (precios).
--     Un intento de otro rol se RECHAZA con 42501 / PERMISO_DENEGADO (no se
--     ignora en silencio como haría solo la RLS).
--   * Auditoría: cada cambio de precio queda en audit_log (antes/después).
--   * Catálogo inicial con los servicios del documento del centro.
--     LOS PRECIOS SON DE EJEMPLO (FICTICIOS): el admin debe poner los reales
--     desde la pantalla de catálogo (M1-06) antes de cobrar.
-- Ver docs/convenciones-bd.md §8.
-- Reversión: supabase/rollbacks/20261128190000_catalogo_servicios.down.sql
-- =============================================================================

create table public.servicio (
  id              bigint generated always as identity primary key,
  codigo          text not null
                  constraint servicio_codigo_formato check (codigo ~ '^[A-Z0-9]+(-[A-Z0-9]+)*$' and length(codigo) <= 30),
  nombre          text not null
                  constraint servicio_nombre_no_vacio check (btrim(nombre) <> '' and length(nombre) <= 120),
  area            text not null
                  references public.area (codigo) on update cascade on delete restrict,
  precio          numeric(12,2) not null
                  constraint servicio_precio_no_negativo check (precio >= 0),
  tiempo_entrega  text not null default 'RUTINA'
                  constraint servicio_tiempo_entrega_valido check (tiempo_entrega in ('RUTINA', 'ESPECIAL')),
  horas_estimadas integer not null
                  constraint servicio_horas_estimadas_rango check (horas_estimadas between 1 and 720),
  activo          boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint servicio_codigo_unico unique (codigo),
  constraint servicio_area_nombre_unico unique (area, nombre)
);
comment on table public.servicio is 'Catálogo de servicios (estudios) que se cobran y atienden por área. El precio es el precio final (sin IVA, P-13). No se borra: se desactiva (activo = false).';
comment on column public.servicio.codigo is 'Código estable del servicio en MAYÚSCULAS (p. ej. ECO-ABD). Lo usan los recibos y las integraciones.';
comment on column public.servicio.precio is 'Precio final en USD. Solo lo cambia el admin; cada cambio queda en audit_log. La orden copia el precio vigente en estudio.precio_unitario.';
comment on column public.servicio.tiempo_entrega is 'Tiempo de entrega por defecto del servicio: RUTINA | ESPECIAL. El estudio puede cambiarlo.';
comment on column public.servicio.horas_estimadas is 'Horas estimadas hasta tener el resultado; sirven para calcular la fecha compromiso del estudio.';
comment on column public.servicio.activo is 'Si es false, no se ofrece en órdenes nuevas (las órdenes antiguas lo conservan).';

-- area: FK y filtro del catálogo por área (solo activos en Recepción).
create index servicio_area_activo_idx on public.servicio (area, activo);

create trigger servicio_set_updated_at
  before update on public.servicio
  for each row execute function app.tg_set_updated_at();

-- -----------------------------------------------------------------------------
-- Solo el admin escribe. Trigger por SENTENCIA: se dispara aunque la RLS
-- filtre todas las filas, así un UPDATE de Recepción falla con un error claro
-- en lugar de "0 filas actualizadas". Sin JWT de usuario (migraciones, seeds,
-- psql, service role) no aplica: esas vías ya son de confianza.
-- -----------------------------------------------------------------------------
create function app.tg_exigir_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and not app.es_admin() then
    raise exception using
      errcode = '42501',
      message = 'No tiene permisos para realizar esta operación.',
      hint = 'PERMISO_DENEGADO',
      detail = format('%s en %I.%I', tg_op, tg_table_schema, tg_table_name);
  end if;
  return null;
end;
$$;
comment on function app.tg_exigir_admin() is 'Trigger BEFORE INSERT/UPDATE FOR EACH STATEMENT: rechaza (42501, PERMISO_DENEGADO) la escritura de un usuario autenticado que no es admin activo.';
revoke execute on function app.tg_exigir_admin() from public, anon, authenticated;

create trigger servicio_solo_admin
  before insert or update on public.servicio
  for each statement execute function app.tg_exigir_admin();

-- -----------------------------------------------------------------------------
-- Permisos y RLS
-- -----------------------------------------------------------------------------
revoke all on public.servicio from anon, authenticated;
grant select, insert, update on public.servicio to authenticated;

alter table public.servicio enable row level security;

create policy servicio_select on public.servicio
  for select to authenticated
  using (true);

create policy servicio_insert_admin on public.servicio
  for insert to authenticated
  with check ((select app.es_admin()));

create policy servicio_update_admin on public.servicio
  for update to authenticated
  using ((select app.es_admin()))
  with check ((select app.es_admin()));

select app.habilitar_auditoria('public.servicio');

-- -----------------------------------------------------------------------------
-- Catálogo inicial (datos de referencia: van en la migración para que la demo
-- en la nube también los tenga). Servicios del documento del centro.
-- PRECIOS DE EJEMPLO, FICTICIOS: el admin debe reemplazarlos por los reales.
-- -----------------------------------------------------------------------------
insert into public.servicio (codigo, nombre, area, precio, tiempo_entrega, horas_estimadas) values
  -- Ecografía
  ('ECO-ABD',    'Ecografía abdominal',                 'ECO', 25.00, 'RUTINA',  1),
  ('ECO-APE',    'Ecografía de apéndice',               'ECO', 25.00, 'RUTINA',  1),
  ('ECO-REN',    'Ecografía renal',                     'ECO', 25.00, 'RUTINA',  1),
  ('ECO-PROS',   'Ecografía prostática',                'ECO', 25.00, 'RUTINA',  1),
  ('ECO-GIN',    'Ecografía ginecológica (pélvica)',    'ECO', 25.00, 'RUTINA',  1),
  ('ECO-TV',     'Ecografía transvaginal',              'ECO', 30.00, 'RUTINA',  1),
  ('ECO-TIR',    'Ecografía de tiroides',               'ECO', 25.00, 'RUTINA',  1),
  ('ECO-PB',     'Ecografía de partes blandas',         'ECO', 25.00, 'RUTINA',  1),
  ('ECO-HOM',    'Ecografía de hombro',                 'ECO', 30.00, 'RUTINA',  1),
  ('ECO-ROD',    'Ecografía de rodilla',                'ECO', 30.00, 'RUTINA',  1),
  ('ECO-OBS',    'Ecografía obstétrica',                'ECO', 25.00, 'RUTINA',  1),
  ('ECO-OBS-MOR','Ecografía obstétrica morfológica',    'ECO', 45.00, 'ESPECIAL', 2),
  -- Laboratorio: hematología
  ('LAB-BH',     'Biometría hemática',                  'LAB',  6.00, 'RUTINA',  4),
  ('LAB-GS',     'Grupo sanguíneo y factor Rh',         'LAB',  4.00, 'RUTINA',  4),
  ('LAB-TPT',    'Tiempos de coagulación (TP, TTP)',    'LAB',  8.00, 'RUTINA',  4),
  -- Laboratorio: química sanguínea
  ('LAB-GLU',    'Glucosa en ayunas',                   'LAB',  3.00, 'RUTINA',  4),
  ('LAB-URE',    'Urea',                                'LAB',  3.00, 'RUTINA',  4),
  ('LAB-CRE',    'Creatinina',                          'LAB',  3.00, 'RUTINA',  4),
  ('LAB-AUR',    'Ácido úrico',                         'LAB',  3.00, 'RUTINA',  4),
  ('LAB-COL',    'Colesterol total',                    'LAB',  3.00, 'RUTINA',  4),
  ('LAB-TRI',    'Triglicéridos',                       'LAB',  3.00, 'RUTINA',  4),
  ('LAB-LIP',    'Perfil lipídico',                     'LAB', 12.00, 'RUTINA',  4),
  ('LAB-HEP',    'Perfil hepático (TGO, TGP, bilirrubinas)', 'LAB', 15.00, 'RUTINA', 4),
  ('LAB-HBA1C',  'Hemoglobina glicosilada (HbA1c)',     'LAB', 12.00, 'RUTINA',  24),
  -- Laboratorio: inmunología y hormonas
  ('LAB-TSH',    'TSH',                                 'LAB', 10.00, 'RUTINA',  24),
  ('LAB-T4L',    'T4 libre',                            'LAB', 10.00, 'RUTINA',  24),
  ('LAB-PSA',    'PSA total',                           'LAB', 12.00, 'RUTINA',  24),
  ('LAB-HCG',    'Prueba de embarazo en sangre (β-hCG)', 'LAB', 10.00, 'RUTINA', 4),
  ('LAB-PCR',    'Proteína C reactiva (PCR)',           'LAB',  8.00, 'RUTINA',  4),
  ('LAB-VDRL',   'VDRL',                                'LAB',  5.00, 'RUTINA',  24),
  ('LAB-VIH',    'VIH (prueba de tamizaje)',            'LAB', 10.00, 'ESPECIAL', 48),
  -- Laboratorio: uroanálisis y coproanálisis
  ('LAB-EMO',    'Elemental y microscópico de orina (EMO)', 'LAB', 4.00, 'RUTINA', 4),
  ('LAB-URO',    'Urocultivo',                          'LAB', 15.00, 'ESPECIAL', 72),
  ('LAB-COPRO',  'Coproparasitario',                    'LAB',  4.00, 'RUTINA',  4),
  ('LAB-SANG-OC','Sangre oculta en heces',              'LAB',  6.00, 'RUTINA',  4),
  -- Radiología ósea
  ('RX-TOR',     'Rx de tórax',                         'RX',  18.00, 'RUTINA',  2),
  ('RX-COL-CER', 'Rx de columna cervical',              'RX',  20.00, 'RUTINA',  2),
  ('RX-COL-LUM', 'Rx de columna lumbosacra',            'RX',  20.00, 'RUTINA',  2),
  ('RX-HOM',     'Rx de hombro',                        'RX',  18.00, 'RUTINA',  2),
  ('RX-MAN',     'Rx de mano',                          'RX',  15.00, 'RUTINA',  2),
  ('RX-ROD',     'Rx de rodilla',                       'RX',  18.00, 'RUTINA',  2),
  ('RX-TOB',     'Rx de tobillo',                       'RX',  15.00, 'RUTINA',  2),
  ('RX-PEL',     'Rx de pelvis',                        'RX',  20.00, 'RUTINA',  2),
  ('RX-SPN',     'Rx de senos paranasales',             'RX',  18.00, 'RUTINA',  2),
  -- Radiología dental
  ('DEN-PER',    'Rx dental periapical',                'DEN',  8.00, 'RUTINA',  1),
  ('DEN-OCL',    'Rx dental oclusal',                   'DEN', 10.00, 'RUTINA',  1),
  ('DEN-PAN',    'Rx panorámica dental',                'DEN', 25.00, 'RUTINA',  1),
  ('DEN-CEF',    'Rx cefalométrica (lateral de cráneo)','DEN', 25.00, 'RUTINA',  1),
  ('DEN-ATM',    'Rx de articulación temporomandibular','DEN', 25.00, 'RUTINA',  1);
