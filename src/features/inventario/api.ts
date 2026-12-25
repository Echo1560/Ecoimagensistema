import { clienteSupabase, llamarRpc, resolver } from '@/lib/supabase'
import type { Tables } from '@/types/db'
import type { DatosInsumo } from './insumo'

export type Proveedor = Tables<'proveedor'>
export type StockInsumo = Tables<'v_stock_insumo'>
export type LoteSemaforo = Tables<'v_lote_semaforo'>
export type Movimiento = Tables<'movimiento_inventario'>

export interface DatosProveedor {
  nombre: string
  ruc: string | null
  telefono: string | null
  correo: string | null
  contacto: string | null
  activo: boolean
}

export const ETIQUETA_TIPO_MOVIMIENTO: Record<string, string> = {
  ENTRADA: 'Entrada',
  CONSUMO: 'Consumo',
  REVERSION: 'Reversión',
  MERMA: 'Merma',
  AJUSTE: 'Ajuste',
  SALIDA_MANUAL: 'Salida manual',
}

const CANTIDAD = /^\d{1,9}(\.\d{1,3})?$/

/** Cantidad positiva con hasta 3 decimales (NUMERIC(12,3)). */
export function esCantidadValida(texto: string): boolean {
  return CANTIDAD.test(texto.trim()) && Number(texto) > 0
}

export function listarStock(): Promise<StockInsumo[]> {
  return resolver(clienteSupabase().from('v_stock_insumo').select('*').order('nombre'))
}

/** Devuelve el id del insumo creado. */
export async function crearInsumo(d: DatosInsumo): Promise<number> {
  const consulta = clienteSupabase().from('insumo').insert(d).select('id').single()
  const fila = await resolver<{ id: number }>(consulta)
  return fila.id
}

export async function actualizarInsumo(id: number, d: DatosInsumo): Promise<void> {
  await resolver(clienteSupabase().from('insumo').update(d).eq('id', id))
}

/** Los insumos no se borran: se desactivan. */
export async function cambiarActivoInsumo(id: number, activo: boolean): Promise<void> {
  await resolver(clienteSupabase().from('insumo').update({ activo }).eq('id', id))
}

/** Lotes con stock de un insumo, el que vence primero arriba. */
export function listarLotesConStock(insumoId: number): Promise<LoteSemaforo[]> {
  return resolver(
    clienteSupabase()
      .from('v_lote_semaforo')
      .select('*')
      .eq('insumo_id', insumoId)
      .gt('cantidad_disponible', 0)
      .order('fecha_caducidad'),
  )
}

/**
 * Lotes con stock de un insumo sin caducidad (lote genérico, fuera del semáforo).
 * Se leen de `lote` porque `v_lote_semaforo` no incluye los genéricos.
 */
export function listarLotesGenericos(insumoId: number): Promise<Tables<'lote'>[]> {
  return resolver(
    clienteSupabase()
      .from('lote')
      .select('*')
      .eq('insumo_id', insumoId)
      .eq('generico', true)
      .gt('cantidad_disponible', 0),
  )
}

export function listarProveedores(): Promise<Proveedor[]> {
  return resolver(clienteSupabase().from('proveedor').select('*').order('nombre'))
}

export async function crearProveedor(d: DatosProveedor): Promise<void> {
  await resolver(clienteSupabase().from('proveedor').insert(d))
}

export async function actualizarProveedor(id: number, d: DatosProveedor): Promise<void> {
  await resolver(clienteSupabase().from('proveedor').update(d).eq('id', id))
}

export async function cambiarActivoProveedor(id: number, activo: boolean): Promise<void> {
  await resolver(clienteSupabase().from('proveedor').update({ activo }).eq('id', id))
}

export interface DatosIngreso {
  insumoId: number
  proveedorId: number
  cantidad: string
  numeroLote: string | null
  fechaCaducidad: string | null
  motivo: string | null
}

export async function ingresarLote(d: DatosIngreso): Promise<void> {
  await llamarRpc('ingresar_lote', {
    p_insumo_id: d.insumoId,
    p_proveedor_id: d.proveedorId,
    p_cantidad: Number(d.cantidad),
    ...(d.numeroLote ? { p_numero_lote: d.numeroLote } : {}),
    ...(d.fechaCaducidad ? { p_fecha_caducidad: d.fechaCaducidad } : {}),
    ...(d.motivo ? { p_motivo: d.motivo } : {}),
  })
}

export async function registrarSalida(d: {
  loteId: number
  cantidad: string
  motivo: string
  tipo: 'SALIDA_MANUAL' | 'MERMA'
}): Promise<void> {
  await llamarRpc('salida_manual', {
    p_lote_id: d.loteId,
    p_cantidad: Number(d.cantidad),
    p_motivo: d.motivo,
    p_tipo: d.tipo,
  })
}

/** Kardex de un insumo (todos sus lotes) o de un solo lote, del más reciente al más antiguo. */
export function listarKardex(filtro: { insumoId: number; loteId?: number }): Promise<Movimiento[]> {
  let consulta = clienteSupabase()
    .from('movimiento_inventario')
    .select('*')
    .eq('insumo_id', filtro.insumoId)
  if (filtro.loteId !== undefined) consulta = consulta.eq('lote_id', filtro.loteId)
  return resolver(consulta.order('id', { ascending: false }).limit(200))
}

/** Todos los lotes de un insumo (con y sin stock) para filtrar el kardex. */
export function listarLotesDeInsumo(insumoId: number): Promise<Tables<'lote'>[]> {
  return resolver(clienteSupabase().from('lote').select('*').eq('insumo_id', insumoId).order('id'))
}

export type FilaReposicion = Tables<'v_lista_reposicion'>
export type FaltanteConsumo = Tables<'v_faltante_consumo'>

/** Filas abiertas (PENDIENTE y PEDIDO) de la lista de reposición. */
export function listarReposicionAbierta(): Promise<FilaReposicion[]> {
  return resolver(
    clienteSupabase()
      .from('v_lista_reposicion')
      .select('*')
      .in('estado', ['PENDIENTE', 'PEDIDO'])
      .order('nombre'),
  )
}

/** Lotes con stock en amarillo, rojo o vencidos. */
export function listarLotesEnAlerta(): Promise<LoteSemaforo[]> {
  return resolver(
    clienteSupabase()
      .from('v_lote_semaforo')
      .select('*')
      .in('semaforo', ['AMARILLO', 'ROJO', 'VENCIDO'])
      .gt('cantidad_disponible', 0)
      .order('fecha_caducidad'),
  )
}

export function listarFaltantesPendientes(): Promise<FaltanteConsumo[]> {
  return resolver(
    clienteSupabase()
      .from('v_faltante_consumo')
      .select('*')
      .eq('resuelto', false)
      .order('created_at'),
  )
}

/** Admin: agrega a la lista los insumos que quedaron bajo el mínimo sin movimiento (p. ej. por vencimiento). */
export async function revisarListaReposicion(): Promise<void> {
  await llamarRpc('revisar_lista_reposicion')
}

export async function marcarReposicionPedida(id: number): Promise<void> {
  await llamarRpc('marcar_reposicion_pedida', { p_id: id })
}
