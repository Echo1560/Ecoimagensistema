import type { Tables } from '@/types/db'
import { clienteSupabase, llamarRpc, resolver } from '@/lib/supabase'

export type TurnoDia = Tables<'turno_dia'>

/** Turnos de hoy de todas las áreas (vista `turno_dia`, docs/contratos.md). Ordenados por área y número. */
export async function listarTurnosDia(): Promise<TurnoDia[]> {
  return resolver(clienteSupabase().from('turno_dia').select('*').order('area').order('numero'))
}

export const llamarTurno = (turnoId: number) => llamarRpc('llamar_turno', { p_turno_id: turnoId })
export const marcarNoSePresento = (turnoId: number) =>
  llamarRpc('marcar_no_se_presento', { p_turno_id: turnoId })
export const deshacerNoSePresento = (turnoId: number) =>
  llamarRpc('deshacer_no_se_presento', { p_turno_id: turnoId })

/** Id del turno de una orden en un área (la Bandeja solo conoce orden y área). */
export async function turnoIdDe(ordenId: number, area: string): Promise<number> {
  const fila = await resolver<{ id: number }>(
    clienteSupabase().from('turno').select('id').eq('orden_id', ordenId).eq('area', area).single(),
  )
  return fila!.id
}

export interface LlamadoSala {
  codigo: string
  area: string
  llamado_at: string
}

/** Últimos turnos llamados hoy para la pantalla de sala: solo código, área y hora. */
export function listarSala(): Promise<LlamadoSala[]> {
  return llamarRpc('sala_llamados')
}
