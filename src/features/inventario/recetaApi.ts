import { clienteSupabase, resolver } from '@/lib/supabase'
import type { Tables } from '@/types/db'

export type LineaReceta = Tables<'receta_servicio'>
export type Insumo = Tables<'insumo'>

/** Líneas de receta (activas e inactivas) de un servicio. */
export function listarRecetaDeServicio(servicioId: number): Promise<LineaReceta[]> {
  return resolver(
    clienteSupabase().from('receta_servicio').select('*').eq('servicio_id', servicioId).order('id'),
  )
}

/** Líneas de receta (activas e inactivas) donde se usa un insumo. */
export function listarRecetaDeInsumo(insumoId: number): Promise<LineaReceta[]> {
  return resolver(
    clienteSupabase().from('receta_servicio').select('*').eq('insumo_id', insumoId).order('id'),
  )
}

export function listarInsumos(): Promise<Insumo[]> {
  return resolver(clienteSupabase().from('insumo').select('*').order('nombre'))
}

// PostgREST acepta `numeric` como número JSON; la cantidad ya viene validada (≤ 3 decimales).
export async function agregarLinea(d: {
  servicioId: number
  insumoId: number
  cantidad: string
}): Promise<void> {
  await resolver(
    clienteSupabase()
      .from('receta_servicio')
      .insert({ servicio_id: d.servicioId, insumo_id: d.insumoId, cantidad: Number(d.cantidad) }),
  )
}

export async function actualizarLinea(
  id: number,
  d: { cantidad: string; activo: boolean },
): Promise<void> {
  await resolver(
    clienteSupabase()
      .from('receta_servicio')
      .update({ cantidad: Number(d.cantidad), activo: d.activo })
      .eq('id', id),
  )
}
