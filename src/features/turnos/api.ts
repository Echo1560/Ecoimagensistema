import type { Tables } from '@/types/db'
import { clienteSupabase, resolver } from '@/lib/supabase'

export type TurnoDia = Tables<'turno_dia'>

/** Turnos de hoy de todas las áreas (vista `turno_dia`, docs/contratos.md). Ordenados por área y número. */
export async function listarTurnosDia(): Promise<TurnoDia[]> {
  return resolver(clienteSupabase().from('turno_dia').select('*').order('area').order('numero'))
}
