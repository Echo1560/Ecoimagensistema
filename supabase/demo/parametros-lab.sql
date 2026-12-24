-- =============================================================================
-- Parámetros de laboratorio, rangos de referencia y límites críticos DE EJEMPLO
-- (M3-08, TITA-243). Única fuente de datos para las demos:
--   * local y CI: `supabase db reset` (config.toml → [db.seed], tras seed.sql);
--   * instalación local de prueba: deploy/local/scripts/migrar.sh con -Demo;
--   * demo en línea: .github/workflows/demo-parametros.yml (a mano).
-- NO es una migración: el sistema real no debe recibir estos datos.
--
-- LOS RANGOS NO SON OFICIALES. Son valores de ejemplo de libro de texto; cada
-- uno lleva el texto «Ejemplo demo, no oficial», que sale en el informe. Los
-- reales los define el laboratorio: docs/parametros-laboratorio.md.
--
-- Cubre todos los servicios LAB del catálogo. Idempotente: solo carga los
-- servicios que todavía no tienen NINGÚN parámetro (activo o no); lo que un
-- admin ya configuró no se toca. Es un único bloque `do`: se aplica entero o
-- nada, y sirve con `supabase db query --file`.
-- =============================================================================
do $parametros$
begin
  create temporary table seed_parametro (
    servicio    text not null,
    codigo      text not null,
    nombre      text not null,
    unidad      text,
    tipo        text not null,
    decimales   smallint not null,
    opciones    text[],
    posicion    integer not null,
    obligatorio boolean not null,
    loinc       text,
    primary key (servicio, codigo)
  ) on commit drop;

  insert into seed_parametro (servicio, codigo, nombre, unidad, tipo, decimales, opciones, posicion, obligatorio, loinc) values
    -- Hematología: biometría hemática
    ('LAB-BH', 'WBC',  'Leucocitos',                  '10^3/µL', 'NUMERICO', 2, null, 10,  true, '6690-2'),
    ('LAB-BH', 'RBC',  'Eritrocitos',                 '10^6/µL', 'NUMERICO', 2, null, 20,  true, '789-8'),
    ('LAB-BH', 'HGB',  'Hemoglobina',                 'g/dL',    'NUMERICO', 1, null, 30,  true, '718-7'),
    ('LAB-BH', 'HCT',  'Hematocrito',                 '%',       'NUMERICO', 1, null, 40,  true, '4544-3'),
    ('LAB-BH', 'VCM',  'Volumen corpuscular medio',   'fL',      'NUMERICO', 1, null, 50,  true, '787-2'),
    ('LAB-BH', 'HCM',  'Hemoglobina corpuscular media', 'pg',    'NUMERICO', 1, null, 60,  true, '785-6'),
    ('LAB-BH', 'CHCM', 'Concentración de hemoglobina corpuscular media', 'g/dL', 'NUMERICO', 1, null, 70, true, '786-4'),
    ('LAB-BH', 'PLT',  'Plaquetas',                   '10^3/µL', 'NUMERICO', 0, null, 80,  true, '777-3'),
    ('LAB-BH', 'NEU',  'Neutrófilos',                 '%',       'NUMERICO', 0, null, 90,  true, null),
    ('LAB-BH', 'LIN',  'Linfocitos',                  '%',       'NUMERICO', 0, null, 100, true, null),
    ('LAB-BH', 'MON',  'Monocitos',                   '%',       'NUMERICO', 0, null, 110, true, null),
    ('LAB-BH', 'EOS',  'Eosinófilos',                 '%',       'NUMERICO', 0, null, 120, true, null),
    ('LAB-BH', 'BAS',  'Basófilos',                   '%',       'NUMERICO', 0, null, 130, true, null),
    -- Hematología: grupo y coagulación
    ('LAB-GS',  'ABO', 'Grupo sanguíneo', null, 'OPCION', 0, array['A', 'B', 'AB', 'O'], 10, true, null),
    ('LAB-GS',  'RH',  'Factor Rh',       null, 'OPCION', 0, array['Positivo', 'Negativo'], 20, true, null),
    ('LAB-TPT', 'TP',  'Tiempo de protrombina (TP)',               's', 'NUMERICO', 1, null, 10, true, null),
    ('LAB-TPT', 'INR', 'INR',                                      null, 'NUMERICO', 2, null, 20, true, null),
    ('LAB-TPT', 'TTP', 'Tiempo de tromboplastina parcial (TTP)',   's', 'NUMERICO', 1, null, 30, true, null),
    -- Química sanguínea
    ('LAB-GLU',   'GLU',   'Glucosa en ayunas',  'mg/dL', 'NUMERICO', 0, null, 10, true, '2345-7'),
    ('LAB-URE',   'URE',   'Urea',               'mg/dL', 'NUMERICO', 0, null, 10, true, null),
    ('LAB-CRE',   'CRE',   'Creatinina',         'mg/dL', 'NUMERICO', 2, null, 10, true, '2160-0'),
    ('LAB-AUR',   'AUR',   'Ácido úrico',        'mg/dL', 'NUMERICO', 1, null, 10, true, '3084-1'),
    ('LAB-COL',   'COL',   'Colesterol total',   'mg/dL', 'NUMERICO', 0, null, 10, true, '2093-3'),
    ('LAB-TRI',   'TRI',   'Triglicéridos',      'mg/dL', 'NUMERICO', 0, null, 10, true, '2571-8'),
    ('LAB-LIP',   'COL',   'Colesterol total',   'mg/dL', 'NUMERICO', 0, null, 10, true, '2093-3'),
    ('LAB-LIP',   'HDL',   'Colesterol HDL',     'mg/dL', 'NUMERICO', 0, null, 20, true, '2085-9'),
    ('LAB-LIP',   'LDL',   'Colesterol LDL',     'mg/dL', 'NUMERICO', 0, null, 30, true, null),
    ('LAB-LIP',   'VLDL',  'Colesterol VLDL',    'mg/dL', 'NUMERICO', 0, null, 40, true, null),
    ('LAB-LIP',   'TRI',   'Triglicéridos',      'mg/dL', 'NUMERICO', 0, null, 50, true, '2571-8'),
    ('LAB-HEP',   'TGO',   'TGO (AST)',          'U/L',   'NUMERICO', 0, null, 10, true, '1920-8'),
    ('LAB-HEP',   'TGP',   'TGP (ALT)',          'U/L',   'NUMERICO', 0, null, 20, true, '1742-6'),
    ('LAB-HEP',   'BT',    'Bilirrubina total',  'mg/dL', 'NUMERICO', 2, null, 30, true, '1975-2'),
    ('LAB-HEP',   'BD',    'Bilirrubina directa', 'mg/dL', 'NUMERICO', 2, null, 40, true, '1968-7'),
    ('LAB-HEP',   'BI',    'Bilirrubina indirecta', 'mg/dL', 'NUMERICO', 2, null, 50, true, null),
    ('LAB-HBA1C', 'HBA1C', 'Hemoglobina glicosilada (HbA1c)', '%', 'NUMERICO', 1, null, 10, true, '4548-4'),
    -- Hormonas e inmunología
    ('LAB-TSH',  'TSH',  'TSH',                         'µUI/mL', 'NUMERICO', 2, null, 10, true, '3016-3'),
    ('LAB-T4L',  'T4L',  'T4 libre',                    'ng/dL',  'NUMERICO', 2, null, 10, true, '3024-7'),
    ('LAB-PSA',  'PSA',  'PSA total',                   'ng/mL',  'NUMERICO', 2, null, 10, true, '2857-1'),
    ('LAB-HCG',  'BHCG', 'Beta-hCG cuantitativa',       'mUI/mL', 'NUMERICO', 1, null, 10, true, null),
    ('LAB-PCR',  'PCR',  'Proteína C reactiva',         'mg/L',   'NUMERICO', 1, null, 10, true, '1988-5'),
    ('LAB-VDRL', 'VDRL', 'VDRL',                        null, 'OPCION', 0, array['No reactivo', 'Reactivo'], 10, true, null),
    ('LAB-VDRL', 'VDRL-TITULO', 'Título (si es reactivo)', null, 'TEXTO', 0, null, 20, false, null),
    ('LAB-VIH',  'VIH',  'VIH 1/2 (tamizaje)',          null, 'OPCION', 0, array['No reactivo', 'Reactivo'], 10, true, null),
    -- Uroanálisis: elemental y microscópico de orina
    ('LAB-EMO', 'COLOR',    'Color',              null, 'OPCION', 0, array['Amarillo claro', 'Amarillo', 'Ámbar', 'Rojizo', 'Otro'], 10, true, null),
    ('LAB-EMO', 'ASPECTO',  'Aspecto',            null, 'OPCION', 0, array['Transparente', 'Ligeramente turbio', 'Turbio'], 20, true, null),
    ('LAB-EMO', 'DENS',     'Densidad',           null, 'NUMERICO', 3, null, 30, true, null),
    ('LAB-EMO', 'PH',       'pH',                 null, 'NUMERICO', 1, null, 40, true, null),
    ('LAB-EMO', 'PROT',     'Proteínas',          null, 'OPCION', 0, array['Negativo', 'Trazas', '+', '++', '+++'], 50, true, null),
    ('LAB-EMO', 'GLUC',     'Glucosa',            null, 'OPCION', 0, array['Negativo', 'Trazas', '+', '++', '+++'], 60, true, null),
    ('LAB-EMO', 'CET',      'Cuerpos cetónicos',  null, 'OPCION', 0, array['Negativo', 'Trazas', '+', '++', '+++'], 70, true, null),
    ('LAB-EMO', 'BIL',      'Bilirrubina',        null, 'OPCION', 0, array['Negativo', '+', '++', '+++'], 80, true, null),
    ('LAB-EMO', 'SANGRE',   'Sangre',             null, 'OPCION', 0, array['Negativo', 'Trazas', '+', '++', '+++'], 90, true, null),
    ('LAB-EMO', 'NIT',      'Nitritos',           null, 'OPCION', 0, array['Negativo', 'Positivo'], 100, true, null),
    ('LAB-EMO', 'EST-LEU',  'Esterasa leucocitaria', null, 'OPCION', 0, array['Negativo', 'Trazas', '+', '++', '+++'], 110, true, null),
    ('LAB-EMO', 'UROB',     'Urobilinógeno',      'mg/dL', 'NUMERICO', 1, null, 120, true, null),
    ('LAB-EMO', 'LEU-CAMPO', 'Leucocitos',        '/campo', 'NUMERICO', 0, null, 130, true, null),
    ('LAB-EMO', 'HEM-CAMPO', 'Hematíes',          '/campo', 'NUMERICO', 0, null, 140, true, null),
    ('LAB-EMO', 'CEL-EPI',  'Células epiteliales', null, 'OPCION', 0, array['Escasas', 'Moderadas', 'Abundantes'], 150, true, null),
    ('LAB-EMO', 'BACT',     'Bacterias',          null, 'OPCION', 0, array['Escasas', 'Moderadas', 'Abundantes'], 160, true, null),
    ('LAB-EMO', 'CRIST',    'Cristales',          null, 'TEXTO', 0, null, 170, false, null),
    ('LAB-EMO', 'CIL',      'Cilindros',          null, 'TEXTO', 0, null, 180, false, null),
    -- Uroanálisis: urocultivo
    ('LAB-URO', 'CULTIVO',  'Resultado del cultivo', null, 'OPCION', 0, array['Sin desarrollo bacteriano', 'Con desarrollo bacteriano'], 10, true, null),
    ('LAB-URO', 'GERMEN',   'Germen aislado',     null, 'TEXTO', 0, null, 20, false, null),
    ('LAB-URO', 'RECUENTO', 'Recuento de colonias', 'UFC/mL', 'NUMERICO', 0, null, 30, false, null),
    ('LAB-URO', 'ANTIBIOGRAMA', 'Antibiograma',   null, 'TEXTO', 0, null, 40, false, null),
    -- Coproanálisis
    ('LAB-COPRO', 'COLOR',       'Color',         null, 'OPCION', 0, array['Café', 'Amarillo', 'Verde', 'Negro', 'Rojizo', 'Otro'], 10, true, null),
    ('LAB-COPRO', 'CONSIST',     'Consistencia',  null, 'OPCION', 0, array['Formada', 'Pastosa', 'Blanda', 'Líquida'], 20, true, null),
    ('LAB-COPRO', 'MOCO',        'Moco',          null, 'OPCION', 0, array['Ausente', 'Presente'], 30, true, null),
    ('LAB-COPRO', 'LEU',         'Leucocitos',    null, 'OPCION', 0, array['No se observan', 'Escasos', 'Moderados', 'Abundantes'], 40, true, null),
    ('LAB-COPRO', 'PARASITOS',   'Parásitos',     null, 'OPCION', 0, array['No se observan', 'Se observan'], 50, true, null),
    ('LAB-COPRO', 'PARASITOS-DET', 'Parásitos observados (especie y forma)', null, 'TEXTO', 0, null, 60, false, null),
    ('LAB-SANG-OC', 'SOH',       'Sangre oculta en heces', null, 'OPCION', 0, array['Negativo', 'Positivo'], 10, true, null);

  create temporary table seed_rango (
    servicio  text not null,
    codigo    text not null,
    sexo      text,
    edad_min  integer,
    edad_max  integer,
    minimo    numeric(14,4),
    maximo    numeric(14,4),
    normales  text[],
    etiqueta  text
  ) on commit drop;

  insert into seed_rango (servicio, codigo, sexo, edad_min, edad_max, minimo, maximo, normales, etiqueta) values
    ('LAB-BH', 'WBC',  null, null, null, 4.5,  11.0, null, null),
    ('LAB-BH', 'RBC',  'M',  144,  null, 4.5,  5.9,  null, 'Hombres'),
    ('LAB-BH', 'RBC',  'F',  144,  null, 4.0,  5.2,  null, 'Mujeres'),
    ('LAB-BH', 'RBC',  null, 12,   144,  3.9,  5.3,  null, 'Niños de 1 a 11 años'),
    ('LAB-BH', 'HGB',  'M',  144,  null, 13.5, 17.5, null, 'Hombres'),
    ('LAB-BH', 'HGB',  'F',  144,  null, 12.0, 16.0, null, 'Mujeres'),
    ('LAB-BH', 'HGB',  null, 12,   144,  11.0, 14.5, null, 'Niños de 1 a 11 años'),
    ('LAB-BH', 'HCT',  'M',  144,  null, 41.0, 53.0, null, 'Hombres'),
    ('LAB-BH', 'HCT',  'F',  144,  null, 36.0, 46.0, null, 'Mujeres'),
    ('LAB-BH', 'HCT',  null, 12,   144,  33.0, 43.0, null, 'Niños de 1 a 11 años'),
    ('LAB-BH', 'VCM',  null, null, null, 80.0, 100.0, null, null),
    ('LAB-BH', 'HCM',  null, null, null, 27.0, 33.0, null, null),
    ('LAB-BH', 'CHCM', null, null, null, 32.0, 36.0, null, null),
    ('LAB-BH', 'PLT',  null, null, null, 150,  450,  null, null),
    ('LAB-BH', 'NEU',  null, null, null, 40,   70,   null, null),
    ('LAB-BH', 'LIN',  null, null, null, 20,   40,   null, null),
    ('LAB-BH', 'MON',  null, null, null, 2,    8,    null, null),
    ('LAB-BH', 'EOS',  null, null, null, 1,    4,    null, null),
    ('LAB-BH', 'BAS',  null, null, null, 0,    1,    null, null),
    ('LAB-TPT', 'TP',  null, null, null, 11.0, 13.5, null, null),
    ('LAB-TPT', 'INR', null, null, null, 0.80, 1.20, null, 'Sin anticoagulación'),
    ('LAB-TPT', 'TTP', null, null, null, 25.0, 35.0, null, null),
    ('LAB-GLU', 'GLU', null, null, null, 70,   100,  null, 'En ayunas'),
    ('LAB-URE', 'URE', null, null, null, 15,   45,   null, null),
    ('LAB-CRE', 'CRE', 'M',  null, null, 0.70, 1.30, null, 'Hombres'),
    ('LAB-CRE', 'CRE', 'F',  null, null, 0.60, 1.10, null, 'Mujeres'),
    ('LAB-AUR', 'AUR', 'M',  null, null, 3.5,  7.2,  null, 'Hombres'),
    ('LAB-AUR', 'AUR', 'F',  null, null, 2.6,  6.0,  null, 'Mujeres'),
    ('LAB-COL', 'COL', null, null, null, null, 200,  null, 'Deseable'),
    ('LAB-TRI', 'TRI', null, null, null, null, 150,  null, 'Deseable'),
    ('LAB-LIP', 'COL', null, null, null, null, 200,  null, 'Deseable'),
    ('LAB-LIP', 'HDL', 'M',  null, null, 40,   null, null, 'Hombres'),
    ('LAB-LIP', 'HDL', 'F',  null, null, 50,   null, null, 'Mujeres'),
    ('LAB-LIP', 'LDL', null, null, null, null, 130,  null, 'Deseable'),
    ('LAB-LIP', 'VLDL', null, null, null, 2,   30,   null, null),
    ('LAB-LIP', 'TRI', null, null, null, null, 150,  null, 'Deseable'),
    ('LAB-HEP', 'TGO', null, null, null, null, 40,   null, null),
    ('LAB-HEP', 'TGP', null, null, null, null, 41,   null, null),
    ('LAB-HEP', 'BT',  null, null, null, 0.20, 1.20, null, null),
    ('LAB-HEP', 'BD',  null, null, null, null, 0.30, null, null),
    ('LAB-HEP', 'BI',  null, null, null, 0.10, 1.00, null, null),
    ('LAB-HBA1C', 'HBA1C', null, null, null, 4.0, 5.6, null, null),
    ('LAB-TSH', 'TSH', null, null, null, 0.40, 4.00, null, null),
    ('LAB-T4L', 'T4L', null, null, null, 0.80, 1.80, null, null),
    ('LAB-PSA', 'PSA', 'M',  null, null, null, 4.00, null, 'Hombres'),
    ('LAB-HCG', 'BHCG', 'F', null, null, null, 5.0,  null, 'Mujeres no embarazadas'),
    ('LAB-PCR', 'PCR', null, null, null, null, 5.0,  null, null),
    ('LAB-VDRL', 'VDRL', null, null, null, null, null, array['No reactivo'], null),
    ('LAB-VIH',  'VIH',  null, null, null, null, null, array['No reactivo'], null),
    ('LAB-EMO', 'COLOR',   null, null, null, null, null, array['Amarillo claro', 'Amarillo'], null),
    ('LAB-EMO', 'ASPECTO', null, null, null, null, null, array['Transparente'], null),
    ('LAB-EMO', 'DENS',    null, null, null, 1.005, 1.030, null, null),
    ('LAB-EMO', 'PH',      null, null, null, 5.0, 8.0, null, null),
    ('LAB-EMO', 'PROT',    null, null, null, null, null, array['Negativo'], null),
    ('LAB-EMO', 'GLUC',    null, null, null, null, null, array['Negativo'], null),
    ('LAB-EMO', 'CET',     null, null, null, null, null, array['Negativo'], null),
    ('LAB-EMO', 'BIL',     null, null, null, null, null, array['Negativo'], null),
    ('LAB-EMO', 'SANGRE',  null, null, null, null, null, array['Negativo'], null),
    ('LAB-EMO', 'NIT',     null, null, null, null, null, array['Negativo'], null),
    ('LAB-EMO', 'EST-LEU', null, null, null, null, null, array['Negativo'], null),
    ('LAB-EMO', 'UROB',    null, null, null, 0.2, 1.0, null, null),
    ('LAB-EMO', 'LEU-CAMPO', null, null, null, null, 5, null, null),
    ('LAB-EMO', 'HEM-CAMPO', null, null, null, null, 3, null, null),
    ('LAB-EMO', 'CEL-EPI', null, null, null, null, null, array['Escasas'], null),
    ('LAB-EMO', 'BACT',    null, null, null, null, null, array['Escasas'], null),
    ('LAB-URO', 'CULTIVO', null, null, null, null, null, array['Sin desarrollo bacteriano'], null),
    ('LAB-COPRO', 'COLOR',     null, null, null, null, null, array['Café', 'Amarillo'], null),
    ('LAB-COPRO', 'CONSIST',   null, null, null, null, null, array['Formada', 'Pastosa'], null),
    ('LAB-COPRO', 'MOCO',      null, null, null, null, null, array['Ausente'], null),
    ('LAB-COPRO', 'LEU',       null, null, null, null, null, array['No se observan', 'Escasos'], null),
    ('LAB-COPRO', 'PARASITOS', null, null, null, null, null, array['No se observan'], null),
    ('LAB-SANG-OC', 'SOH',     null, null, null, null, null, array['Negativo'], null);

  -- Servicios sin configurar: solo a estos se les carga algo.
  create temporary table seed_nuevo on commit drop as
  select s.id, s.codigo from public.servicio s
  where s.codigo in (select sp.servicio from seed_parametro sp)
    and not exists (select 1 from public.parametro_lab p where p.servicio_id = s.id);

  insert into public.parametro_lab (servicio_id, codigo, loinc, nombre, unidad, tipo, decimales, opciones, posicion, obligatorio)
  select s.id, p.codigo, p.loinc, p.nombre, p.unidad, p.tipo, p.decimales, p.opciones, p.posicion, p.obligatorio
  from seed_parametro p
  join seed_nuevo s on s.codigo = p.servicio;

  -- Rangos de ejemplo. Edades en meses: [edad_min, edad_max). `etiqueta` antecede
  -- al aviso «Ejemplo demo, no oficial» en el texto del informe. En OPCION/TEXTO
  -- el `texto` REEMPLAZA a valores_normales en el informe, así que los incluye.
  insert into public.rango_referencia (parametro_id, sexo, edad_min_meses, edad_max_meses, minimo, maximo, valores_normales, texto)
  select p.id, r.sexo, r.edad_min, r.edad_max, r.minimo, r.maximo, r.normales,
         concat_ws(' · ', r.etiqueta, array_to_string(r.normales, ' / '), 'Ejemplo demo, no oficial')
  from seed_rango r
  join seed_nuevo s on s.codigo = r.servicio
  join public.parametro_lab p on p.servicio_id = s.id and p.codigo = r.codigo;

  -- Límites críticos DE EJEMPLO (TITA-243), no oficiales: cada laboratorio fija
  -- los suyos. Un valor menor que critico_bajo o mayor que critico_alto es crítico.
  insert into public.limite_critico (parametro_id, sexo, edad_min_meses, edad_max_meses, critico_bajo, critico_alto)
  select p.id, l.sexo, l.edad_min, l.edad_max, l.bajo, l.alto
  from (values
    ('LAB-BH',  'HGB', null::text, null::int, null::int, 7.0::numeric, 20.0::numeric),
    ('LAB-BH',  'HGB', null,       12,        144,       8.0,          18.0),
    ('LAB-BH',  'WBC', null,       null,      null,      2.0,          30.0),
    ('LAB-BH',  'PLT', null,       null,      null,      20,           1000),
    ('LAB-TPT', 'INR', null,       null,      null,      null,         5.0),
    ('LAB-GLU', 'GLU', null,       null,      null,      40,           400)
  ) l (servicio, codigo, sexo, edad_min, edad_max, bajo, alto)
  join seed_nuevo s on s.codigo = l.servicio
  join public.parametro_lab p on p.servicio_id = s.id and p.codigo = l.codigo;
end
$parametros$;
