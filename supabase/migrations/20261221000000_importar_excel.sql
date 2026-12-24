-- =============================================================================
-- TITA-249 — Importar desde Excel (recomendación #11).
--   * public.importar_excel(tipo, filas, aplicar, archivo): una sola RPC
--     (admin y dueño) para tres tipos de archivo:
--       SERVICIOS      área, nombre, precio, tiempo de entrega, activo
--                      (+ código y horas estimadas opcionales).
--       INSUMOS        nombre, categoría, unidad, área, stock mínimo, caduca,
--                      activo (+ código opcional).
--       STOCK_INICIAL  insumo, lote, caducidad, cantidad, costo unitario y
--                      proveedor (opcional). Entra al kardex como
--                      INVENTARIO_INICIAL.
--     El navegador lee el .xlsx y manda las filas como JSON (texto).
--   * Vista previa = la misma RPC con aplicar = false: ejecuta TODO (mismas
--     reglas, mismos triggers) dentro de un bloque que se deshace al final, y
--     devuelve fila por fila NUEVA | ACTUALIZADA | SIN_CAMBIOS | ERROR.
--   * Aplicar es todo o nada: si una fila tiene error no se guarda nada
--     (IMPORTACION_CON_ERRORES) y el detalle señala las filas.
--   * Re-importar no duplica: servicios por (área, nombre), insumos por
--     (nombre, área) sin distinguir mayúsculas; un lote que ya tiene su
--     inventario inicial con la misma cantidad queda SIN_CAMBIOS.
--   * public.importacion: una fila por importación aplicada (auditada).
--   * lote.proveedor_id pasa a opcional: el stock inicial puede no tener
--     proveedor conocido.
-- Reversión: supabase/rollbacks/20261221000000_importar_excel.down.sql
-- =============================================================================

-- 1. Kardex: nuevo tipo INVENTARIO_INICIAL
alter table public.movimiento_inventario
  drop constraint movimiento_inventario_tipo_valido,
  add constraint movimiento_inventario_tipo_valido check (
    tipo in ('ENTRADA', 'CONSUMO', 'REVERSION', 'MERMA', 'AJUSTE', 'SALIDA_MANUAL', 'INVENTARIO_INICIAL')),
  drop constraint movimiento_inventario_signo,
  add constraint movimiento_inventario_signo check (
    (tipo in ('ENTRADA', 'REVERSION', 'INVENTARIO_INICIAL') and cantidad > 0)
    or (tipo in ('CONSUMO', 'MERMA', 'SALIDA_MANUAL') and cantidad < 0)
    or (tipo = 'AJUSTE' and cantidad <> 0)
  );
comment on column public.movimiento_inventario.cantidad is 'Con signo: positiva en ENTRADA, REVERSION e INVENTARIO_INICIAL; negativa en CONSUMO, MERMA y SALIDA_MANUAL; cualquiera distinta de 0 en AJUSTE.';
comment on column public.movimiento_inventario.tipo is 'ENTRADA (compra, con proveedor) | CONSUMO | REVERSION | MERMA | AJUSTE | SALIDA_MANUAL | INVENTARIO_INICIAL (carga inicial desde Excel, TITA-249).';

alter table public.lote alter column proveedor_id drop not null;
comment on column public.lote.proveedor_id is 'Proveedor del primer ingreso. NULL si el lote nació del inventario inicial sin proveedor. El proveedor de cada ingreso queda en movimiento_inventario.';

-- 2. Registro de importaciones
create table public.importacion (
  id           bigint generated always as identity primary key,
  tipo         text not null
               constraint importacion_tipo_valido check (tipo in ('SERVICIOS', 'INSUMOS', 'STOCK_INICIAL')),
  archivo      text
               constraint importacion_archivo_valido check (btrim(archivo) <> '' and length(archivo) <= 200),
  filas        integer not null default 0 constraint importacion_filas_no_negativas check (filas >= 0),
  nuevas       integer not null default 0 constraint importacion_nuevas_no_negativas check (nuevas >= 0),
  actualizadas integer not null default 0 constraint importacion_actualizadas_no_negativas check (actualizadas >= 0),
  sin_cambios  integer not null default 0 constraint importacion_sin_cambios_no_negativas check (sin_cambios >= 0),
  usuario_id   uuid references auth.users (id) on delete restrict,
  created_at   timestamptz not null default now()
);
comment on table public.importacion is 'Importaciones desde Excel aplicadas (TITA-249): tipo, archivo y resumen. Cada fila creada o cambiada queda además en audit_log. Solo la escribe public.importar_excel.';
comment on column public.importacion.archivo is 'Nombre del archivo subido (informativo).';
comment on column public.importacion.usuario_id is 'Quién aplicó la importación (app.actor_actual()).';

create index importacion_created_at_idx on public.importacion (created_at desc);
create index importacion_usuario_idx on public.importacion (usuario_id) where usuario_id is not null;

revoke all on public.importacion from anon, authenticated;
grant select on public.importacion to authenticated;
revoke all on sequence public.importacion_id_seq from anon, authenticated;
grant usage on sequence public.importacion_id_seq to authenticated;
alter table public.importacion enable row level security;
create policy importacion_select_admin on public.importacion
  for select to authenticated using ((select app.es_admin()));

select app.habilitar_auditoria('public.importacion');

-- 3. Lectura de celdas (texto que manda el navegador)
create function app.imp_txt(p_fila jsonb, p_clave text)
returns text language sql immutable set search_path = ''
as $$ select nullif(btrim(regexp_replace(left(p_fila ->> p_clave, 500), '\s+', ' ', 'g')), '') $$;
comment on function app.imp_txt(jsonb, text) is 'Importación: texto de una celda (tope de 500 caracteres) sin espacios de más; NULL si está vacía.';

create function app.imp_numero(p_txt text)
returns numeric language plpgsql immutable set search_path = ''
as $$
declare
  v text := replace(replace(p_txt, ' ', ''), '$', '');
begin
  if v is null or v = '' then return null; end if;
  if v ~ '^\d+,\d+$' then v := replace(v, ',', '.'); end if;
  if v !~ '^\d{1,12}(\.\d{1,12})?$' then return null; end if;
  return v::numeric;
end;
$$;
comment on function app.imp_numero(text) is 'Importación: número no negativo (acepta coma decimal y $). NULL si vacío o no es número.';

create function app.imp_si_no(p_txt text)
returns boolean language sql immutable set search_path = ''
as $$
  select case upper(translate(btrim(p_txt), 'íÍ', 'iI'))
    when 'SI' then true when 'S' then true when 'TRUE' then true when 'VERDADERO' then true when '1' then true
    when 'NO' then false when 'N' then false when 'FALSE' then false when 'FALSO' then false when '0' then false
  end
$$;
comment on function app.imp_si_no(text) is 'Importación: SÍ/NO (también S/N, TRUE/FALSE, VERDADERO/FALSO, 1/0). NULL si vacío o no se entiende.';

create function app.imp_fecha(p_txt text)
returns date language plpgsql immutable set search_path = ''
as $$
declare v date;
begin
  if p_txt ~ '^\d{4}-\d{2}-\d{2}$' then
    v := to_date(p_txt, 'YYYY-MM-DD');
    if to_char(v, 'YYYY-MM-DD') = p_txt then return v; end if;
  elsif p_txt ~ '^\d{1,2}/\d{1,2}/\d{4}$' then
    v := to_date(p_txt, 'DD/MM/YYYY');
    if to_char(v, 'FMDD/FMMM/YYYY') = regexp_replace(p_txt, '(^|/)0', '\1', 'g') then return v; end if;
  end if;
  return null;
exception when others then
  return null;
end;
$$;
comment on function app.imp_fecha(text) is 'Importación: fecha AAAA-MM-DD o DD/MM/AAAA. NULL si vacía o no existe (p. ej. 31/02).';

create function app.imp_clave_texto(p_txt text)
returns text language sql immutable set search_path = ''
as $$ select upper(regexp_replace(translate(btrim(p_txt), 'áéíóúÁÉÍÓÚñÑ', 'aeiouAEIOUnN'), '[\s-]+', '_', 'g')) $$;
comment on function app.imp_clave_texto(text) is 'Importación: normaliza un valor de lista (sin tildes, MAYÚSCULAS, espacios → _).';

create function app.imp_fila(p_fila jsonb, p_ordinal bigint)
returns integer language sql immutable set search_path = ''
as $$
  select case when p_fila ->> 'fila' ~ '^\d{1,7}$' then (p_fila ->> 'fila')::integer
              else (p_ordinal + 1)::integer end
$$;
comment on function app.imp_fila(jsonb, bigint) is 'Importación: número de fila de Excel (campo "fila"; si falta, el orden + 1 por el encabezado).';

create function app.imp_resultado(p_fila integer, p_estado text, p_descripcion text, p_errores text[])
returns jsonb language sql immutable set search_path = ''
as $$
  select jsonb_build_object(
    'fila', p_fila,
    'estado', case when cardinality(p_errores) > 0 then 'ERROR' else p_estado end,
    'descripcion', p_descripcion,
    'errores', to_jsonb(coalesce(p_errores, '{}'::text[])))
$$;

create function app.imp_area(p_txt text)
returns text language sql stable set search_path = ''
as $$
  select a.codigo from public.area a
  where upper(a.codigo) = upper(btrim(p_txt))
     or app.imp_clave_texto(a.nombre) = app.imp_clave_texto(p_txt)
  order by (upper(a.codigo) = upper(btrim(p_txt))) desc
  limit 1
$$;

revoke execute on function app.imp_txt(jsonb, text), app.imp_numero(text), app.imp_si_no(text),
  app.imp_fecha(text), app.imp_clave_texto(text), app.imp_fila(jsonb, bigint),
  app.imp_resultado(integer, text, text, text[]), app.imp_area(text) from public, anon, authenticated;

-- 4. Servicios y precios
create function app.importar_servicios(p_filas jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  r record;
  v_out jsonb := '[]'::jsonb;
  v_vistos jsonb := '{}'::jsonb;
  v_err text[];
  v_fila integer;
  v_area_t text; v_area text;
  v_nombre text;
  v_precio_t text; v_precio numeric;
  v_tiempo_t text; v_tiempo text;
  v_horas_t text; v_horas numeric;
  v_activo_t text; v_activo boolean;
  v_codigo text;
  v_clave text;
  v_desc text;
  v_estado text;
  v_serv public.servicio;
  v_n integer;
  v_id bigint;
begin
  for r in select e.value as f, e.ordinality as o from jsonb_array_elements(p_filas) with ordinality e loop
    v_err := '{}';
    v_estado := null;
    v_serv := null;
    v_fila := app.imp_fila(r.f, r.o);
    if jsonb_typeof(r.f) <> 'object' then
      v_out := v_out || jsonb_build_array(app.imp_resultado(v_fila, null, null, array['La fila no tiene el formato esperado.']));
      continue;
    end if;

    v_area_t := app.imp_txt(r.f, 'area');
    v_area := app.imp_area(v_area_t);
    v_nombre := app.imp_txt(r.f, 'nombre');
    v_precio_t := app.imp_txt(r.f, 'precio');
    v_precio := app.imp_numero(v_precio_t);
    v_tiempo_t := app.imp_txt(r.f, 'tiempo_entrega');
    v_tiempo := app.imp_clave_texto(v_tiempo_t);
    v_horas_t := app.imp_txt(r.f, 'horas_estimadas');
    v_horas := app.imp_numero(v_horas_t);
    v_activo_t := app.imp_txt(r.f, 'activo');
    v_activo := app.imp_si_no(v_activo_t);
    v_codigo := upper(app.imp_txt(r.f, 'codigo'));
    v_desc := concat_ws(' · ', coalesce(v_area, v_area_t), v_nombre);

    if v_area_t is null then
      v_err := array_append(v_err, 'Falta el área (LAB, ECO, RX o DEN).');
    elsif v_area is null then
      v_err := v_err || format('El área «%s» no existe (use LAB, ECO, RX o DEN).', v_area_t);
    end if;
    if v_nombre is null then
      v_err := array_append(v_err, 'Falta el nombre del servicio.');
    elsif length(v_nombre) > 120 then
      v_err := array_append(v_err, 'El nombre tiene más de 120 caracteres.');
    end if;
    if v_precio_t is null then
      v_err := array_append(v_err, 'Falta el precio.');
    elsif v_precio is null or v_precio <> round(v_precio, 2) or v_precio >= 10000000000 then
      v_err := v_err || format('El precio «%s» no es válido (número ≥ 0 con hasta 2 decimales).', v_precio_t);
    end if;
    if v_tiempo_t is not null and v_tiempo not in ('RUTINA', 'ESPECIAL') then
      v_err := v_err || format('El tiempo de entrega «%s» no es válido (RUTINA o ESPECIAL).', v_tiempo_t);
    end if;
    if v_horas_t is not null and (v_horas is null or v_horas <> trunc(v_horas) or v_horas not between 1 and 720) then
      v_err := v_err || format('Las horas estimadas «%s» no son válidas (entero de 1 a 720).', v_horas_t);
    end if;
    if v_activo_t is not null and v_activo is null then
      v_err := v_err || format('Activo «%s» no es válido (SÍ o NO).', v_activo_t);
    end if;
    if v_codigo is not null and (v_codigo !~ '^[A-Z0-9]+(-[A-Z0-9]+)*$' or length(v_codigo) > 30) then
      v_err := v_err || format('El código «%s» no es válido (MAYÚSCULAS, números y guiones; hasta 30).', v_codigo);
    end if;

    if v_area is not null and v_nombre is not null then
      v_clave := v_area || '|' || lower(v_nombre);
      if v_vistos ? v_clave then
        v_err := v_err || format('El servicio está repetido en el archivo (fila %s).', v_vistos ->> v_clave);
      else
        v_vistos := v_vistos || jsonb_build_object(v_clave, v_fila);
      end if;
    end if;

    if cardinality(v_err) = 0 then
      begin
        select count(*) into v_n from public.servicio s
        where s.area = v_area and lower(s.nombre) = lower(v_nombre);
        if v_n > 1 then
          raise exception using errcode = 'P0001', message = 'Hay más de un servicio con ese nombre en el área; corríjalo en Catálogo.';
        end if;

        select s.* into v_serv from public.servicio s
        where s.area = v_area and lower(s.nombre) = lower(v_nombre)
        for update;

        if v_serv.id is not null then
          if v_codigo is not null and v_codigo <> v_serv.codigo then
            raise exception using errcode = 'P0001',
              message = format('El servicio ya existe con el código %s; deje el código vacío o use ese.', v_serv.codigo);
          end if;
          v_id := null;
          update public.servicio s
             set precio = v_precio,
                 tiempo_entrega = coalesce(v_tiempo, s.tiempo_entrega),
                 horas_estimadas = coalesce(v_horas::integer, s.horas_estimadas),
                 activo = coalesce(v_activo, s.activo)
           where s.id = v_serv.id
             and (s.precio, s.tiempo_entrega, s.horas_estimadas, s.activo)
                 is distinct from (v_precio, coalesce(v_tiempo, s.tiempo_entrega),
                                   coalesce(v_horas::integer, s.horas_estimadas), coalesce(v_activo, s.activo))
          returning s.id into v_id;
          v_estado := case when v_id is null then 'SIN_CAMBIOS' else 'ACTUALIZADA' end;
          v_desc := v_serv.codigo || ' · ' || v_nombre;
        else
          if v_codigo is not null then
            if exists (select 1 from public.servicio s where s.codigo = v_codigo) then
              raise exception using errcode = 'P0001', message = format('El código %s ya es de otro servicio.', v_codigo);
            end if;
          else
            select coalesce(max(substring(s.codigo from '^' || v_area || '-(\d{1,6})$')::integer), 0) + 1 into v_n
            from public.servicio s where s.area = v_area;
            loop
              v_codigo := v_area || '-' || lpad(v_n::text, 3, '0');
              exit when not exists (select 1 from public.servicio s where s.codigo = v_codigo);
              v_n := v_n + 1;
            end loop;
          end if;
          if v_horas is null then
            select coalesce(mode() within group (order by s.horas_estimadas), 24) into v_horas
            from public.servicio s where s.area = v_area;
          end if;
          insert into public.servicio (codigo, nombre, area, precio, tiempo_entrega, horas_estimadas, activo)
          values (v_codigo, v_nombre, v_area, v_precio, coalesce(v_tiempo, 'RUTINA'), v_horas::integer, coalesce(v_activo, true));
          v_estado := 'NUEVA';
          v_desc := v_codigo || ' · ' || v_nombre;
        end if;
      exception when others then
        v_err := v_err || sqlerrm;
      end;
    end if;

    v_out := v_out || jsonb_build_array(app.imp_resultado(v_fila, v_estado, v_desc, v_err));
  end loop;
  return v_out;
end;
$$;
comment on function app.importar_servicios(jsonb) is 'Importación de servicios (la llama public.importar_excel): por (área, nombre) sin distinguir mayúsculas, actualiza o crea. El código existente no cambia; uno nuevo se genera (<ÁREA>-001) si viene vacío.';
revoke execute on function app.importar_servicios(jsonb) from public, anon, authenticated;

-- 5. Insumos
create function app.importar_insumos(p_filas jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  r record;
  v_out jsonb := '[]'::jsonb;
  v_vistos jsonb := '{}'::jsonb;
  v_err text[];
  v_fila integer;
  v_nombre text;
  v_cat_t text; v_cat text;
  v_unidad text;
  v_area_t text; v_area text;
  v_min_t text; v_min numeric;
  v_cad_t text; v_cad boolean;
  v_activo_t text; v_activo boolean;
  v_codigo text;
  v_clave text;
  v_desc text;
  v_estado text;
  v_ins public.insumo;
  v_n integer;
  v_id bigint;
begin
  for r in select e.value as f, e.ordinality as o from jsonb_array_elements(p_filas) with ordinality e loop
    v_err := '{}';
    v_estado := null;
    v_ins := null;
    v_fila := app.imp_fila(r.f, r.o);
    if jsonb_typeof(r.f) <> 'object' then
      v_out := v_out || jsonb_build_array(app.imp_resultado(v_fila, null, null, array['La fila no tiene el formato esperado.']));
      continue;
    end if;

    v_nombre := app.imp_txt(r.f, 'nombre');
    v_cat_t := app.imp_txt(r.f, 'categoria');
    v_cat := app.imp_clave_texto(v_cat_t);
    v_unidad := app.imp_txt(r.f, 'unidad');
    v_area_t := app.imp_txt(r.f, 'area');
    v_area := app.imp_area(v_area_t);
    v_min_t := app.imp_txt(r.f, 'stock_minimo');
    v_min := app.imp_numero(v_min_t);
    v_cad_t := app.imp_txt(r.f, 'caduca');
    v_cad := app.imp_si_no(v_cad_t);
    v_activo_t := app.imp_txt(r.f, 'activo');
    v_activo := app.imp_si_no(v_activo_t);
    v_codigo := upper(app.imp_txt(r.f, 'codigo'));
    v_desc := concat_ws(' · ', v_nombre, coalesce(v_area, v_area_t));

    if v_nombre is null then
      v_err := array_append(v_err, 'Falta el nombre del insumo.');
    elsif length(v_nombre) > 120 then
      v_err := array_append(v_err, 'El nombre tiene más de 120 caracteres.');
    end if;
    if v_cat_t is not null and v_cat not in ('REACTIVO', 'RADIOLOGIA', 'ASEO_GENERAL') then
      v_err := v_err || format('La categoría «%s» no es válida (REACTIVO, RADIOLOGIA o ASEO_GENERAL).', v_cat_t);
    end if;
    if v_unidad is not null and length(v_unidad) > 20 then
      v_err := array_append(v_err, 'La unidad tiene más de 20 caracteres.');
    end if;
    if v_area_t is not null and v_area is null then
      v_err := v_err || format('El área «%s» no existe (use LAB, ECO, RX, DEN o déjela vacía).', v_area_t);
    end if;
    if v_min_t is not null and (v_min is null or v_min <> round(v_min, 3) or v_min >= 1000000000) then
      v_err := v_err || format('El stock mínimo «%s» no es válido (número ≥ 0 con hasta 3 decimales).', v_min_t);
    end if;
    if v_cad_t is not null and v_cad is null then
      v_err := v_err || format('Caduca «%s» no es válido (SÍ o NO).', v_cad_t);
    end if;
    if v_activo_t is not null and v_activo is null then
      v_err := v_err || format('Activo «%s» no es válido (SÍ o NO).', v_activo_t);
    end if;
    if v_codigo is not null and (v_codigo !~ '^[A-Z0-9]+(-[A-Z0-9]+)*$' or length(v_codigo) > 30) then
      v_err := v_err || format('El código «%s» no es válido (MAYÚSCULAS, números y guiones; hasta 30).', v_codigo);
    end if;

    if v_nombre is not null and (v_area_t is null or v_area is not null) then
      v_clave := lower(v_nombre) || '|' || coalesce(v_area, '');
      if v_vistos ? v_clave then
        v_err := v_err || format('El insumo está repetido en el archivo (fila %s).', v_vistos ->> v_clave);
      else
        v_vistos := v_vistos || jsonb_build_object(v_clave, v_fila);
      end if;
    end if;

    if cardinality(v_err) = 0 then
      begin
        select count(*) into v_n from public.insumo i
        where lower(i.nombre) = lower(v_nombre) and i.area is not distinct from v_area;
        if v_n > 1 then
          raise exception using errcode = 'P0001', message = 'Hay más de un insumo con ese nombre y área; corríjalo en Inventario.';
        end if;

        select i.* into v_ins from public.insumo i
        where lower(i.nombre) = lower(v_nombre) and i.area is not distinct from v_area
        for update;

        if v_ins.id is not null then
          if v_codigo is not null and v_codigo <> v_ins.codigo then
            raise exception using errcode = 'P0001',
              message = format('El insumo ya existe con el código %s; deje el código vacío o use ese.', v_ins.codigo);
          end if;
          if v_cad is not null and v_cad <> v_ins.controla_caducidad
             and exists (select 1 from public.lote l where l.insumo_id = v_ins.id) then
            raise exception using errcode = 'P0001',
              message = 'No se puede cambiar si el insumo caduca porque ya tiene lotes registrados.';
          end if;
          v_id := null;
          update public.insumo i
             set categoria = coalesce(v_cat, i.categoria),
                 unidad = coalesce(v_unidad, i.unidad),
                 stock_minimo = coalesce(v_min, i.stock_minimo),
                 controla_caducidad = coalesce(v_cad, i.controla_caducidad),
                 activo = coalesce(v_activo, i.activo)
           where i.id = v_ins.id
             and (i.categoria, i.unidad, i.stock_minimo, i.controla_caducidad, i.activo)
                 is distinct from (coalesce(v_cat, i.categoria), coalesce(v_unidad, i.unidad),
                                   coalesce(v_min, i.stock_minimo), coalesce(v_cad, i.controla_caducidad),
                                   coalesce(v_activo, i.activo))
          returning i.id into v_id;
          v_estado := case when v_id is null then 'SIN_CAMBIOS' else 'ACTUALIZADA' end;
          v_desc := v_ins.codigo || ' · ' || v_nombre;
        else
          if v_cat is null then
            raise exception using errcode = 'P0001', message = 'Falta la categoría (REACTIVO, RADIOLOGIA o ASEO_GENERAL).';
          end if;
          if v_unidad is null then
            raise exception using errcode = 'P0001', message = 'Falta la unidad (p. ej. prueba, mL, caja).';
          end if;
          if v_codigo is not null then
            if exists (select 1 from public.insumo i where i.codigo = v_codigo) then
              raise exception using errcode = 'P0001', message = format('El código %s ya es de otro insumo.', v_codigo);
            end if;
          else
            select coalesce(max(substring(i.codigo from '^INS-(\d{1,6})$')::integer), 0) + 1 into v_n
            from public.insumo i;
            loop
              v_codigo := 'INS-' || lpad(v_n::text, 4, '0');
              exit when not exists (select 1 from public.insumo i where i.codigo = v_codigo);
              v_n := v_n + 1;
            end loop;
          end if;
          insert into public.insumo (codigo, nombre, categoria, unidad, area, stock_minimo, controla_caducidad, activo)
          values (v_codigo, v_nombre, v_cat, v_unidad, v_area, coalesce(v_min, 0), coalesce(v_cad, true), coalesce(v_activo, true));
          v_estado := 'NUEVA';
          v_desc := v_codigo || ' · ' || v_nombre;
        end if;
      exception when others then
        v_err := v_err || sqlerrm;
      end;
    end if;

    v_out := v_out || jsonb_build_array(app.imp_resultado(v_fila, v_estado, v_desc, v_err));
  end loop;
  return v_out;
end;
$$;
comment on function app.importar_insumos(jsonb) is 'Importación de insumos (la llama public.importar_excel): por (nombre, área) sin distinguir mayúsculas, actualiza o crea. Código nuevo INS-0001 si viene vacío. No cambia "caduca" si el insumo ya tiene lotes.';
revoke execute on function app.importar_insumos(jsonb) from public, anon, authenticated;

-- 6. Stock inicial por lote
create function app.importar_stock_inicial(p_filas jsonb, p_importacion_id bigint)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  r record;
  v_out jsonb := '[]'::jsonb;
  v_vistos jsonb := '{}'::jsonb;
  v_costos jsonb := '{}'::jsonb;
  v_err text[];
  v_fila integer;
  v_ins_t text;
  v_ins public.insumo;
  v_n integer;
  v_lote_t text; v_numero text;
  v_cad_t text; v_cad date;
  v_cant_t text; v_cant numeric;
  v_costo_t text; v_costo numeric;
  v_prov_t text; v_prov bigint;
  v_clave text;
  v_desc text;
  v_estado text;
  v_lote public.lote;
  v_inicial numeric;
  v_motivo text := format('Inventario inicial (importación %s)', p_importacion_id);
begin
  for r in select e.value as f, e.ordinality as o from jsonb_array_elements(p_filas) with ordinality e loop
    v_err := '{}';
    v_estado := null;
    v_ins := null;
    v_prov := null;
    v_fila := app.imp_fila(r.f, r.o);
    if jsonb_typeof(r.f) <> 'object' then
      v_out := v_out || jsonb_build_array(app.imp_resultado(v_fila, null, null, array['La fila no tiene el formato esperado.']));
      continue;
    end if;

    v_ins_t := app.imp_txt(r.f, 'insumo');
    v_lote_t := app.imp_txt(r.f, 'lote');
    v_numero := v_lote_t;
    v_cad_t := app.imp_txt(r.f, 'caducidad');
    v_cad := app.imp_fecha(v_cad_t);
    v_cant_t := app.imp_txt(r.f, 'cantidad');
    v_cant := app.imp_numero(v_cant_t);
    v_costo_t := app.imp_txt(r.f, 'costo_unitario');
    v_costo := app.imp_numero(v_costo_t);
    v_prov_t := app.imp_txt(r.f, 'proveedor');
    v_desc := concat_ws(' · ', v_ins_t, v_lote_t);

    if v_ins_t is null then
      v_err := array_append(v_err, 'Falta el insumo (código o nombre).');
    else
      select i.* into v_ins from public.insumo i where i.codigo = upper(v_ins_t);
      if v_ins.id is null then
        select count(*) into v_n from public.insumo i where lower(i.nombre) = lower(v_ins_t);
        if v_n > 1 then
          v_err := v_err || format('Hay más de un insumo llamado «%s»; use su código.', v_ins_t);
        elsif v_n = 1 then
          select i.* into v_ins from public.insumo i where lower(i.nombre) = lower(v_ins_t);
        else
          v_err := v_err || format('El insumo «%s» no existe; impórtelo primero en «Insumos».', v_ins_t);
        end if;
      end if;
      if v_ins.id is not null and not v_ins.activo then
        v_err := v_err || format('El insumo %s está desactivado.', v_ins.codigo);
      end if;
    end if;

    if v_cant_t is null then
      v_err := array_append(v_err, 'Falta la cantidad.');
    elsif not app.cantidad_valida(v_cant) then
      v_err := v_err || format('La cantidad «%s» no es válida (mayor que 0, con hasta 3 decimales).', v_cant_t);
    end if;
    if v_costo_t is not null and (v_costo is null or v_costo <= 0 or v_costo <> round(v_costo, 4) or v_costo >= 100000000) then
      v_err := v_err || format('El costo unitario «%s» no es válido (mayor que 0, con hasta 4 decimales).', v_costo_t);
    end if;
    if v_cad_t is not null and v_cad is null then
      v_err := v_err || format('La caducidad «%s» no es una fecha válida (AAAA-MM-DD o DD/MM/AAAA).', v_cad_t);
    end if;
    if v_prov_t is not null then
      select p.id into v_prov from public.proveedor p
      where p.activo and (lower(btrim(p.nombre)) = lower(v_prov_t) or p.ruc = v_prov_t)
      order by (p.ruc = v_prov_t) desc nulls last
      limit 1;
      if v_prov is null then
        v_err := v_err || format('El proveedor «%s» no existe o está desactivado; créelo en Proveedores o deje la celda vacía.', v_prov_t);
      end if;
    end if;

    if v_ins.id is not null then
      v_desc := concat_ws(' · ', v_ins.codigo || ' ' || v_ins.nombre, v_lote_t);
      if v_ins.controla_caducidad then
        if v_numero is null then
          v_err := array_append(v_err, 'Falta el número de lote (el insumo caduca).');
        elsif length(v_numero) > 40 or upper(v_numero) = 'GENERICO' then
          v_err := array_append(v_err, 'El número de lote no es válido (hasta 40 caracteres).');
        end if;
        if v_cad_t is null then
          v_err := array_append(v_err, 'Falta la fecha de caducidad (el insumo caduca).');
        elsif v_cad is not null and v_cad <= app.hoy() then
          v_err := v_err || format('El lote está vencido (%s); no se puede ingresar.', to_char(v_cad, 'DD/MM/YYYY'));
        end if;
      else
        if v_numero is not null or v_cad_t is not null then
          v_err := array_append(v_err, 'Este insumo no caduca: deje vacíos el lote y la caducidad.');
        end if;
        v_numero := 'GENERICO';
      end if;

      v_clave := v_ins.id || '|' || coalesce(v_numero, '');
      if v_vistos ? v_clave then
        v_err := v_err || format('El lote está repetido en el archivo (fila %s).', v_vistos ->> v_clave);
      else
        v_vistos := v_vistos || jsonb_build_object(v_clave, v_fila);
      end if;
      if v_costo is not null then
        if v_costos ? v_ins.id::text and (v_costos ->> v_ins.id::text)::numeric <> v_costo then
          v_err := array_append(v_err, 'El costo unitario no coincide con el de otra fila del mismo insumo.');
        else
          v_costos := v_costos || jsonb_build_object(v_ins.id::text, v_costo);
        end if;
      end if;
    end if;

    if cardinality(v_err) = 0 then
      begin
        v_lote := null;
        select l.* into v_lote from public.lote l
        where l.insumo_id = v_ins.id and l.numero_lote = v_numero
        for update;

        if v_lote.id is not null then
          select sum(m.cantidad) filter (where m.tipo = 'INVENTARIO_INICIAL') into v_inicial
          from public.movimiento_inventario m where m.lote_id = v_lote.id;
          if v_inicial is null then
            raise exception using errcode = 'P0001',
              message = 'El lote ya existe en el inventario (por compras). El inventario inicial solo registra lotes nuevos; use un ajuste.';
          end if;
          if v_inicial <> v_cant then
            raise exception using errcode = 'P0001',
              message = format('El lote ya tiene inventario inicial de %s; para cambiarlo use un ajuste en Inventario.', trim_scale(v_inicial));
          end if;
          if v_ins.controla_caducidad and v_lote.fecha_caducidad is distinct from v_cad then
            raise exception using errcode = 'P0001',
              message = format('El lote ya está registrado con otra caducidad (%s).', to_char(v_lote.fecha_caducidad, 'DD/MM/YYYY'));
          end if;
          v_estado := 'SIN_CAMBIOS';
        else
          insert into public.lote (insumo_id, numero_lote, fecha_caducidad, generico, proveedor_id)
          values (v_ins.id, v_numero, case when v_ins.controla_caducidad then v_cad end,
                  not v_ins.controla_caducidad, v_prov)
          returning * into v_lote;
          insert into public.movimiento_inventario (lote_id, insumo_id, tipo, cantidad, saldo_lote, motivo)
          values (v_lote.id, v_ins.id, 'INVENTARIO_INICIAL', v_cant, 0, v_motivo);
          v_estado := 'NUEVA';
        end if;

        if v_costo is not null and app.costo_insumo_vigente(v_ins.id, app.hoy()) is distinct from v_costo then
          insert into public.costo_insumo (insumo_id, costo_unitario, vigente_desde, nota, created_by)
          values (v_ins.id, v_costo, app.hoy(), v_motivo, app.actor_actual());
          if v_estado = 'SIN_CAMBIOS' then v_estado := 'ACTUALIZADA'; end if;
        end if;
      exception when others then
        v_err := v_err || sqlerrm;
      end;
    end if;

    v_out := v_out || jsonb_build_array(app.imp_resultado(v_fila, v_estado, v_desc, v_err));
  end loop;
  return v_out;
end;
$$;
comment on function app.importar_stock_inicial(jsonb, bigint) is 'Importación de stock inicial (la llama public.importar_excel): crea el lote y su movimiento INVENTARIO_INICIAL; mismas reglas que ingresar_lote. Re-importar el mismo lote y cantidad: SIN_CAMBIOS. Registra el costo unitario si cambia.';
revoke execute on function app.importar_stock_inicial(jsonb, bigint) from public, anon, authenticated;

-- 7. RPC pública
create function public.importar_excel(
  p_tipo    text,
  p_filas   jsonb,
  p_aplicar boolean default false,
  p_archivo text default null
)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_tipo text := upper(btrim(p_tipo));
  v_archivo text := nullif(btrim(p_archivo), '');
  v_total integer;
  v_id bigint;
  v_filas jsonb := '[]'::jsonb;
  v_nuevas integer := 0;
  v_act integer := 0;
  v_sin integer := 0;
  v_errores integer := 0;
  v_hint text;
  v_detalle text;
begin
  perform app.exigir_rol('admin', 'dueno');

  if v_tipo is null or v_tipo not in ('SERVICIOS', 'INSUMOS', 'STOCK_INICIAL') then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El tipo de importación debe ser SERVICIOS, INSUMOS o STOCK_INICIAL.';
  end if;
  if p_filas is null or jsonb_typeof(p_filas) <> 'array' or jsonb_array_length(p_filas) = 0 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El archivo no tiene filas para importar.';
  end if;
  v_total := jsonb_array_length(p_filas);
  if v_total > 2000 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El archivo tiene más de 2000 filas; divídalo en partes.';
  end if;
  if v_archivo is not null then v_archivo := left(v_archivo, 200); end if;

  -- Se ejecuta todo de verdad (mismas reglas y triggers). En la vista previa,
  -- o si hay errores, el bloque se deshace; las variables conservan el resultado.
  begin
    insert into public.importacion (tipo, archivo, filas, usuario_id)
    values (v_tipo, v_archivo, v_total, app.actor_actual())
    returning id into v_id;

    v_filas := case v_tipo
      when 'SERVICIOS' then app.importar_servicios(p_filas)
      when 'INSUMOS' then app.importar_insumos(p_filas)
      else app.importar_stock_inicial(p_filas, v_id)
    end;

    select count(*) filter (where f ->> 'estado' = 'NUEVA'),
           count(*) filter (where f ->> 'estado' = 'ACTUALIZADA'),
           count(*) filter (where f ->> 'estado' = 'SIN_CAMBIOS'),
           count(*) filter (where f ->> 'estado' = 'ERROR')
      into v_nuevas, v_act, v_sin, v_errores
    from jsonb_array_elements(v_filas) f;

    if not p_aplicar or v_errores > 0 then
      raise exception using errcode = 'P0001', hint = 'IMPORTACION_DESHACER', message = 'deshacer';
    end if;

    update public.importacion
       set nuevas = v_nuevas, actualizadas = v_act, sin_cambios = v_sin
     where id = v_id;
  exception when others then
    get stacked diagnostics v_hint = pg_exception_hint;
    if v_hint is distinct from 'IMPORTACION_DESHACER' then
      raise;
    end if;
    v_id := null;
  end;

  if p_aplicar and v_errores > 0 then
    select string_agg(format('Fila %s: %s', f ->> 'fila',
                             (select string_agg(e, ' ') from jsonb_array_elements_text(f -> 'errores') e)), E'\n')
      into v_detalle
    from (select f from jsonb_array_elements(v_filas) f where f ->> 'estado' = 'ERROR' limit 20) x;
    raise exception using errcode = 'P0001', hint = 'IMPORTACION_CON_ERRORES',
      message = format('El archivo tiene %s fila(s) con errores; no se aplicó nada. Corríjalas y vuelva a intentar.', v_errores),
      detail = v_detalle;
  end if;

  return jsonb_build_object(
    'tipo', v_tipo,
    'aplicada', p_aplicar,
    'importacion_id', v_id,
    'resumen', jsonb_build_object(
      'filas', v_total, 'nuevas', v_nuevas, 'actualizadas', v_act,
      'sin_cambios', v_sin, 'errores', v_errores),
    'filas', v_filas
  );
end;
$$;
comment on function public.importar_excel(text, jsonb, boolean, text) is 'Importación desde Excel (TITA-249; admin y dueño). p_tipo SERVICIOS | INSUMOS | STOCK_INICIAL; p_filas = arreglo JSON (texto por columna y "fila"; máx. 2000). p_aplicar = false: vista previa sin guardar. p_aplicar = true: todo o nada; con errores lanza IMPORTACION_CON_ERRORES y no guarda nada. Errores: PERMISO_DENEGADO, DATO_INVALIDO, IMPORTACION_CON_ERRORES.';
revoke execute on function public.importar_excel(text, jsonb, boolean, text) from public, anon;
grant execute on function public.importar_excel(text, jsonb, boolean, text) to authenticated;
