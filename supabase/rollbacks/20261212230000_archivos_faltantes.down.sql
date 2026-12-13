-- Reversión manual de 20261212230000_archivos_faltantes.sql (solo desarrollo).
-- Restaura public.cambiar_estado de 20261207040000_estados_resultados_lab.sql:
-- un estudio de imagen vuelve a poder enviarse a validar sin archivos.
begin;
create or replace function public.cambiar_estado(p_estudio_id bigint, p_estado text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_estado  text := upper(btrim(p_estado));
  v_estudio public.estudio;
begin
  perform app.exigir_rol('admin', 'recepcion', 'tecnico');
  -- Recepción solo entrega resultados.
  if v_estado is distinct from 'ENTREGADO' then
    perform app.exigir_rol('admin', 'tecnico');
  end if;
  perform app.exigir_area_estudio(p_estudio_id);

  if v_estado is null or v_estado not in ('EN_PROCESO', 'POR_VALIDAR', 'ENTREGADO') then
    raise exception using errcode = '22023', hint = 'DATO_INVALIDO',
      message = 'El estado indicado no es válido. Para completar un estudio, valídelo; para anularlo, anule la orden.';
  end if;

  v_estudio := app.bloquear_estudio(p_estudio_id);

  if v_estudio.estado = v_estado then
    raise exception using errcode = 'P0001', hint = 'TRANSICION_INVALIDA',
      message = 'El estudio ya está en ese estado. Actualice la lista.';
  end if;

  -- P-10: no se atiende sin el pago completo.
  if v_estudio.estado = 'PENDIENTE' and v_estado = 'EN_PROCESO' and not exists (
    select 1 from public.orden o where o.id = v_estudio.orden_id and o.estado_pago = 'PAGADO'
  ) then
    raise exception using errcode = 'P0001', hint = 'PAGO_PENDIENTE',
      message = 'La orden no está pagada. El paciente debe pagar en Recepción antes de iniciar el estudio.';
  end if;

  if v_estudio.estado = 'EN_PROCESO' and v_estado = 'POR_VALIDAR' then
    if exists (
      select 1 from public.parametro_lab p
      where p.servicio_id = v_estudio.servicio_id and p.activo and p.obligatorio
        and not exists (select 1 from public.resultado_lab r
                        where r.estudio_id = v_estudio.id and r.parametro_id = p.id and r.valor is not null)
    ) then
      raise exception using errcode = 'P0001', hint = 'RESULTADOS_INCOMPLETOS',
        message = 'Faltan resultados. Ingrese todos los parámetros obligatorios antes de enviar a validar.';
    end if;
    -- Con todos los parámetros opcionales, tampoco se firma un informe vacío.
    if exists (select 1 from public.parametro_lab p where p.servicio_id = v_estudio.servicio_id and p.activo)
       and not exists (select 1 from public.resultado_lab r where r.estudio_id = v_estudio.id and r.valor is not null) then
      raise exception using errcode = 'P0001', hint = 'RESULTADOS_INCOMPLETOS',
        message = 'Faltan resultados. Ingrese al menos un resultado antes de enviar a validar.';
    end if;
    -- Recalcula por si se corrigió el sexo o la fecha de nacimiento, o un rango.
    update public.resultado_lab r set valor = r.valor where r.estudio_id = v_estudio.id;
  end if;

  update public.estudio e set estado = v_estado where e.id = v_estudio.id returning e.* into v_estudio;

  return jsonb_build_object(
    'estudio_id', v_estudio.id,
    'estado', v_estudio.estado,
    'iniciado_at', v_estudio.iniciado_at,
    'entregado_at', v_estudio.entregado_at
  );
end;
$$;
comment on function public.cambiar_estado(bigint, text) is 'Cambia el estado de un estudio: EN_PROCESO (orden PAGADA, o devolver desde POR_VALIDAR), POR_VALIDAR (resultados obligatorios completos) o ENTREGADO. Roles: admin; técnico del área; recepción solo ENTREGADO. COMPLETADO va por validar_estudio y ANULADO por anular_orden.';
commit;
