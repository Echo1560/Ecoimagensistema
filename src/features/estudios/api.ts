import type { Tables } from '@/types/db'
import { clienteSupabase, llamarRpc, resolver } from '@/lib/supabase'

export type EstadoEstudio = 'PENDIENTE' | 'EN_PROCESO' | 'POR_VALIDAR' | 'COMPLETADO'
export type EstadoDestino = 'EN_PROCESO' | 'POR_VALIDAR' | 'ENTREGADO'

export type EstudioBandeja = Tables<'bandeja_estudio'>

/**
 * Estudios de trabajo de la vista `bandeja_estudio` (docs/contratos.md §6). La vista
 * ya excluye ANULADO y ENTREGADO y, para el técnico, deja solo su área. El filtro de
 * `ANULADO` se repite en el cliente (ver `agruparBandeja`) por si la vista cambia.
 */
export async function listarBandeja(filtros: {
  fecha?: string
  area?: string
}): Promise<EstudioBandeja[]> {
  let consulta = clienteSupabase().from('bandeja_estudio').select('*')
  if (filtros.fecha) consulta = consulta.eq('fecha', filtros.fecha)
  if (filtros.area) consulta = consulta.eq('area', filtros.area)
  return resolver(consulta.order('fecha_compromiso', { ascending: true }).order('id'))
}

export async function cambiarEstado(estudioId: number, estado: EstadoDestino): Promise<void> {
  await llamarRpc('cambiar_estado', { p_estudio_id: estudioId, p_estado: estado })
}
