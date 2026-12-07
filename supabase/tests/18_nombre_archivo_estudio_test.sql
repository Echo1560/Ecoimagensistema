-- pgTAP — TITA-199: registrar_archivo_estudio exige que la extensión del nombre
-- original corresponda al tipo del archivo y quita los controles bidireccionales.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(16);

-- ---------------------------------------------------------------------------
-- Datos de prueba (ficticios)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-d000-0000000000c1', 'admin.nombre@ejemplo.test'),
  ('00000000-0000-4000-d000-0000000000c2', 'recepcion.nombre@ejemplo.test');
insert into public.perfil_usuario (id, nombre, rol, area, activo) values
  ('00000000-0000-4000-d000-0000000000c1', 'Admin Nombre Prueba', 'admin', null, true),
  ('00000000-0000-4000-d000-0000000000c2', 'Recepción Nombre Prueba', 'recepcion', null, true);
insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento, telefono, direccion)
values ('PASAPORTE', 'NOMBTEST01', 'Lía', 'Nombre Ficticia', 'F', date '1990-03-03', '0990000012', 'Calle Ficticia 12');

create temp table t_est (id bigint);
grant select, insert on t_est to authenticated;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-d000-0000000000c2","role":"authenticated"}';
insert into t_est select (public.crear_orden(
  (select id from public.paciente where identificacion = 'NOMBTEST01'),
  array[(select min(id) from public.servicio where area = 'ECO' and activo)]
) ->> 'orden_id')::bigint;
reset role;
reset request.jwt.claims;
update t_est set id = (select min(e.id) from public.estudio e where e.orden_id = t_est.id);

-- n: último dígito del uuid del objeto.
create function pg_temp.ruta(p_n int, p_ext text) returns text language sql as $$
  select (select id from t_est) || '/11111111-1111-4111-8111-11111111111' || p_n || '.' || p_ext
$$;
create function pg_temp.registrar(p_n int, p_ext text, p_nombre text) returns text language sql as $$
  select public.registrar_archivo_estudio((select id from t_est), pg_temp.ruta(p_n, p_ext), p_nombre) ->> 'nombre_original'
$$;
-- hint del error, o NULL si se registró.
create function pg_temp.hint_de(p_nombre text) returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.registrar(1, 'pdf', p_nombre);
  return null;
exception when others then
  get stacked diagnostics v = pg_exception_hint;
  return sqlstate || ' ' || v;
end;
$$;

insert into storage.objects (bucket_id, name, owner_id, metadata)
select 'estudios', pg_temp.ruta(n, ext), '00000000-0000-4000-d000-0000000000c1',
       jsonb_build_object('mimetype', mime, 'size', 1024)
from (values (1, 'pdf', 'application/pdf'), (2, 'jpg', 'image/jpeg'), (3, 'png', 'image/png'),
             (4, 'pdf', 'application/pdf'), (5, 'pdf', 'application/pdf')) as o (n, ext, mime);

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-d000-0000000000c1","role":"authenticated"}';

-- ---------------------------------------------------------------------------
-- Se rechazan (objeto PDF)
-- ---------------------------------------------------------------------------
select is(pg_temp.hint_de('resultado.exe'), '22023 DATO_INVALIDO', 'un PDF no se registra como .exe');
select is(pg_temp.hint_de('resultado.html'), '22023 DATO_INVALIDO', 'ni como .html');
select is(pg_temp.hint_de('resultado.pdf.exe'), '22023 DATO_INVALIDO', 'ni con doble extensión .pdf.exe');
select is(pg_temp.hint_de('resultado'), '22023 DATO_INVALIDO', 'ni sin extensión');
select is(pg_temp.hint_de('resultado.png'), '22023 DATO_INVALIDO', 'ni con la extensión de otro tipo permitido');
select is(pg_temp.hint_de('resultado.pdf.'), '22023 DATO_INVALIDO', 'ni con punto final');
select is(pg_temp.hint_de(E'resultado.exe\n.pdf\n.exe'), '22023 DATO_INVALIDO', 'un salto de línea no evita la regla');
select is(pg_temp.hint_de(U&'resultado\202Efdp.exe'), '22023 DATO_INVALIDO',
  'un .exe disfrazado de .pdf con U+202E se rechaza');
select is(pg_temp.hint_de(U&'\202E\2066'), '22023 DATO_INVALIDO', 'un nombre solo con controles bidireccionales es vacío');
select is(pg_temp.hint_de(null), '22023 DATO_INVALIDO', 'un nombre NULL se rechaza');
select is((select count(*)::int from public.archivo_estudio where estudio_id = (select id from t_est)), 0,
  'ningún rechazo deja fila');

-- ---------------------------------------------------------------------------
-- Se aceptan
-- ---------------------------------------------------------------------------
select is(pg_temp.registrar(1, 'pdf', 'Informe señal.PDF'), 'Informe señal.PDF', 'PDF con ñ y extensión en mayúsculas');
select is(pg_temp.registrar(2, 'jpg', 'foto.jpeg'), 'foto.jpeg', 'un objeto .jpg se registra como .jpeg');
select is(pg_temp.registrar(3, 'png', 'placa.png'), 'placa.png', 'PNG');
select is(
  pg_temp.registrar(4, 'pdf', U&'a\202A\202B\202C\202D\202Eb\2066\2067\2068\2069c.pdf'), 'abc.pdf',
  'se quitan U+202A–U+202E y U+2066–U+2069'
);
select is(pg_temp.registrar(5, 'pdf', E'  Informe\teco.pdf\n'), 'Informe eco.pdf',
  'los demás caracteres de control pasan a espacio, como antes');

reset role;
reset request.jwt.claims;
select * from finish();
rollback;
