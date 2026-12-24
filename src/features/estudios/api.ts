import type { Tables } from '@/types/db'
import { clienteSupabase, llamarRpc, resolver } from '@/lib/supabase'

export type EstadoDestino = 'EN_PROCESO' | 'POR_VALIDAR' | 'ENTREGADO'

export type EstudioBandeja = Tables<'bandeja_estudio'>

/**
 * Estudios de trabajo de la vista `bandeja_estudio` (docs/contratos.md §6). La vista
 * ya excluye ANULADO y ENTREGADO y, para el técnico, deja solo su área. El filtro de
 * `ANULADO` se repite en el cliente (ver `agruparBandeja`) por si la vista cambia.
 * Con `fecha` trae solo los atrasados (de cualquier día) más los de ese día.
 */
export async function listarBandeja(filtros: {
  fecha?: string
  area?: string
}): Promise<EstudioBandeja[]> {
  let consulta = clienteSupabase().from('bandeja_estudio').select('*')
  if (filtros.fecha) consulta = consulta.or(`atrasado.eq.true,fecha.eq.${filtros.fecha}`)
  if (filtros.area) consulta = consulta.eq('area', filtros.area)
  return resolver(consulta.order('fecha_compromiso', { ascending: true }).order('id'))
}

export async function cambiarEstado(estudioId: number, estado: EstadoDestino): Promise<void> {
  await llamarRpc('cambiar_estado', { p_estudio_id: estudioId, p_estado: estado })
}

export interface EstudioTrabajo {
  id: number
  estado: string
  area: string
  fecha_compromiso: string
  archivo_estudio: { count: number }[]
  servicio: { nombre: string } | null
  orden: {
    codigo: string
    paciente_id: number
    paciente: { nombres: string; apellidos: string; identificacion: string } | null
  } | null
}

/** Estudios de imagen (no LAB) por atender o validar, con su número de archivos. La RLS limita al área del técnico. */
export function listarEstudiosTrabajo(): Promise<EstudioTrabajo[]> {
  return resolver(
    clienteSupabase()
      .from('estudio')
      .select(
        'id, estado, area, fecha_compromiso, archivo_estudio(count), servicio(nombre), orden(codigo, paciente_id, paciente(nombres, apellidos, identificacion))',
      )
      .neq('area', 'LAB')
      .in('estado', ['PENDIENTE', 'EN_PROCESO', 'POR_VALIDAR'])
      .order('fecha_compromiso')
      .order('id')
      .limit(100),
  ) as unknown as Promise<EstudioTrabajo[]>
}

/** Firma el estudio (Técnico con registro profesional) y lo pasa a COMPLETADO. */
export async function validarEstudio(estudioId: number, aviso?: AvisoCritico): Promise<void> {
  await llamarRpc('validar_estudio', { p_estudio_id: estudioId, ...argsAviso(aviso) })
}

/** A quién se avisó de los valores críticos (obligatorio para validar si los hay). */
export interface AvisoCritico {
  notificadoA: string
  medio: string
  /** ISO; sin hora, el servidor usa «ahora». */
  notificadoAt?: string
}

export function argsAviso(aviso?: AvisoCritico) {
  if (!aviso) return {}
  return {
    p_notificado_a: aviso.notificadoA,
    p_medio: aviso.medio,
    ...(aviso.notificadoAt ? { p_notificado_at: aviso.notificadoAt } : {}),
  }
}
