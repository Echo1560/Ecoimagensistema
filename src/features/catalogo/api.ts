import { clienteSupabase, resolver } from '@/lib/supabase'
import type { Tables } from '@/types/db'

export type Servicio = Tables<'servicio'>

export interface DatosServicio {
  codigo: string
  nombre: string
  area: string
  /** Monto decimal en texto, ya validado con `esMontoValido`. */
  precio: string
  tiempo_entrega: string
  horas_estimadas: number
  activo: boolean
}

export function listarServicios(): Promise<Servicio[]> {
  return resolver(clienteSupabase().from('servicio').select('*').order('area').order('nombre'))
}

// PostgREST acepta `numeric` como número JSON; con NUMERIC(12,2) y texto validado es exacto.
export async function crearServicio(d: DatosServicio): Promise<void> {
  await resolver(
    clienteSupabase()
      .from('servicio')
      .insert({ ...d, precio: Number(d.precio) }),
  )
}

export async function actualizarServicio(id: number, d: DatosServicio): Promise<void> {
  await resolver(
    clienteSupabase()
      .from('servicio')
      .update({ ...d, precio: Number(d.precio) })
      .eq('id', id),
  )
}

export async function cambiarActivoServicio(id: number, activo: boolean): Promise<void> {
  await resolver(clienteSupabase().from('servicio').update({ activo }).eq('id', id))
}
