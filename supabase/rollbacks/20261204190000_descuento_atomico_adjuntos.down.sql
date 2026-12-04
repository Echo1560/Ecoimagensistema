-- Reversión manual de 20261204190000_descuento_atomico_adjuntos.sql.
-- Uso (solo desarrollo): psql "$DB_URL" -f supabase/rollbacks/20261204190000_descuento_atomico_adjuntos.down.sql
-- y luego borrar la fila de supabase_migrations.schema_migrations con version = '20261204190000'.
-- Restaura crear_orden de 5 parámetros (20261129030000), la política INSERT y el
-- trigger de adjuntos de 20261202220000. Las extensiones pg_cron y pg_net y los
-- secretos de Vault se conservan.
-- Antes de revertir, el frontend debe volver a la versión anterior (usa
-- autorizar_descuento y p_autorizacion_descuento).
begin;

select cron.unschedule('limpiar-adjuntos-huerfanos')
where exists (select 1 from cron.job where jobname = 'limpiar-adjuntos-huerfanos');
drop function if exists app.solicitar_limpieza_adjuntos();
drop function if exists public.adjuntos_orden_huerfanos(interval, int);

drop trigger if exists adjunto_orden_proteger_borrado on storage.objects;
drop function if exists app.tg_adjunto_orden_proteger_borrado();
drop trigger if exists adjunto_orden_validar_objeto on storage.objects;
drop function if exists app.tg_adjunto_orden_validar_objeto();
drop index if exists public.orden_adjunto_orden_idx;

drop policy if exists adjuntos_orden_insert on storage.objects;
create policy adjuntos_orden_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'adjuntos-orden'
    and app.tiene_rol('admin', 'recepcion')
    and app.adjunto_orden_ruta_valida(name)
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
drop function if exists app.adjunto_orden_mime_coincide(text, text);

create or replace function app.tg_orden_validar_adjunto()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.adjunto_orden is null then
    return new;
  end if;
  if not app.adjunto_orden_ruta_valida(new.adjunto_orden) then
    raise exception using errcode = '22023',
      message = 'El adjunto de la orden no es válido. Solo se admite un PDF o una imagen subida por el sistema.',
      hint = 'DATO_INVALIDO';
  end if;
  if not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'adjuntos-orden' and o.name = new.adjunto_orden
  ) then
    raise exception using errcode = '22023',
      message = 'El adjunto de la orden no existe. Vuelva a subir el archivo.',
      hint = 'DATO_INVALIDO';
  end if;
  return new;
end;
$$;

drop function if exists public.crear_orden(bigint, bigint[], text, text, text, uuid);

