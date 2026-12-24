-- =============================================================================
-- TITA-283 — Comprobaciones de los datos demo (CI, tras datos-3-meses.sql).
-- Falla con un mensaje si las cifras no cuadran o queda un módulo vacío.
-- =============================================================================
do $verificar$
declare
  r record;
  v_malas text[] := '{}';
  v_vacias text[] := '{}';
  v_n bigint;
begin
  -- Ningún módulo vacío.
  for r in
    select unnest(array[
      'paciente', 'medico', 'servicio', 'perfil_examen', 'orden', 'estudio', 'turno', 'turno_llamado', 'sesion_caja',
      'pago', 'recibo', 'devolucion', 'cierre_caja', 'reapertura_caja', 'egreso', 'ingreso_extraordinario',
      'agenda_horario', 'agenda_bloqueo', 'cita', 'resultado_lab', 'notificacion_critico', 'correccion_informe',
      'informe_imagen', 'proveedor', 'insumo', 'lote', 'movimiento_inventario', 'receta_servicio', 'costo_insumo',
      'lista_reposicion', 'faltante_consumo', 'autorizacion_lote_rojo', 'resumen_diario', 'exportacion_reporte', 'audit_log',
      'acceso_expediente']) as tabla
  loop
    execute format('select count(*) from public.%I', r.tabla) into v_n;
    if v_n = 0 then v_vacias := v_vacias || r.tabla; end if;
    raise notice '%: %', r.tabla, v_n;
  end loop;

  -- Detalle de las cajas cuyo último cierre difiere, para saber si es un error.
  for r in
    select s.id, s.jornada, s.estado, c.efectivo_esperado as cierre,
           (select x.efectivo_esperado from app.cuadre_caja(s.id) x) as movimientos,
           exists (select 1 from app.contador k where k.clave = 'demo_datos:' || s.jornada) as dia_demo,
           (select count(*) from public.reapertura_caja a where a.sesion_id = s.id) as reaperturas
    from public.sesion_caja s
    join lateral (select * from public.cierre_caja x where x.sesion_id = s.id order by x.numero desc limit 1) c on true
    where c.efectivo_esperado <> (select x.efectivo_esperado from app.cuadre_caja(s.id) x)
  loop
    raise notice 'caja % (%, %): cierre % / movimientos %; día cargado por la demo: %; reaperturas: %',
      r.id, r.jornada, r.estado, r.cierre, r.movimientos, r.dia_demo, r.reaperturas;
  end loop;

  for r in
    select c.nombre, c.n from (
      select 'orden pagada sin cobros por su total' as nombre, count(*) as n from public.orden o
       where o.estado_pago = 'PAGADO'
         and o.total <> (select coalesce(sum(p.monto), 0) from public.pago p where p.orden_id = o.id and p.anulado_at is null)
      union all select 'orden pagada sin recibo vigente', count(*) from public.orden o
       where o.estado_pago = 'PAGADO' and o.total > 0
         and not exists (select 1 from public.recibo x where x.orden_id = o.id and x.anulado_at is null)
      -- Solo cajas cerradas: en una reabierta el último cierre ya no tiene por qué coincidir.
      union all select 'cierre que no coincide con los movimientos de la caja', count(*) from (
        select distinct on (c.sesion_id) c.* from public.cierre_caja c order by c.sesion_id, c.numero desc) c
        join public.sesion_caja s on s.id = c.sesion_id and s.estado = 'CERRADA'
       where c.efectivo_esperado <> (select x.efectivo_esperado from app.cuadre_caja(c.sesion_id) x)
      union all select 'saldo de lote distinto del kardex', count(*) from public.lote l
       where l.cantidad_disponible <> (select coalesce(sum(m.cantidad), 0) from public.movimiento_inventario m where m.lote_id = l.id)
      union all select 'turno con número repetido', count(*) from (
        select 1 from public.turno group by area, fecha, numero having count(*) > 1) x
      union all select 'fecha de orden distinta de su hora', count(*) from public.orden o where o.fecha <> app.hoy(o.created_at)
      union all select 'pago fuera de la jornada de su caja', count(*) from public.pago p
        join public.sesion_caja s on s.id = p.sesion_id where app.hoy(p.created_at) <> s.jornada
      union all select 'horas en el futuro', (select count(*) from public.orden where created_at > now())
        + (select count(*) from public.estudio where greatest(iniciado_at, validado_at, entregado_at) > now())
        + (select count(*) from public.audit_log where fecha > now())
      union all select 'avisos pendientes de envío', count(*) from public.notificacion where estado in ('PENDIENTE', 'ENVIANDO')
      union all select 'hoy sin turnos en espera', case when exists (
        select 1 from public.estudio e join public.orden o on o.id = e.orden_id
         where o.fecha = app.hoy() and e.estado = 'PENDIENTE') then 0 else 1 end
      union all select 'hoy sin estudios en atención', case when exists (
        select 1 from public.estudio e join public.orden o on o.id = e.orden_id
         where o.fecha = app.hoy() and e.estado = 'EN_PROCESO') then 0 else 1 end
      union all select 'hoy sin estudios listos', case when exists (
        select 1 from public.estudio e join public.orden o on o.id = e.orden_id
         where o.fecha = app.hoy() and e.estado = 'COMPLETADO') then 0 else 1 end
      union all select 'sin lote ' || x.s, case when exists (
        select 1 from public.v_lote_semaforo v where v.semaforo = x.s and v.cantidad_disponible > 0) then 0 else 1 end
        from (values ('VENCIDO'), ('ROJO'), ('AMARILLO'), ('VERDE')) x (s)
      union all select 'hoy sin valores críticos', case when exists (
        select 1 from public.resultado_lab x where x.critico is not null and app.hoy(x.ingresado_at) = app.hoy()) then 0 else 1 end
      union all select 'sin citas futuras', case when exists (
        select 1 from public.cita where fecha > app.hoy() and estado in ('AGENDADA', 'CONFIRMADA')) then 0 else 1 end
      union all select 'app.hoy() quedó modificada',
        (select count(*) from pg_proc where oid = 'app.hoy(timestamptz)'::regprocedure and prosrc like '%demo.hoy%')
    ) c
    where c.n > 0
  loop
    v_malas := v_malas || format('%s (%s)', r.nombre, r.n);
  end loop;

  if cardinality(v_vacias) > 0 or cardinality(v_malas) > 0 then
    raise exception 'Datos demo incorrectos. Vacías: %. Errores: %', v_vacias, v_malas;
  end if;
end
$verificar$;
