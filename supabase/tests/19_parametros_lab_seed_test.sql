-- pgTAP — M3-08: parámetros y rangos de ejemplo cargados por supabase/seed.sql.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(12);

select is(
  (select count(*)::int from public.servicio s
   where s.area = 'LAB' and s.activo
     and not exists (select 1 from public.parametro_lab p where p.servicio_id = s.id and p.activo)),
  0,
  'todo servicio activo de Laboratorio tiene parámetros activos'
);

select results_eq(
  $$ select s.codigo, count(p.id)::int from public.servicio s
     join public.parametro_lab p on p.servicio_id = s.id and p.activo
     where s.codigo in ('LAB-BH', 'LAB-GLU', 'LAB-LIP', 'LAB-EMO', 'LAB-COPRO')
     group by s.codigo order by s.codigo $$,
  $$ values ('LAB-BH', 13), ('LAB-COPRO', 5), ('LAB-EMO', 18), ('LAB-GLU', 1), ('LAB-LIP', 5) $$,
  'hematología, química, uroanálisis y coproanálisis traen sus parámetros'
);

select is(
  (select count(*)::int from public.rango_referencia
   where texto is null or texto not like '%Ejemplo demo, no oficial'),
  0,
  'todos los rangos están marcados como ejemplo no oficial'
);

select is(
  (select count(*)::int from public.parametro_lab p
   where p.activo and p.obligatorio and p.tipo in ('NUMERICO', 'OPCION')
     and not exists (select 1 from public.rango_referencia r where r.parametro_id = p.id and r.activo)
     and p.codigo not in ('ABO', 'RH')),
  0,
  'todo parámetro numérico u opción obligatorio tiene rango, salvo grupo y Rh'
);

select is(
  (select count(*)::int from public.parametro_lab p
   join public.servicio s on s.id = p.servicio_id
   where s.codigo = 'LAB-GS' and p.codigo in ('ABO', 'RH')
     and exists (select 1 from public.rango_referencia r where r.parametro_id = p.id)),
  0,
  'grupo sanguíneo y Rh no tienen "valor normal"'
);

-- Rango aplicable con los datos de ejemplo.
create temporary table rango_hgb as
  select p.id from public.parametro_lab p
  join public.servicio s on s.id = p.servicio_id
  where s.codigo = 'LAB-BH' and p.codigo = 'HGB';

select is(
  (select (r.minimo, r.maximo)::text from app.rango_aplicable((select id from rango_hgb), 'F', 30 * 12) r),
  '(12.0000,16.0000)',
  'hemoglobina de una mujer adulta: rango de mujeres'
);

select is(
  (select (r.minimo, r.maximo)::text from app.rango_aplicable((select id from rango_hgb), 'M', 5 * 12) r),
  '(11.0000,14.5000)',
  'hemoglobina de un niño de 5 años: rango de niños, no el de hombres'
);

select is(
  (select count(*)::int from app.rango_aplicable((select id from rango_hgb), 'M', 6)),
  0,
  'un lactante de 6 meses no tiene rango de ejemplo (fuera_rango queda null)'
);

select is(
  (select count(*)::int from app.rango_aplicable(
    (select p.id from public.parametro_lab p join public.servicio s on s.id = p.servicio_id
     where s.codigo = 'LAB-PSA' and p.codigo = 'PSA'), 'F', 40 * 12)),
  0,
  'el PSA de ejemplo solo tiene rango para hombres'
);

select is(
  (select r.valores_normales from app.rango_aplicable(
    (select p.id from public.parametro_lab p join public.servicio s on s.id = p.servicio_id
     where s.codigo = 'LAB-EMO' and p.codigo = 'NIT'), 'F', 40 * 12) r),
  array['Negativo'],
  'nitritos en orina: normal = Negativo'
);

select is(
  (select count(*)::int from public.parametro_lab p
   where p.tipo = 'OPCION' and exists (
     select 1 from public.rango_referencia r, unnest(r.valores_normales) v
     where r.parametro_id = p.id and not (lower(v) = any (select lower(o) from unnest(p.opciones) o)))),
  0,
  'los valores normales de los parámetros de opción son opciones válidas'
);

select is(
  (select count(*)::int from public.rango_referencia r
   join public.parametro_lab p on p.id = r.parametro_id
   where p.tipo = 'NUMERICO'
     and (r.minimo <> round(r.minimo, p.decimales) or r.maximo <> round(r.maximo, p.decimales))),
  0,
  'los límites de los rangos respetan los decimales del parámetro'
);

select * from finish();
rollback;
