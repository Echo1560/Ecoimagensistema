-- =============================================================================
-- TITA-283 — Tres meses de actividad FICTICIA para las demos.
--
-- SOLO para demos. No es una migración ni lo carga `supabase db reset`:
--   * demo en línea: .github/workflows/demo-datos.yml (a mano);
--   * local: npx supabase db query --local --file supabase/demo/datos-3-meses.sql
-- Se niega a ejecutarse si no existen las cuentas demo @ejemplo.test, así que
-- en una instalación real no hace nada. Requiere antes parametros-lab.sql.
--
-- Cómo funciona:
--   * La actividad pasa por las mismas funciones que usa la app (crear_orden,
--     registrar_pagos, cerrar_caja, validar_estudio…), así caja, contabilidad,
--     inventario y reportes cuadran y las reglas de negocio se cumplen.
--   * «Viaja en el tiempo»: app.hoy() devuelve el día simulado; después de cada
--     paso se corrigen las horas de las filas recién creadas (con
--     session_replication_role = replica, solo local a la transacción).
--   * Guarda el avance día a día (COMMIT), así una ejecución interrumpida se
--     continúa repitiéndola. Antes de cada COMMIT se restaura app.hoy() y se
--     cancelan los avisos: nadie más ve el cambio ni sale ningún correo.
--     Por eso debe ejecutarse fuera de una transacción (psql -f o `db query`).
--   * Se puede repetir: cada día cargado queda marcado en app.contador
--     (demo_datos:AAAA-MM-DD) y no se vuelve a generar. Repetirlo otro día
--     completa solo los días que faltan.
--   * No borra ni modifica filas que no haya creado (salvo el stock de los
--     insumos demo, que cambia al consumirlos).
-- =============================================================================
do $demo$
declare
  c_dias constant int := 90;          -- ventana hacia atrás
  v_t0 timestamptz := now(); -- marca de lo creado por la transacción en curso
  v_inicio timestamptz := clock_timestamp();
  v_hoy_demo text;
  v_real date := app.hoy();
  v_hoy_def text := pg_get_functiondef('app.hoy(timestamptz)'::regprocedure);
  v_admin uuid; v_recep uuid; v_dueno uuid;
  v_tec jsonb := '{}';
  v_n int;
  d date;
  v_dow int;
  v_es_hoy boolean;
  v_cajero uuid;
  v_sesion bigint;
  v_abre timestamptz; v_fin timestamptz; v_ts timestamptz;
  v_total_ord int; v_i int; v_k int; v_j int;
  v_dias_nuevos int := 0;
  v_pac bigint; v_sexo text; v_edad int;
  v_serv bigint[]; v_codigos text[];
  v_orden jsonb; v_orden_id bigint; v_total numeric;
  v_token uuid;
  v_medico text;
  v_mark_audit bigint; v_mark_acc bigint;
  v_destino text;
  v_est record; v_res jsonb; v_criticos boolean;
  v_r numeric;
  v_cita bigint;
  v_cuadre jsonb; v_esperado numeric; v_contado numeric; v_conteo jsonb;
  v_prov bigint; v_insumo record; v_costo numeric; v_cant numeric;
  v_plant public.plantilla_informe;
  v_secciones jsonb;
  v_hora time;
  v_area text;
  v_pid bigint;
  v_primera boolean;       -- primera carga en esta base
  v_mark_lote bigint;      -- lotes con id mayor: creados por esta ejecución
  v_caja record;