create function public.crear_orden(
  p_paciente_id        bigint,
  p_servicios          bigint[],
  p_origen             text default 'VENTANILLA',
  p_medico_solicitante text default null,
  p_adjunto_orden      text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_origen   text := upper(btrim(coalesce(p_origen, 'VENTANILLA')));
  v_medico   text := nullif(btrim(regexp_replace(p_medico_solicitante, '\s+', ' ', 'g')), '');
  v_adjunto  text := nullif(btrim(p_adjunto_orden), '');
  v_ahora    timestamptz := now();
  v_fecha    date := app.hoy();
  v_orden_id bigint;
  v_codigo   text;
  v_subtotal numeric(12,2);
  v_area     record;
  v_numero   bigint;
  v_turnos   jsonb := '[]'::jsonb;
begin
  perform app.exigir_rol('admin', 'recepcion');

  if p_paciente_id is null or not exists (select 1 from public.paciente p where p.id = p_paciente_id) then
    raise exception using errcode = 'P0002', hint = 'NO_ENCONTRADO',
      message = 'No se encontró el paciente. Búsquelo o regístrelo antes de crear la orden.';
  end if;

  if p_servicios is null or cardinality(p_servicios) = 0 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Agregue al menos un servicio a la orden.';
  end if;
  if cardinality(p_servicios) > 50 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Una orden puede tener como máximo 50 servicios.';
  end if;
  if array_position(p_servicios, null) is not null then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'La lista de servicios no es válida.';
  end if;
  if (select count(distinct s) from unnest(p_servicios) s) <> cardinality(p_servicios) then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'Hay servicios repetidos en la orden. Agregue cada servicio una sola vez.';
  end if;

  perform 1 from public.servicio s where s.id = any (p_servicios) order by s.id for share;
  if (select count(*) from public.servicio s
      where s.id = any (p_servicios) and s.activo) <> cardinality(p_servicios) then
    raise exception using errcode = 'P0001', hint = 'SERVICIO_NO_DISPONIBLE',
      message = 'Uno o más servicios ya no están disponibles. Actualice la lista de servicios e intente de nuevo.';
  end if;

  if v_origen not in ('VENTANILLA', 'EXTERNA') then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El origen de la orden debe ser ventanilla o externa.';
  end if;
  if length(v_medico) > 150 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El nombre del médico solicitante puede tener hasta 150 caracteres.';
  end if;
  if length(v_adjunto) > 300 then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'La ruta del adjunto no es válida.';
  end if;

  select sum(s.precio) into v_subtotal from public.servicio s where s.id = any (p_servicios);

  v_codigo := 'ORD-' || app.con_ceros(app.siguiente_contador('orden'), 6);

  insert into public.orden (codigo, paciente_id, fecha, origen, medico_solicitante, adjunto_orden,
                            subtotal, created_at, created_by)
  values (v_codigo, p_paciente_id, v_fecha, v_origen, v_medico, v_adjunto,
          v_subtotal, v_ahora, app.actor_actual())
  returning id into v_orden_id;

  insert into public.estudio (orden_id, servicio_id, area, precio_unitario, tiempo_entrega,
                              fecha_compromiso, created_at)
  select v_orden_id, s.id, s.area, s.precio, s.tiempo_entrega,
         v_ahora + make_interval(hours => s.horas_estimadas), v_ahora
  from public.servicio s
  join unnest(p_servicios) with ordinality as u (id, pos) on u.id = s.id
  order by u.pos;

  for v_area in
    select a.codigo, a.prefijo_turno
    from public.area a
    where a.codigo in (select s.area from public.servicio s where s.id = any (p_servicios))
    order by a.codigo
  loop
    v_numero := app.siguiente_contador('turno:' || v_area.codigo || ':' || to_char(v_fecha, 'YYYY-MM-DD'));
    insert into public.turno (orden_id, area, fecha, numero, codigo, created_at)
    values (v_orden_id, v_area.codigo, v_fecha, v_numero,
            v_area.prefijo_turno || '-' || app.con_ceros(v_numero, 3), v_ahora);
    v_turnos := v_turnos || jsonb_build_object(
      'area', v_area.codigo,
      'numero', v_numero,
      'codigo', v_area.prefijo_turno || '-' || app.con_ceros(v_numero, 3)
    );
  end loop;

  return jsonb_build_object(
    'orden_id', v_orden_id,
    'codigo', v_codigo,
    'fecha', v_fecha,
    'subtotal', v_subtotal,
    'total', v_subtotal,
    'estado_pago', 'PENDIENTE',
    'turnos', v_turnos
  );
end;
$$;
comment on function public.crear_orden(bigint, bigint[], text, text, text) is 'Crea en una transacción la orden (estado_pago PENDIENTE), sus estudios con el precio vigente congelado y un turno por área del día. Roles: admin, recepción. Devuelve {orden_id, codigo, fecha, subtotal, total, estado_pago, turnos: [{area, numero, codigo}]}.';
revoke execute on function public.crear_orden(bigint, bigint[], text, text, text) from public, anon;
grant execute on function public.crear_orden(bigint, bigint[], text, text, text) to authenticated;

-- Las autorizaciones usadas apuntan a órdenes (FK); la tabla se elimina con ellas.
drop function if exists public.autorizar_descuento(numeric, text, uuid);
drop table if exists app.autorizacion_descuento;
commit;
