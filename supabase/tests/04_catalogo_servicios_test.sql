-- pgTAP — M1-02: catálogo de servicios, permisos de precio y auditoría.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(26);

-- ---------------------------------------------------------------------------
-- Estructura
-- ---------------------------------------------------------------------------
select has_table('public', 'servicio', 'existe servicio');
select columns_are('public', 'servicio',
  array['id', 'codigo', 'nombre', 'area', 'precio', 'tiempo_entrega', 'horas_estimadas', 'activo', 'created_at', 'updated_at'],
  'servicio tiene código, nombre, área, precio, tiempo de entrega, horas estimadas y activo');
select col_type_is('public', 'servicio', 'precio', 'numeric(12,2)', 'el precio es NUMERIC(12,2)');
select fk_ok('public', 'servicio', 'area', 'public', 'area', 'codigo', 'servicio.area referencia area');
select col_is_unique('public', 'servicio', 'codigo', 'el código de servicio es único');
select has_index('public', 'servicio', 'servicio_area_activo_idx', 'índice por área y activo');
select has_trigger('public', 'servicio', 'servicio_auditar', 'servicio está auditado');
select has_trigger('public', 'servicio', 'servicio_solo_admin', 'servicio solo lo escribe el admin');

-- ---------------------------------------------------------------------------
-- Catálogo inicial
-- ---------------------------------------------------------------------------
select results_eq(
  $$ select area from public.servicio group by area order by area $$,
  array['DEN', 'ECO', 'LAB', 'RX'],
  'el catálogo inicial tiene servicios de las 4 áreas'
);
select is(
  (select count(*)::int from public.servicio
   where codigo in ('ECO-ABD', 'ECO-APE', 'ECO-REN', 'ECO-PROS', 'ECO-GIN', 'ECO-TV', 'ECO-TIR',
                    'ECO-PB', 'ECO-HOM', 'ECO-ROD', 'ECO-OBS')),
  11,
  'trae las 11 ecografías del documento'
);
select ok(
  (select bool_and(activo and precio > 0) from public.servicio),
  'todos los servicios iniciales están activos y con precio de ejemplo'
);

-- ---------------------------------------------------------------------------
-- Restricciones
-- ---------------------------------------------------------------------------
select throws_ok(
  $$ insert into public.servicio (codigo, nombre, area, precio, horas_estimadas)
     values ('LAB-NEG', 'Precio negativo', 'LAB', -1, 4) $$,
  '23514', null, 'se rechaza un precio negativo'
);
select throws_ok(
  $$ insert into public.servicio (codigo, nombre, area, precio, tiempo_entrega, horas_estimadas)
     values ('LAB-X', 'Entrega inválida', 'LAB', 1, 'URGENTE', 4) $$,
  '23514', null, 'tiempo_entrega solo admite RUTINA o ESPECIAL'
);
select throws_ok(
  $$ insert into public.servicio (codigo, nombre, area, precio, horas_estimadas)
     values ('ECO-ABD', 'Duplicado', 'ECO', 1, 1) $$,
  '23505', null, 'no se repite el código'
);
select throws_ok(
  $$ insert into public.servicio (codigo, nombre, area, precio, horas_estimadas)
     values ('XYZ-1', 'Área inexistente', 'XYZ', 1, 1) $$,
  '23503', null, 'el área debe existir'
);

-- ---------------------------------------------------------------------------
-- Usuarios de prueba (ficticios)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-b000-000000000001', 'admin.catalogo@ejemplo.test'),
  ('00000000-0000-4000-b000-000000000002', 'recepcion.catalogo@ejemplo.test'),
  ('00000000-0000-4000-b000-000000000003', 'tecnico.catalogo@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area) values
  ('00000000-0000-4000-b000-000000000001', 'Ana Admin Catálogo', 'admin', null),
  ('00000000-0000-4000-b000-000000000002', 'Rita Recepción Catálogo', 'recepcion', null),
  ('00000000-0000-4000-b000-000000000003', 'Tomás Técnico Catálogo', 'tecnico', 'ECO');

-- ---------------------------------------------------------------------------
-- Recepción: lee, pero no cambia precios ni crea servicios
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-b000-000000000002","role":"authenticated"}';

select ok((select count(*) from public.servicio) > 0, 'Recepción ve el catálogo');
select throws_ok(
  $$ update public.servicio set precio = 1.00 where codigo = 'ECO-ABD' $$,
  '42501', 'No tiene permisos para realizar esta operación.',
  'Recepción no puede cambiar un precio (se rechaza)'
);
select throws_ok(
  $$ insert into public.servicio (codigo, nombre, area, precio, horas_estimadas)
     values ('ECO-NUEVO', 'Servicio nuevo', 'ECO', 10, 1) $$,
  '42501', 'No tiene permisos para realizar esta operación.',
  'Recepción no puede crear servicios'
);
select throws_ok(
  $$ delete from public.servicio where codigo = 'ECO-ABD' $$,
  '42501', null, 'nadie borra servicios'
);

-- Técnico: tampoco escribe.
set local request.jwt.claims = '{"sub":"00000000-0000-4000-b000-000000000003","role":"authenticated"}';
select throws_ok(
  $$ update public.servicio set precio = 1.00 where codigo = 'ECO-ABD' $$,
  '42501', null, 'el técnico no puede cambiar un precio'
);

-- ---------------------------------------------------------------------------
-- Admin: cambia el precio y queda auditado (antes y después)
-- ---------------------------------------------------------------------------
set local request.jwt.claims = '{"sub":"00000000-0000-4000-b000-000000000001","role":"authenticated"}';

select lives_ok(
  $$ update public.servicio set precio = 27.50 where codigo = 'ECO-ABD' $$,
  'el admin cambia un precio'
);
select lives_ok(
  $$ insert into public.servicio (codigo, nombre, area, precio, tiempo_entrega, horas_estimadas)
     values ('ECO-MAM', 'Ecografía mamaria', 'ECO', 30, 'RUTINA', 1) $$,
  'el admin crea un servicio'
);
select lives_ok(
  $$ update public.servicio set activo = false where codigo = 'ECO-MAM' $$,
  'el admin desactiva un servicio'
);

reset role;

select results_eq(
  $$ select (a.antes ->> 'precio')::numeric, (a.despues ->> 'precio')::numeric, a.usuario_id
     from public.audit_log a
     join public.servicio s on a.registro_id = s.id::text
     where a.tabla = 'public.servicio' and a.accion = 'UPDATE' and s.codigo = 'ECO-ABD' $$,
  $$ values (25.00::numeric, 27.50::numeric, '00000000-0000-4000-b000-000000000001'::uuid) $$,
  'el cambio de precio queda en audit_log con precio anterior, nuevo y usuario'
);
select is(
  (select precio from public.servicio where codigo = 'ECO-ABD'),
  27.50::numeric(12,2),
  'el precio quedó actualizado'
);

-- anon no ve nada.
set local role anon;
select throws_ok(
  $$ select count(*) from public.servicio $$,
  '42501', null, 'anon no tiene acceso al catálogo'
);
reset role;

select * from finish();
rollback;