begin
  -- ---------------------------------------------------------------------------
  -- Protecciones
  -- ---------------------------------------------------------------------------
  select p.id into v_admin from auth.users u join public.perfil_usuario p on p.id = u.id
   where u.email = 'admin@ejemplo.test' and p.rol = 'admin' and p.activo;
  select p.id into v_recep from auth.users u join public.perfil_usuario p on p.id = u.id
   where u.email = 'recepcion@ejemplo.test' and p.rol = 'recepcion' and p.activo;
  select p.id into v_dueno from auth.users u join public.perfil_usuario p on p.id = u.id
   where u.email = 'dueno@ejemplo.test' and p.rol = 'dueno' and p.activo;
  select coalesce(jsonb_object_agg(p.area, p.id), '{}') into v_tec
    from auth.users u join public.perfil_usuario p on p.id = u.id
   where u.email in ('laboratorio@ejemplo.test', 'ecografia@ejemplo.test', 'rx@ejemplo.test', 'dental@ejemplo.test')
     and p.rol = 'tecnico' and p.activo and p.registro_profesional is not null;
  if v_admin is null or v_recep is null or v_dueno is null or (select count(*) from jsonb_object_keys(v_tec)) <> 4 then
    raise exception 'Faltan las cuentas demo @ejemplo.test. Este script es SOLO para demos (ver docs/guia-demo.md).';
  end if;
  if not exists (select 1 from public.parametro_lab p join public.servicio s on s.id = p.servicio_id
                  where s.codigo = 'LAB-GLU' and p.activo) then
    raise exception 'Cargue primero los parámetros de ejemplo (supabase/demo/parametros-lab.sql).';
  end if;
  -- Dos ejecuciones a la vez no duplican.
  if not pg_try_advisory_xact_lock(283, 0) then
    raise notice 'Demo: otra carga sigue en curso en la base; esperando a que termine...';
    perform pg_advisory_xact_lock(283, 0);
  end if;
  -- Restos de una ejecución fallida en una conexión reutilizada por el pooler.
  drop table if exists pg_temp.demo_paciente, pg_temp.demo_medico, pg_temp.demo_insumo, pg_temp.demo_orden;

  perform setseed(0.283);
  -- «Primera carga» hasta que termine entera, aunque haga falta repetirla.
  -- Mientras tanto, la marca de lotes (+1) y las órdenes creadas se guardan para
  -- no perderlas si se interrumpe. Después, cada ejecución usa solo lo suyo.
  v_primera := not exists (select 1 from app.contador where clave = 'demo_primera_lista');
  insert into app.contador (clave, ultimo)
  select 'demo_lote_base', coalesce(max(id), 0) + 1 from public.lote
  on conflict (clave) do nothing;
  select ultimo - 1 into v_mark_lote from app.contador where clave = 'demo_lote_base';
  if not v_primera then
    select coalesce(max(id), 0) into v_mark_lote from public.lote;
  end if;

  -- ---------------------------------------------------------------------------
  -- app.hoy() simulado (solo dentro de esta transacción)
  -- ---------------------------------------------------------------------------
  v_hoy_demo := $f$
    create or replace function app.hoy(p_momento timestamptz default now())
    returns date language sql stable parallel safe set search_path = '' as $b$
      select case when p_momento = now() and nullif(current_setting('demo.hoy', true), '') is not null
                  then current_setting('demo.hoy')::date
                  else (p_momento at time zone app.zona_horaria())::date end
    $b$
  $f$;
  execute v_hoy_demo;

  execute $f$
    create or replace function pg_temp.como(p_uid uuid) returns void language sql as $b$
      select set_config('request.jwt.claims',
        case when p_uid is null then '' else json_build_object('sub', p_uid, 'role', 'authenticated')::text end, true)
    $b$
  $f$;
  execute $f$
    create or replace function pg_temp.azar(p_min int, p_max int) returns int language sql volatile as
    'select p_min + floor(random() * (p_max - p_min + 1))::int'
  $f$;
  execute $f$
    create or replace function pg_temp.uno(p text[]) returns text language sql volatile as
    'select p[1 + floor(random() * cardinality(p))::int]'
  $f$;
  -- Instante local de Ecuador (día + hora) como timestamptz.
  execute $f$
    create or replace function pg_temp.momento(p_dia date, p_hora interval) returns timestamptz language sql stable as
    'select (p_dia::timestamp + p_hora) at time zone app.zona_horaria()'
  $f$;
  -- Pone la hora simulada en lo que esta transacción acaba de registrar en bitácoras.
  execute $f$
    create or replace function pg_temp.fechar_bitacora(p_audit bigint, p_acceso bigint, p_t0 timestamptz, p_ts timestamptz)
    returns void language plpgsql as $b$
    begin
      set local session_replication_role = replica;
      update public.audit_log set fecha = p_ts where id > p_audit and fecha = p_t0;
      update public.acceso_expediente set fecha = p_ts where id > p_acceso and fecha = p_t0;
      set local session_replication_role = origin;
    end $b$
  $f$;

  -- Billetes y monedas que suman un importe.
  execute $f$
    create or replace function pg_temp.conteo(p_total numeric) returns jsonb language plpgsql as $b$
    declare v_resto int := round(p_total * 100)::int; v_c jsonb := '[]'; r record;
    begin
      for r in select * from (values ('BILLETE', 2000), ('BILLETE', 1000), ('BILLETE', 500), ('BILLETE', 100),
                                     ('MONEDA', 25), ('MONEDA', 10), ('MONEDA', 5), ('MONEDA', 1)) as x (tipo, centavos)
               order by centavos desc loop
        if v_resto >= r.centavos then
          v_c := v_c || jsonb_build_object('tipo', r.tipo, 'denominacion', trim_scale(r.centavos / 100.0)::text,
                                           'cantidad', (v_resto / r.centavos)::text);
          v_resto := v_resto % r.centavos;
        end if;
      end loop;
      return v_c;
    end $b$
  $f$;

  -- Lo que hay que hacer antes de cada COMMIT: ningún aviso de la demo sale por
  -- correo y los resúmenes diarios quedan fechados al día siguiente.
  execute $f$
    create or replace function pg_temp.antes_de_guardar(p_t0 timestamptz, p_real date) returns void
    language plpgsql as $b$
    begin
      set local session_replication_role = replica;
      update public.notificacion n
         set estado = 'CANCELADA', ultimo_error = 'Dato de demostración: no se envía.',
             created_at = coalesce((select o.created_at from public.orden o where o.id = n.orden_id), n.created_at),
             updated_at = now()
       where n.created_at = p_t0;
      update public.resumen_diario
         set generado_at = pg_temp.momento(fecha + 1, '00:05'), created_at = pg_temp.momento(fecha + 1, '00:05'),
             updated_at = pg_temp.momento(fecha + 1, '00:05')
       where created_at = p_t0 and fecha < p_real;
      set local session_replication_role = origin;
    end $b$
  $f$;

  -- ---------------------------------------------------------------------------
  -- Datos base (una sola vez): pacientes, médicos, inventario, recetas, agenda
  -- ---------------------------------------------------------------------------
  v_ts := pg_temp.momento(v_real - c_dias - 3, '08:00');
  select coalesce(max(id), 0) into v_mark_audit from public.audit_log;
  select coalesce(max(id), 0) into v_mark_acc from public.acceso_expediente;
  perform pg_temp.como(v_admin);

  create temporary table demo_paciente (n int primary key, id bigint, sexo text, edad int);

  -- 420 pacientes ficticios. Cédulas «13599…» con dígito verificador válido,
  -- teléfonos 09900… y un segundo apellido que los delata como inventados.
  for v_i in 1..420 loop
    declare
      v_base text := '13599' || lpad(v_i::text, 4, '0');
      v_suma int := 0; v_dig int; v_ced text; v_nom text; v_ape text; v_nac date; v_tel text;
    begin
      for v_k in 1..9 loop
        v_dig := substr(v_base, v_k, 1)::int * (case when v_k % 2 = 1 then 2 else 1 end);
        v_suma := v_suma + case when v_dig > 9 then v_dig - 9 else v_dig end;
      end loop;
      v_ced := v_base || ((10 - v_suma % 10) % 10);
      v_sexo := case when v_i % 9 < 5 then 'F' else 'M' end;
      v_nom := case when v_sexo = 'F'
        then pg_temp.uno(array['María','Ana','Carmen','Rosa','Gabriela','Verónica','Jessenia','Mercedes','Lorena','Karen','Nicole','Narcisa','Gladys','Ximena','Daniela','Paola'])
          || ' ' || pg_temp.uno(array['José','Elena','Isabel','Fernanda','Beatriz','Alejandra','Victoria','Monserrate'])
        else pg_temp.uno(array['José','Luis','Carlos','Juan','Pedro','Jorge','Ángel','Manuel','Kevin','Bryan','Washington','Fabián','Ramón','Wilson','Andrés','Diego'])
          || ' ' || pg_temp.uno(array['Alberto','Antonio','Eduardo','Enrique','Vicente','Javier','Stalin','Gregorio']) end;
      v_ape := pg_temp.uno(array['Zambrano','Mendoza','Vera','Cedeño','Loor','Intriago','Alcívar','Moreira','Pico','Bravo','Macías','Delgado','Mera','García','Chávez','Ponce','Andrade','Solórzano','Palma','Velásquez'])
        || ' ' || case when v_sexo = 'F' then pg_temp.uno(array['Demo','Ficticia','Inventada','Ejemplo','Prueba'])
                       else pg_temp.uno(array['Demo','Ficticio','Inventado','Ejemplo','Prueba']) end;
      v_nac := v_real - case when v_i % 11 = 0 then pg_temp.azar(400, 5800) else pg_temp.azar(6600, 29000) end;
      v_tel := '09900' || lpad(v_i::text, 5, '0');
      select p.id into v_pid from public.paciente p where p.tipo_identificacion = 'CEDULA' and p.identificacion = v_ced;
      if v_pid is null then
        insert into public.paciente (tipo_identificacion, identificacion, nombres, apellidos, sexo, fecha_nacimiento,
                                     telefono, correo, direccion, representante)
        values ('CEDULA', v_ced, v_nom, v_ape, v_sexo, v_nac, v_tel,
                case when v_i % 4 = 0 then 'paciente' || v_i || '@ejemplo.test' end,
                pg_temp.uno(array['Barrio San Pedro','Calle Bolívar','Calle Olmedo','Av. Eloy Alfaro','Sitio El Ceibal','Sitio Resbalón','La California','Los Ríos'])
                  || ', ' || pg_temp.uno(array['Rocafuerte','Rocafuerte','Rocafuerte','Charapotó','Portoviejo','Crucita']),
                case when v_real - v_nac < 6570 then 'Representante Demo (ficticio)' end)
        returning id into v_pid;
        set local session_replication_role = replica;
        -- Los pacientes aparecen registrados a lo largo de los 3 meses.
        update public.paciente
           set created_at = pg_temp.momento(v_real - c_dias + (v_i * c_dias / 421), '07:05'),
               updated_at = pg_temp.momento(v_real - c_dias + (v_i * c_dias / 421), '07:05')
         where id = v_pid;
        set local session_replication_role = origin;
      end if;
      insert into demo_paciente
      select v_i, p.id, p.sexo, extract(year from age(v_real, p.fecha_nacimiento))::int
      from public.paciente p where p.id = v_pid;
    end;
  end loop;

  create temporary table demo_medico (nombre text);
  insert into demo_medico values
    ('Dra. Ejemplo Vera'), ('Dr. Ficticio Mendoza'), ('Dra. Prueba Cedeño'), ('Dr. Inventado Loor'),
    ('Dra. Demo Alcívar'), ('Dr. Ejemplo Bravo'), ('Dr. Ficticio Intriago'), ('Dra. Prueba Moreira');
  perform public.crear_medico(m.nombre,
            pg_temp.uno(array['Medicina general','Ginecología','Medicina interna','Pediatría','Traumatología','Odontología']),
            null, 'Consultorio de ejemplo (ficticio)')
  from demo_medico m
  where not exists (select 1 from public.medico x where x.clave = app.clave_medico(m.nombre));

  -- Inventario
  insert into public.proveedor (nombre, ruc, telefono, correo, contacto)
  select v.* from (values
    ('Distribuidora Andina de Reactivos (ficticia)', '1799999999001', '022000001', 'ventas@reactivos-andina.ejemplo.test', 'Contacto Ficticio'),
    ('Imagen Dental Suministros (ficticia)',         '0999999999001', '042000002', 'pedidos@imagendental.ejemplo.test', 'Contacto Inventado'),
    ('Limpieza Total Manabí (ficticia)',             '1399999999001', '052000003', 'ventas@limpieza.ejemplo.test', 'Contacto Demo')
  ) as v (nombre, ruc, telefono, correo, contacto)
  where not exists (select 1 from public.proveedor p where p.ruc = v.ruc or p.nombre = v.nombre);

  create temporary table demo_insumo (
    codigo text primary key, nombre text, categoria text, unidad text, area text, minimo numeric,
    caduca boolean, ruc text, compra numeric, costo numeric);
  insert into demo_insumo values
    ('REA-GLU',   'Reactivo glucosa (kit 500 pruebas)',    'REACTIVO', 'prueba', 'LAB', 100, true,  '1799999999001', 500, 0.21),
    ('REA-COL',   'Reactivo colesterol (kit 250 pruebas)', 'REACTIVO', 'prueba', 'LAB',  80, true,  '1799999999001', 300, 0.45),
    ('REA-HCG',   'Prueba rápida β-hCG',                   'REACTIVO', 'prueba', 'LAB',  15, true,  '1799999999001',  50, 1.25),
    ('LAB-TIRA',  'Tiras reactivas de orina',              'REACTIVO', 'tira',   'LAB',  60, true,  '1799999999001', 200, 0.30),
    ('LAB-EDTA',  'Tubo tapa lila EDTA',                   'REACTIVO', 'unidad', 'LAB', 100, true,  '1799999999001', 400, 0.15),
    ('ECO-GEL',   'Gel para ecografía (galón)',            'RADIOLOGIA','galón', 'ECO',   2, true,  '0999999999001',   6, 12.00),
    ('ECO-PAPEL', 'Papel térmico para ecógrafo',           'RADIOLOGIA','rollo', 'ECO',   5, false, '0999999999001',  10, 8.50),
    ('RX-PLACA',  'Placa radiográfica 35x43 cm',           'RADIOLOGIA','placa', 'RX',   25, true,  '0999999999001', 120, 2.75),
    ('DEN-PAN',   'Placa panorámica dental',               'RADIOLOGIA','placa', 'DEN',  15, true,  '0999999999001',  40, 3.10),
    ('DEN-PER',   'Película periapical',                   'RADIOLOGIA','unidad','DEN',  30, true,  '0999999999001', 100, 0.90),
    ('LAB-FRASCO','Frasco estéril para muestra',           'REACTIVO', 'unidad', 'LAB',  30, false, '1799999999001',  80, 0.12),
    ('ASE-GUANTE','Guantes de nitrilo (caja x100)',        'ASEO_GENERAL','caja', null,   5, false, '1399999999001',  12, 9.80),
    ('ASE-ALCOH', 'Alcohol antiséptico 70 % (litro)',      'ASEO_GENERAL','litro',null,   6, false, '1399999999001',  10, 2.40);
  insert into public.insumo (codigo, nombre, categoria, unidad, area, stock_minimo, controla_caducidad)
  select i.codigo, i.nombre, i.categoria, i.unidad, i.area, i.minimo, i.caduca
  from demo_insumo i
  where not exists (select 1 from public.insumo x where x.codigo = i.codigo);

  -- Recetas: solo las líneas que todavía no existen.
  insert into public.receta_servicio (servicio_id, insumo_id, cantidad)
  select s.id, i.id, r.cantidad
  from (values
    ('LAB-BH','LAB-EDTA',1), ('LAB-GLU','REA-GLU',1), ('LAB-COL','REA-COL',1), ('LAB-LIP','REA-COL',1),
    ('LAB-HCG','REA-HCG',1), ('LAB-EMO','LAB-TIRA',1), ('LAB-EMO','LAB-FRASCO',1),
    ('ECO-ABD','ECO-GEL',0.05), ('ECO-ABD','ECO-PAPEL',0.02),
    ('ECO-OBS','ECO-GEL',0.05), ('ECO-OBS','ECO-PAPEL',0.02), ('RX-TOR','RX-PLACA',1), ('RX-ROD','RX-PLACA',1),
    ('DEN-PAN','DEN-PAN',1), ('DEN-PER','DEN-PER',1)
  ) as r (servicio, insumo, cantidad)
  join public.servicio s on s.codigo = r.servicio
  join public.insumo i on i.codigo = r.insumo
  where not exists (select 1 from public.receta_servicio x where x.servicio_id = s.id and x.insumo_id = i.id);

  insert into public.costo_insumo (insumo_id, costo_unitario, vigente_desde, nota, created_by)
  select i.id, v.costo, v_real - v.dias, v.nota, v_admin
  from demo_insumo di
  join public.insumo i on i.codigo = di.codigo
  cross join lateral (values
    (di.costo, c_dias + 3, 'Factura demo (ficticia)'),
    (round(di.costo * 1.08, 4), 30, 'Ajuste de precio (ficticio)')
  ) as v (costo, dias, nota)
  where not exists (select 1 from public.costo_insumo x where x.insumo_id = i.id)
    and (v.dias <> 30 or di.codigo in ('REA-GLU', 'RX-PLACA', 'DEN-PAN'));

  -- Perfiles de examen
  perform public.guardar_perfil_examen(null, p.nombre,
            array(select s.id from public.servicio s where s.codigo = any (p.codigos) and s.activo order by s.id))
  from (values
    ('Control prenatal (demo)', array['LAB-BH','LAB-GS','LAB-GLU','LAB-EMO','LAB-VIH','LAB-VDRL']),
    ('Chequeo general (demo)',  array['LAB-BH','LAB-GLU','LAB-LIP','LAB-CRE','LAB-EMO']),
    ('Perfil diabético (demo)', array['LAB-GLU','LAB-HBA1C','LAB-CRE'])
  ) as p (nombre, codigos)
  where not exists (select 1 from public.perfil_examen x where x.nombre = p.nombre);

  -- Horario de agenda (lunes a sábado) para Ecografía y RX sin horario.
  perform public.guardar_horario_agenda(null, a.area, g.dia, '08:00', case when g.dia = 6 then time '12:00' else time '17:00' end, 30)
  from (values ('ECO'), ('RX')) as a (area), generate_series(1, 6) as g (dia)
  where not exists (select 1 from public.agenda_horario h where h.area = a.area and h.dia_semana = g.dia and h.activo);

  if not exists (select 1 from public.agenda_bloqueo where motivo = 'Mantenimiento del ecógrafo (demo)') then
    perform public.guardar_bloqueo_agenda(null, 'ECO', v_real + 6, '14:00', '17:00', 'Mantenimiento del ecógrafo (demo)');
    perform public.guardar_bloqueo_agenda(null, null, v_real + 12, null, null, 'Capacitación del personal (demo)');
  end if;

  perform pg_temp.fechar_bitacora(v_mark_audit, v_mark_acc, v_t0, v_ts);

  -- ---------------------------------------------------------------------------
  -- Cajas de «hoy» que dejó abiertas una ejecución de otro día
  -- ---------------------------------------------------------------------------
  create temporary table demo_orden (id bigint primary key);
  if v_primera then
    insert into demo_orden
    select split_part(c.clave, ':', 2)::bigint from app.contador c where c.clave like 'demo\_orden:%';
  end if;
  for v_caja in
    select s.id, s.cajero_id, s.jornada
    from app.contador c
    join public.sesion_caja s on c.clave = 'demo_caja:' || s.id
    where s.estado = 'ABIERTA' and s.jornada < v_real
      -- Si alguien cobró ahí a un paciente que no es de la demo, no se toca.
      and not exists (
        select 1 from public.pago p join public.orden o on o.id = p.orden_id
        where p.sesion_id = s.id and o.paciente_id not in (select dp.id from demo_paciente dp))
    order by s.jornada
  loop
    perform set_config('demo.hoy', v_caja.jornada::text, true);
    select coalesce(max(id), 0) into v_mark_audit from public.audit_log;
    perform pg_temp.como(v_caja.cajero_id);
    v_esperado := (public.cuadre_caja(v_caja.id) ->> 'efectivo_esperado')::numeric;
    perform public.cerrar_caja(v_caja.id, pg_temp.conteo(v_esperado));
    select greatest(pg_temp.momento(v_caja.jornada, '18:00'), max(p.created_at) + interval '1 minute')
      into v_ts from public.pago p where p.sesion_id = v_caja.id;
    v_ts := least(v_ts, now());
    perform pg_temp.fechar_bitacora(v_mark_audit, v_mark_acc, v_t0, v_ts);
    set local session_replication_role = replica;
    update public.sesion_caja set cerrada_at = v_ts, updated_at = v_ts where id = v_caja.id;
    update public.cierre_caja set created_at = v_ts, updated_at = v_ts where sesion_id = v_caja.id and created_at = v_t0;
    update public.conteo_denominacion set created_at = v_ts, updated_at = v_ts
     where cierre_id in (select c.id from public.cierre_caja c where c.sesion_id = v_caja.id) and created_at = v_t0;
    update public.resumen_diario set generado_at = v_ts, created_at = v_ts, updated_at = v_ts
     where fecha = v_caja.jornada and created_at = v_t0;
    set local session_replication_role = origin;
  end loop;

  perform pg_temp.antes_de_guardar(v_t0, v_real);
  execute v_hoy_def;
  commit;
  perform pg_advisory_xact_lock(283, 0);
  execute v_hoy_demo;
  v_t0 := now();

  -- ---------------------------------------------------------------------------
  -- Día a día
  -- ---------------------------------------------------------------------------
  for d in select g::date from generate_series(v_real - c_dias, v_real, interval '1 day') g loop
    continue when exists (select 1 from app.contador where clave = 'demo_datos:' || d);
    v_es_hoy := d = v_real;
    v_dow := extract(isodow from d)::int;

    -- La caja de hoy la abre el administrador: así Recepción puede hacer el
    -- recorrido de la guía con su propia caja. No se usa la caja de nadie.
    select c.id into v_cajero
    from (values (case when v_es_hoy then v_admin else v_recep end, 1),
                 (case when v_es_hoy then v_recep else v_admin end, 2)) as c (id, orden)
    where not exists (select 1 from public.sesion_caja s where s.cajero_id = c.id and s.jornada = d)
    order by c.orden limit 1;
    continue when v_cajero is null;

    perform set_config('demo.hoy', d::text, true);
    v_dias_nuevos := v_dias_nuevos + 1;
    -- Las tablas pasan de casi vacías a decenas de miles de filas dentro de una
    -- sola transacción: sin refrescar las estadísticas el planificador elegiría
    -- planes para tablas vacías y la carga tardaría horas en vez de un minuto.
    if v_dias_nuevos in (2, 3, 5, 9, 17, 33, 65) then
      analyze public.paciente, public.orden, public.estudio, public.turno, public.pago, public.recibo,
              public.devolucion, public.sesion_caja, public.resultado_lab, public.informe_imagen,
              public.movimiento_inventario, public.lote, public.faltante_consumo, public.cita,
              public.parametro_lab, public.rango_referencia, public.audit_log, public.acceso_expediente,
              public.notificacion;
    end if;

    if v_es_hoy then
      -- Nada en el futuro: el día de hoy va desde las 07:30 (o antes) hasta ahora.
      v_abre := greatest(pg_temp.momento(d, '00:05'), least(pg_temp.momento(d, '07:30'), now() - interval '3 hours'));
      v_fin := greatest(v_abre + interval '1 minute', least(pg_temp.momento(d, '17:00'), now() - interval '1 minute'));
      v_total_ord := case when v_dow = 7 then 10 else 16 end;
    else
      v_abre := pg_temp.momento(d, '07:15');
      v_fin := pg_temp.momento(d, case when v_dow = 6 then interval '12:30' when v_dow = 7 then interval '10:30' else interval '17:30' end);
      v_total_ord := case when v_dow = 7 then pg_temp.azar(0, 2) when v_dow = 6 then pg_temp.azar(6, 9)
                          else pg_temp.azar(13, 20) end;
    end if;

    -- Compras de inventario: carga inicial y reposición semanal (lunes).
    select coalesce(max(id), 0) into v_mark_audit from public.audit_log;
    select coalesce(max(id), 0) into v_mark_acc from public.acceso_expediente;
    perform pg_temp.como(v_admin);
    for v_insumo in
      select i.id, di.*, coalesce((select sum(l.cantidad_disponible) from public.lote l
                                    where l.insumo_id = i.id
                                      and (l.generico or l.fecha_caducidad > d + 15)), 0) as stock
      from demo_insumo di join public.insumo i on i.codigo = di.codigo and i.activo
      order by di.codigo
    loop
      continue when not (
        not exists (select 1 from public.movimiento_inventario m where m.insumo_id = v_insumo.id)
        -- Los frascos se compran una sola vez: así se agotan y aparecen faltantes.
        or (v_dow = 1 and d < v_real - 6 and v_insumo.codigo <> 'LAB-FRASCO' and v_insumo.stock < v_insumo.minimo * 1.8));
      select p.id into v_prov from public.proveedor p where p.ruc = v_insumo.ruc and p.activo limit 1;
      continue when v_prov is null;
      v_cant := v_insumo.compra;
      perform public.ingresar_lote(v_insumo.id, v_prov, v_cant,
        case when v_insumo.caduca then 'DEMO-' || to_char(d, 'YYMMDD') end,
        case when v_insumo.caduca then d + 270 + pg_temp.azar(0, 120) end,
        'Compra de la demo (ficticia)');
      perform public.registrar_egreso('INSUMOS_REACTIVOS', 'Compra: ' || v_insumo.nombre || ' (ficticio)',
        round(v_cant * v_insumo.costo, 2), 'TRANSFERENCIA', d, v_prov,
        'DEMO-' || to_char(d, 'YYMMDD') || '-' || v_insumo.codigo, v_insumo.ruc);
    end loop;

    -- Lotes que deben verse vencidos, en rojo y en amarillo HOY. Entran en los
    -- últimos días para que el consumo (FEFO) no los agote.
    if d >= v_real - 5 and d < v_real and not exists (select 1 from public.lote where numero_lote like 'DEMO-SEM-%') then
      perform public.ingresar_lote(i.id, p.id, v.cant, v.num, v_real + v.cad, 'Lote de ejemplo para el semáforo (ficticio)')
      from (values ('LAB-EDTA', 'DEMO-SEM-VENCIDO', -4, 20), ('REA-HCG', 'DEMO-SEM-ROJO', 9, 12),
                   ('DEN-PER', 'DEMO-SEM-AMARILLO', 30, 80)) as v (codigo, num, cad, cant)
      join public.insumo i on i.codigo = v.codigo and i.activo
      join demo_insumo di on di.codigo = v.codigo
      join public.proveedor p on p.ruc = di.ruc and p.activo
      where v_real + v.cad > d;
      -- El lote en rojo queda autorizado para usarse.
      perform public.autorizar_lote_rojo(l.id, 'Se usará antes de que caduque (demo)')
      from public.lote l where l.numero_lote = 'DEMO-SEM-ROJO';
    end if;

    -- Gastos fijos, mantenimiento e ingresos extraordinarios
    if extract(day from d) = 1 then
      perform public.registrar_egreso('GASTOS_FIJOS', 'Alquiler del local (ficticio)', 450, 'TRANSFERENCIA', d);
    end if;
    if extract(day from d) in (15, 28) and d > v_real - c_dias + 10 then
      perform public.registrar_egreso('GASTOS_FIJOS', 'Nómina quincenal (ficticia)', 1650, 'TRANSFERENCIA', d);
    end if;
    if extract(day from d) = 5 then
      perform public.registrar_egreso('GASTOS_FIJOS', 'Energía eléctrica (ficticia)', 70 + pg_temp.azar(0, 40), 'TRANSFERENCIA', d);
      perform public.registrar_egreso('GASTOS_FIJOS', 'Internet y teléfono (ficticio)', 45, 'TRANSFERENCIA', d);
    end if;
    if extract(day from d) = 20 then
      perform public.registrar_egreso('MANTENIMIENTO', 'Mantenimiento preventivo de equipos (ficticio)', 90 + pg_temp.azar(0, 60), 'EFECTIVO', d);
    end if;
    if extract(day from d) = 12 then
      perform public.registrar_ingreso_extraordinario('Reembolso de aseguradora (ficticio)', 60 + pg_temp.azar(0, 80), 'TRANSFERENCIA', d, 'BCO-DEMO-' || to_char(d, 'YYMMDD'));
    end if;
    perform pg_temp.fechar_bitacora(v_mark_audit, v_mark_acc, v_t0, v_abre);
    set local session_replication_role = replica;
    update public.egreso set created_at = v_abre, updated_at = v_abre where created_at = v_t0 and fecha_pago = d;
    update public.ingreso_extraordinario set created_at = v_abre, updated_at = v_abre where created_at = v_t0 and fecha = d;
    update public.movimiento_inventario set created_at = v_abre where created_at = v_t0;
    update public.lote set created_at = v_abre where created_at = v_t0;
    update public.lista_reposicion set created_at = v_abre where created_at = v_t0;
    set local session_replication_role = origin;

    -- Abrir caja
    select coalesce(max(id), 0) into v_mark_audit from public.audit_log;
    perform pg_temp.como(v_cajero);
    v_sesion := (public.abrir_caja(50) ->> 'sesion_id')::bigint;
    perform pg_temp.fechar_bitacora(v_mark_audit, v_mark_acc, v_t0, v_abre);
    set local session_replication_role = replica;
    update public.sesion_caja set abierta_at = v_abre, created_at = v_abre, updated_at = v_abre where id = v_sesion;
    set local session_replication_role = origin;

    -- Órdenes del día
    for v_i in 1..v_total_ord loop
      v_ts := v_abre + (v_fin - v_abre) * ((v_i - 1 + random() * 0.8) / v_total_ord);
      select coalesce(max(id), 0) into v_mark_audit from public.audit_log;
      select coalesce(max(id), 0) into v_mark_acc from public.acceso_expediente;

      -- Paciente y servicios. Uno de cada ocho es un control de crónicos (para la tendencia).
      v_k := case when random() < 0.12 then pg_temp.azar(1, 24) else pg_temp.azar(25, 420) end;
      select p.id, p.sexo, p.edad into v_pac, v_sexo, v_edad from demo_paciente p where p.n = v_k;
      v_r := random();
      -- Hoy, las primeras órdenes aseguran trabajo en todas las áreas.
      if v_es_hoy then
        v_r := (array[0.2, 0.6, 0.8, 0.93])[1 + (v_i % 4)];
      end if;
      v_codigos := case
        when v_k <= 24 then array['LAB-GLU', 'LAB-COL', pg_temp.uno(array['LAB-CRE','LAB-HBA1C','LAB-TRI'])]
        when v_r < 0.50 then
          case pg_temp.azar(1, 8)
            when 1 then array['LAB-BH']
            when 2 then array['LAB-BH','LAB-GLU','LAB-EMO']
            when 3 then array['LAB-GLU','LAB-LIP']
            when 4 then array['LAB-EMO','LAB-COPRO']
            when 5 then array['LAB-BH','LAB-PCR']
            when 6 then case when v_sexo = 'F' then array['LAB-HCG'] else array['LAB-PSA','LAB-URE','LAB-CRE'] end
            when 7 then array['LAB-TSH','LAB-T4L']
            else array['LAB-GS','LAB-BH','LAB-VDRL'] end
        when v_r < 0.74 then
          array[pg_temp.uno(case when v_sexo = 'F'
            then array['ECO-ABD','ECO-ABD','ECO-OBS','ECO-OBS','ECO-GIN','ECO-TIR','ECO-REN','ECO-TV']
            else array['ECO-ABD','ECO-ABD','ECO-PROS','ECO-REN','ECO-PB','ECO-HOM'] end)]
        when v_r < 0.88 then array[pg_temp.uno(array['RX-TOR','RX-TOR','RX-ROD','RX-COL-LUM','RX-MAN','RX-TOB','RX-SPN','RX-PEL'])]
        else array[pg_temp.uno(array['DEN-PAN','DEN-PAN','DEN-PER','DEN-PER','DEN-CEF','DEN-OCL'])]
      end;
      -- Y dos glucosas de hoy salen críticas (pantalla «Valores críticos»).
      if v_es_hoy and v_i in (4, 8) then
        v_codigos := array['LAB-GLU', 'LAB-BH'];
      end if;
      select coalesce(array_agg(s.id order by s.id), '{}') into v_serv
      from public.servicio s where s.codigo = any (v_codigos) and s.activo;
      continue when cardinality(v_serv) = 0;

      v_medico := case when random() < 0.55 then (select nombre from demo_medico order by random() limit 1) end;
      v_token := null;
      if random() < 0.035 then
        perform pg_temp.como(v_admin);
        v_token := (public.autorizar_descuento(1, 'Descuento de cortesía (demo)', v_cajero) ->> 'autorizacion')::uuid;
      end if;

      perform pg_temp.como(v_cajero);
      v_cita := null;
      -- Parte de las ecografías y radiografías llega con cita agendada.
      if not v_es_hoy and v_dow < 7 and v_token is null and cardinality(v_serv) = 1
         and v_codigos[1] ~ '^(ECO|RX)-' and random() < 0.35 then
        v_area := split_part(v_codigos[1], '-', 1);
        select h into v_hora
        from (select time '08:00' + (g * interval '30 minutes') as h from generate_series(0, 7) g) x
        where not exists (select 1 from public.cita c where c.area = v_area and c.fecha = d and c.hora = x.h
                                                         and c.estado in ('AGENDADA','CONFIRMADA','LLEGO'))
        order by random() limit 1;
        if v_hora is not null then
          v_cita := public.agendar_cita(v_area, d, v_hora, v_serv[1], v_pac, null, null, null, true, 'Cita de la demo');
        end if;
      end if;

      if v_cita is not null then
        v_orden := public.crear_orden_de_cita(v_cita);
      else
        v_orden := public.crear_orden(v_pac, v_serv,
          case when v_medico is not null and random() < 0.3 then 'EXTERNA' else 'VENTANILLA' end,
          v_medico, null, v_token);
      end if;
      v_orden_id := (v_orden ->> 'orden_id')::bigint;
      insert into demo_orden values (v_orden_id);
      if v_primera then
        perform app.siguiente_contador('demo_orden:' || v_orden_id);
      end if;
      v_total := (v_orden ->> 'total')::numeric;

      -- Destino de la orden
      v_r := random();
      if v_es_hoy then
        v_destino := case
          when v_i <= 4 then 'ENTREGADO' when v_i <= 8 then 'COMPLETADO' when v_i <= 10 then 'POR_VALIDAR'
          when v_i <= 12 then 'EN_PROCESO' when v_i = v_total_ord then 'SIN_PAGAR' else 'PENDIENTE' end;
      else
        v_destino := case
          when v_r < 0.025 then 'ANULADA'
          when v_r < 0.08 and d >= v_real - 2 then 'SIN_PAGAR' -- solo recientes: no quedan estudios viejos colgados
          when d >= v_real - 2 and v_r < 0.12 then 'EN_PROCESO'
          when d >= v_real - 3 and v_r < 0.20 then 'POR_VALIDAR'
          when d >= v_real - 6 and v_r < 0.35 then 'COMPLETADO'
          when v_r < 0.07 then 'COMPLETADO'
          else 'ENTREGADO' end;
      end if;

      if v_destino <> 'SIN_PAGAR' and v_total > 0 then
        v_r := random();
        perform public.registrar_pagos(v_orden_id, case
          when v_r < 0.70 then jsonb_build_array(jsonb_build_object('metodo','EFECTIVO','monto', v_total::text))
          when v_r < 0.93 or v_total < 6 then jsonb_build_array(jsonb_build_object('metodo','TRANSFERENCIA','monto', v_total::text,
                 'referencia','DEMO-TRF-' || v_orden_id))
          else jsonb_build_array(
                 jsonb_build_object('metodo','EFECTIVO','monto', '5.00'),
                 jsonb_build_object('metodo','TRANSFERENCIA','monto', (v_total - 5)::text, 'referencia','DEMO-TRF-' || v_orden_id))
          end);
      end if;

      if v_destino = 'ANULADA' then
        perform public.anular_orden(v_orden_id, pg_temp.uno(array[
          'El paciente desistió (demo)', 'Error al registrar el servicio (demo)', 'Orden duplicada (demo)']));
      end if;

      -- Atención de los estudios
      if v_destino in ('EN_PROCESO', 'POR_VALIDAR', 'COMPLETADO', 'ENTREGADO') then
        for v_est in
          select e.id, e.area, e.servicio_id, s.codigo, s.nombre
          from public.estudio e join public.servicio s on s.id = e.servicio_id
          where e.orden_id = v_orden_id order by e.id
        loop
          perform pg_temp.como((v_tec ->> v_est.area)::uuid);
          perform public.cambiar_estado(v_est.id, 'EN_PROCESO');
          continue when v_destino = 'EN_PROCESO';

          v_criticos := false;
          if v_est.area = 'LAB' then
            -- Valores dentro del rango de referencia; algunos fuera y muy pocos críticos.
            select jsonb_agg(jsonb_build_object('codigo', p.codigo, 'valor',
                     case
                       when p.codigo = 'GLU' and p.tipo = 'NUMERICO' and (random() < 0.025 or (v_es_hoy and v_i in (4, 8)))
                         then (420 + pg_temp.azar(0, 60))::text
                       when p.tipo = 'NUMERICO' then
                         round((coalesce(r.minimo, r.maximo * 0.5, 1)
                           + (coalesce(r.maximo, r.minimo * 1.5, 10) - coalesce(r.minimo, r.maximo * 0.5, 1))
                             * (case when random() < 0.12 then 1.05 + random() * 0.25 else 0.1 + random() * 0.8 end)
                           )::numeric, p.decimales)::text
                       when p.tipo = 'OPCION' then coalesce(r.valores_normales[1], p.opciones[1 + floor(random() * cardinality(p.opciones))::int])
                       else coalesce(r.texto, 'Sin alteraciones')
                     end))
              into v_res
            from public.parametro_lab p
            left join lateral (
              select rr.* from public.rango_referencia rr
              where rr.parametro_id = p.id and rr.activo and (rr.sexo is null or rr.sexo = v_sexo)
                and (rr.edad_min_meses is null or rr.edad_min_meses <= v_edad * 12)
                and (rr.edad_max_meses is null or rr.edad_max_meses >= v_edad * 12)
              order by rr.id limit 1
            ) r on true
            where p.servicio_id = v_est.servicio_id and p.activo;
            if v_res is not null then
              perform public.guardar_resultados(v_est.id, v_res);
              v_criticos := exists (select 1 from public.resultado_lab r where r.estudio_id = v_est.id and r.critico is not null);
            end if;
          else
            select t.* into v_plant from public.plantilla_informe t
            where t.area = v_est.area and t.activo order by (t.servicio_id = v_est.servicio_id) desc nulls last, random() limit 1;
            if v_plant.id is not null then
              select jsonb_agg(jsonb_build_object('titulo', s ->> 'titulo',
                       'texto', regexp_replace(s ->> 'texto', '___', pg_temp.azar(12, 48)::text, 'g')))
                into v_secciones from jsonb_array_elements(v_plant.secciones) s;
            else
              v_secciones := jsonb_build_array(jsonb_build_object('titulo', 'Hallazgos',
                'texto', 'Estructuras evaluadas de forma, tamaño y densidad habituales. (Texto de ejemplo)'));
            end if;
            perform public.guardar_informe_imagen(v_est.id, v_plant.id,
              coalesce(v_plant.titulo, v_est.nombre), v_secciones,
              coalesce(nullif(regexp_replace(coalesce(v_plant.conclusion, ''), '___', pg_temp.azar(8, 36)::text, 'g'), ''),
                       'Estudio sin alteraciones significativas. (Informe ficticio de demostración)'));
          end if;

          perform public.cambiar_estado(v_est.id, 'POR_VALIDAR');
          continue when v_destino = 'POR_VALIDAR';
          if v_criticos then
            perform public.validar_estudio(v_est.id, 'Médico solicitante (demo)', 'TELEFONO');
          else
            perform public.validar_estudio(v_est.id);
          end if;
          if v_destino = 'ENTREGADO' then
            perform pg_temp.como(v_cajero);
            perform public.cambiar_estado(v_est.id, 'ENTREGADO');
          end if;
        end loop;
      end if;

      -- Turnos de hoy: llamados en la sala y un «no se presentó».
      if v_es_hoy then
        perform pg_temp.como(v_cajero);
        if v_destino in ('COMPLETADO', 'POR_VALIDAR', 'EN_PROCESO') then
          perform public.llamar_turno(t.id) from public.turno t where t.orden_id = v_orden_id;
        elsif v_destino = 'PENDIENTE' and v_i = v_total_ord - 1 then
          perform public.marcar_no_se_presento(t.id) from public.turno t where t.orden_id = v_orden_id;
        end if;
      end if;

      -- Hora simulada de todo lo que dejó esta orden.
      perform pg_temp.fechar_bitacora(v_mark_audit, v_mark_acc, v_t0, v_ts);
      set local session_replication_role = replica;
      declare
        v_ini timestamptz := least(v_ts + interval '18 minutes', greatest(v_ts, now()));
        v_val timestamptz := least(v_ts + interval '95 minutes', greatest(v_ts, now()));
        v_ent timestamptz := least(v_ts + interval '150 minutes', greatest(v_ts, now()));
      begin
        update public.orden set created_at = v_ts, updated_at = v_ts,
               anulado_at = case when anulado_at is not null then v_ini end where id = v_orden_id;
        update public.estudio set created_at = v_ts, updated_at = v_ent,
               fecha_compromiso = v_ts + (fecha_compromiso - created_at),
               iniciado_at = case when iniciado_at is not null then v_ini end,
               validado_at = case when validado_at is not null then v_val end,
               entregado_at = case when entregado_at is not null then v_ent end
         where orden_id = v_orden_id;
        update public.turno set created_at = v_ts,
               llamado_at = case when llamado_at is not null then v_ini end,
               no_se_presento_at = case when no_se_presento_at is not null then v_ini end
         where orden_id = v_orden_id;
        update public.turno_llamado set llamado_at = v_ini
         where turno_id = any (array(select t.id from public.turno t where t.orden_id = v_orden_id));
        update public.pago set created_at = v_ts, updated_at = v_ts,
               anulado_at = case when anulado_at is not null then v_ini end where orden_id = v_orden_id;
        update public.recibo set emitido_at = v_ts, created_at = v_ts, updated_at = v_ts,
               anulado_at = case when anulado_at is not null then v_ini end where orden_id = v_orden_id;
        update public.devolucion set created_at = v_ini, updated_at = v_ini where orden_id = v_orden_id;
        update public.resultado_lab set ingresado_at = v_ini, created_at = v_ini, updated_at = v_ini
         where estudio_id = any (array(select e.id from public.estudio e where e.orden_id = v_orden_id));
        update public.informe_imagen set created_at = v_ini, updated_at = v_val,
               firmado_at = case when firmado_at is not null then v_val end
         where estudio_id = any (array(select e.id from public.estudio e where e.orden_id = v_orden_id));
        update public.notificacion_critico set created_at = v_val, notificado_at = v_val
         where estudio_id = any (array(select e.id from public.estudio e where e.orden_id = v_orden_id));
        update public.movimiento_inventario set created_at = v_ini
         where estudio_id = any (array(select e.id from public.estudio e where e.orden_id = v_orden_id));
        update public.faltante_consumo set created_at = v_ini
         where estudio_id = any (array(select e.id from public.estudio e where e.orden_id = v_orden_id));
        update public.lista_reposicion set created_at = v_ini where created_at = v_t0;
        if v_cita is not null then
          update public.cita set created_at = v_ts - interval '2 days', updated_at = v_ts where id = v_cita;
        end if;
      end;
      set local session_replication_role = origin;
    end loop;

    -- Citas del día que no terminaron en orden
    if v_dow < 7 and not v_es_hoy and random() < 0.6 then
      select coalesce(max(id), 0) into v_mark_audit from public.audit_log;
      perform pg_temp.como(v_cajero);
      v_area := pg_temp.uno(array['ECO', 'RX']);
      v_cita := public.agendar_cita(v_area, d, '11:30', (select id from public.servicio where area = v_area and activo order by random() limit 1),
                  (select id from demo_paciente order by random() limit 1), null, null, null, true, 'Cita de la demo');
      if random() < 0.6 then
        perform public.cambiar_estado_cita(v_cita, 'NO_ASISTIO', 'No llegó (demo)');
      else
        perform public.cambiar_estado_cita(v_cita, 'CANCELADA', 'Canceló por teléfono (demo)');
      end if;
      perform pg_temp.fechar_bitacora(v_mark_audit, v_mark_acc, v_t0, pg_temp.momento(d, '11:40'));
      set local session_replication_role = replica;
      update public.cita set created_at = pg_temp.momento(d - 2, '10:00'), updated_at = pg_temp.momento(d, '11:40') where id = v_cita;
      set local session_replication_role = origin;
    end if;

    -- Salidas manuales y caja chica
    select coalesce(max(id), 0) into v_mark_audit from public.audit_log;
    if v_dow = 3 and random() < 0.5 then
      perform pg_temp.como(v_admin);
      select l.id into v_pid from public.lote l join public.insumo i on i.id = l.insumo_id
      where i.codigo in (select codigo from demo_insumo) and l.cantidad_disponible >= 2
        and l.id > v_mark_lote -- nunca existencias que ya estaban
        and (l.generico or l.fecha_caducidad > d)
      order by random() limit 1;
      if v_pid is not null then
        perform public.salida_manual(v_pid, 1, pg_temp.uno(array['Material dañado (demo)', 'Uso en limpieza (demo)']));
      end if;
    end if;
    if v_dow in (2, 5) then
      perform pg_temp.como(v_cajero);
      perform public.registrar_egreso('CAJA_CHICA', pg_temp.uno(array['Agua para la sala (ficticio)', 'Útiles de oficina (ficticio)', 'Mensajería (ficticio)']),
                                      pg_temp.azar(3, 12), 'EFECTIVO');
    end if;
    perform pg_temp.fechar_bitacora(v_mark_audit, v_mark_acc, v_t0, v_fin);
    set local session_replication_role = replica;
    update public.egreso set created_at = v_fin, updated_at = v_fin where created_at = v_t0;
    update public.movimiento_inventario set created_at = v_fin where created_at = v_t0;
    update public.lista_reposicion set created_at = v_fin where created_at = v_t0;
    set local session_replication_role = origin;

    -- Cierre de caja (hoy queda abierta). De vez en cuando no cuadra por $1.
    if not v_es_hoy then
      select coalesce(max(id), 0) into v_mark_audit from public.audit_log;
      perform pg_temp.como(v_cajero);
      v_esperado := (public.cuadre_caja(v_sesion) ->> 'efectivo_esperado')::numeric;
      v_contado := v_esperado + case when random() < 0.04 then -1 when random() < 0.03 then 1 else 0 end;
      v_conteo := pg_temp.conteo(v_contado);
      perform public.cerrar_caja(v_sesion, v_conteo, case when v_contado <> v_esperado then 'Diferencia de un dólar (demo)' end);
      -- Una vez: caja reabierta por el administrador y vuelta a cerrar.
      if d = v_real - 8 then
        perform pg_temp.como(v_admin);
        perform public.reabrir_caja(v_sesion, 'Faltaba revisar un comprobante (demo)');
        perform pg_temp.como(v_cajero);
        perform public.cerrar_caja(v_sesion, v_conteo, 'Cierre revisado (demo)');
      end if;
      v_ts := v_fin + interval '10 minutes';
      perform pg_temp.fechar_bitacora(v_mark_audit, v_mark_acc, v_t0, v_ts);
      set local session_replication_role = replica;
      update public.sesion_caja set cerrada_at = v_ts, updated_at = v_ts where id = v_sesion;
      update public.cierre_caja set created_at = v_ts, updated_at = v_ts where sesion_id = v_sesion;
      update public.conteo_denominacion set created_at = v_ts, updated_at = v_ts
       where cierre_id in (select c.id from public.cierre_caja c where c.sesion_id = v_sesion);
      update public.reapertura_caja set created_at = v_ts, updated_at = v_ts where sesion_id = v_sesion;
      update public.resumen_diario set generado_at = v_ts, created_at = v_ts, updated_at = v_ts
       where fecha = d and created_at = v_t0;
      set local session_replication_role = origin;
    else
      perform app.siguiente_contador('demo_caja:' || v_sesion); -- para cerrarla otro día
    end if;

    perform app.siguiente_contador('demo_datos:' || d);
    perform pg_temp.antes_de_guardar(v_t0, v_real);
    execute v_hoy_def;
    commit;
    perform pg_advisory_xact_lock(283, 0);
    execute v_hoy_demo;
    v_t0 := now();
    if v_dias_nuevos % 7 = 0 then
      raise notice 'Demo: % días guardados (hasta %), % s.', v_dias_nuevos, d,
        round(extract(epoch from clock_timestamp() - v_inicio));
    end if;
  end loop;

  perform set_config('demo.hoy', '', true);

  -- ---------------------------------------------------------------------------
  -- Agenda futura (próximos 10 días)
  -- ---------------------------------------------------------------------------
  select coalesce(max(id), 0) into v_mark_audit from public.audit_log;
  perform pg_temp.como(v_recep);
  for d in select g::date from generate_series(v_real + 1, v_real + 10, interval '1 day') g loop
    continue when extract(isodow from d) = 7 or d = v_real + 12
      or exists (select 1 from app.contador where clave = 'demo_citas:' || d);
    for v_j in 1..pg_temp.azar(3, 6) loop
      v_area := pg_temp.uno(array['ECO', 'ECO', 'RX']);
      select c.hora into v_hora from public.cupos_agenda(v_area, d) c
      where c.citas = 0 and not c.bloqueado order by random() limit 1;
      continue when v_hora is null;
      v_cita := public.agendar_cita(v_area, d, v_hora,
        (select id from public.servicio where area = v_area and activo order by random() limit 1),
        (select id from demo_paciente order by random() limit 1));
      if random() < 0.4 then
        perform public.cambiar_estado_cita(v_cita, 'CONFIRMADA');
      end if;
    end loop;
    perform app.siguiente_contador('demo_citas:' || d);
  end loop;
  perform pg_temp.fechar_bitacora(v_mark_audit, v_mark_acc, v_t0, now() - interval '1 hour');

  -- ---------------------------------------------------------------------------
  -- Cierre: detalles que solo tienen sentido al cargar días nuevos
  -- ---------------------------------------------------------------------------
  if v_dias_nuevos > 0 or v_primera then
    -- Dos resultados corregidos (historial de versiones).
    for v_est in
      select e.id, p.codigo, r.valor_numerico, p.decimales
      from public.estudio e
      join public.orden o on o.id = e.orden_id
      join demo_orden dn on dn.id = o.id
      join public.resultado_lab r on r.estudio_id = e.id and r.correccion_id is null and r.critico is null
      join public.parametro_lab p on p.id = r.parametro_id and p.codigo = 'COL'
      where e.estado = 'ENTREGADO' and e.created_at > pg_temp.momento(v_real - 20, '00:00')
        and not exists (select 1 from public.correccion_informe)
      order by e.id desc limit 2
    loop
      select coalesce(max(id), 0) into v_mark_audit from public.audit_log;
      select coalesce(max(id), 0) into v_mark_acc from public.acceso_expediente;
      perform pg_temp.como((v_tec ->> 'LAB')::uuid);
      perform public.iniciar_correccion(v_est.id, 'Error de transcripción (demo)');
      perform public.guardar_resultados(v_est.id, jsonb_build_array(jsonb_build_object(
        'codigo', v_est.codigo, 'valor', round(v_est.valor_numerico + 4, v_est.decimales)::text)));
      perform public.firmar_correccion(v_est.id);
      perform pg_temp.fechar_bitacora(v_mark_audit, v_mark_acc, v_t0, now() - interval '2 hours');
    end loop;

    select coalesce(max(id), 0) into v_mark_audit from public.audit_log;
    perform pg_temp.como(v_admin);
    -- Algunos faltantes resueltos; solo de órdenes que creó esta ejecución.
    perform public.resolver_faltante(f.id, 'Se ajustó el stock después de la compra (demo)')
    from (select fc.id from public.faltante_consumo fc
            join public.estudio e on e.id = fc.estudio_id
            join demo_orden o on o.id = e.orden_id
           where not fc.resuelto order by fc.id offset 2 limit 20) f;
  end if;

  if v_primera then
    select coalesce(max(id), 0) into v_mark_audit from public.audit_log;
    perform pg_temp.como(v_admin);
    -- Un pedido hecho y dos insumos cerca de cero (stock bajo visible). Solo en
    -- la primera carga y solo sobre lo que ella misma creó.
    perform public.marcar_reposicion_pedida(l.id)
    from (select r.id from public.lista_reposicion r join public.insumo i on i.id = r.insumo_id
           where r.estado = 'PENDIENTE' and i.codigo in (select codigo from demo_insumo)
             and r.movimiento_id in (select m.id from public.movimiento_inventario m where m.lote_id > v_mark_lote)
           order by r.id limit 1) l;
    perform public.salida_manual(x.id, x.cantidad_disponible - 2, 'Conteo físico: faltante (demo)')
    from (
      select l.id, l.cantidad_disponible
      from public.lote l join public.insumo i on i.id = l.insumo_id
      where i.codigo in ('ASE-ALCOH', 'ECO-PAPEL') and l.cantidad_disponible > 2 and l.id > v_mark_lote
    ) x;
    perform pg_temp.fechar_bitacora(v_mark_audit, v_mark_acc, v_t0, now() - interval '40 minutes');
  end if;

  if v_dias_nuevos > 0 or v_primera then
    select coalesce(max(id), 0) into v_mark_audit from public.audit_log;
    -- Exportaciones registradas en la auditoría.
    perform pg_temp.como(v_dueno);
    perform public.registrar_exportacion('PANEL', v_real - 30, v_real, 'Exportación de ejemplo (demo)')
    where not exists (select 1 from public.exportacion_reporte);
    -- Resumen diario de los últimos 30 días (lo que haría la tarea programada).
    perform app.generar_resumen_diario(g::date, 'PROGRAMADO')
    from generate_series(v_real - 30, v_real - 1, interval '1 day') g
    where not exists (select 1 from public.resumen_diario r where r.fecha = g::date);
    perform pg_temp.fechar_bitacora(v_mark_audit, v_mark_acc, v_t0, now() - interval '30 minutes');
  end if;

  if v_primera then
    insert into app.contador (clave, ultimo) values ('demo_primera_lista', 1) on conflict (clave) do nothing;
  end if;
  perform pg_temp.antes_de_guardar(v_t0, v_real);

  -- ---------------------------------------------------------------------------
  -- Dejar todo como estaba
  -- ---------------------------------------------------------------------------
  perform pg_temp.como(null);
  execute v_hoy_def;
  execute 'drop function pg_temp.como(uuid), pg_temp.azar(int, int), pg_temp.uno(text[]), '
       || 'pg_temp.momento(date, interval), pg_temp.fechar_bitacora(bigint, bigint, timestamptz, timestamptz), '
       || 'pg_temp.conteo(numeric), pg_temp.antes_de_guardar(timestamptz, date)';

  select count(*) into v_n from public.orden o join demo_paciente p on p.id = o.paciente_id;
  raise notice 'Demo: % días nuevos; % órdenes de la demo en total.', v_dias_nuevos, v_n;
  drop table pg_temp.demo_paciente, pg_temp.demo_medico, pg_temp.demo_insumo, pg_temp.demo_orden;
end
$demo$;
