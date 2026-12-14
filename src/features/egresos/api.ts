import { clienteSupabase, llamarRpc, resolver } from '@/lib/supabase'
import type { Tables } from '@/types/db'

export type CategoriaEgreso = 'GASTOS_FIJOS' | 'INSUMOS_REACTIVOS' | 'MANTENIMIENTO' | 'CAJA_CHICA'
export type FormaPago = 'EFECTIVO' | 'TRANSFERENCIA'

export type Egreso = Tables<'egreso'> & { proveedor: { nombre: string } | null }
export type IngresoExtraordinario = Tables<'ingreso_extraordinario'>

export const CATEGORIAS: readonly CategoriaEgreso[] = [
  'GASTOS_FIJOS',
  'INSUMOS_REACTIVOS',
  'MANTENIMIENTO',
  'CAJA_CHICA',
]

export const ETIQUETA_CATEGORIA: Record<string, string> = {
  GASTOS_FIJOS: 'Gastos fijos',
  INSUMOS_REACTIVOS: 'Insumos y reactivos',
  MANTENIMIENTO: 'Mantenimiento',
  CAJA_CHICA: 'Caja chica',
}

export const ETIQUETA_FORMA_PAGO: Record<string, string> = {
  EFECTIVO: 'Efectivo',
  TRANSFERENCIA: 'Transferencia',
}

export interface FiltroMovimientos {
  desde: string
  hasta: string
  estado: 'VIGENTES' | 'ANULADOS' | 'TODOS'
}

export interface DatosEgreso {
  categoria: CategoriaEgreso
  concepto: string
  monto: string
  formaPago: FormaPago
  fechaPago: string
  proveedorId: number | null
  comprobante: string
  ruc: string
}

export interface DatosIngreso {
  concepto: string
  monto: string
  formaPago: FormaPago
  fecha: string
  referencia: string
}

/** Fecha de hoy (AAAA-MM-DD) en la jornada de Ecuador. */
export function hoyEcuador(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil' }).format(new Date())
}

export function listarEgresos(f: FiltroMovimientos, categoria: string): Promise<Egreso[]> {
  let q = clienteSupabase().from('egreso').select('*, proveedor(nombre)')
  if (f.estado === 'VIGENTES') q = q.is('anulado_at', null)
  if (f.estado === 'ANULADOS') q = q.not('anulado_at', 'is', null)
  if (f.desde) q = q.gte('fecha_pago', f.desde)
  if (f.hasta) q = q.lte('fecha_pago', f.hasta)
  if (categoria) q = q.eq('categoria', categoria)
  return resolver(
    q.order('fecha_pago', { ascending: false }).order('id', { ascending: false }).limit(200),
  ) as Promise<Egreso[]>
}

export function listarIngresos(f: FiltroMovimientos): Promise<IngresoExtraordinario[]> {
  let q = clienteSupabase().from('ingreso_extraordinario').select('*')
  if (f.estado === 'VIGENTES') q = q.is('anulado_at', null)
  if (f.estado === 'ANULADOS') q = q.not('anulado_at', 'is', null)
  if (f.desde) q = q.gte('fecha', f.desde)
  if (f.hasta) q = q.lte('fecha', f.hasta)
  return resolver(
    q.order('fecha', { ascending: false }).order('id', { ascending: false }).limit(200),
  )
}

export function listarProveedoresActivos(): Promise<Tables<'proveedor'>[]> {
  return resolver(
    clienteSupabase().from('proveedor').select('*').eq('activo', true).order('nombre'),
  )
}

export async function registrarEgreso(d: DatosEgreso): Promise<void> {
  const caja = d.categoria === 'CAJA_CHICA'
  await llamarRpc('registrar_egreso', {
    p_categoria: d.categoria,
    p_concepto: d.concepto.trim(),
    p_monto: Number(d.monto),
    p_forma_pago: caja ? 'EFECTIVO' : d.formaPago,
    ...(!caja && d.fechaPago ? { p_fecha_pago: d.fechaPago } : {}),
    ...(!caja && d.proveedorId !== null ? { p_proveedor_id: d.proveedorId } : {}),
    ...(d.comprobante.trim() ? { p_comprobante: d.comprobante.trim() } : {}),
    ...(d.ruc.trim() ? { p_ruc: d.ruc.trim() } : {}),
  })
}

export async function anularEgreso(id: number, motivo: string): Promise<void> {
  await llamarRpc('anular_egreso', { p_egreso_id: id, p_motivo: motivo.trim() })
}

export async function registrarIngreso(d: DatosIngreso): Promise<void> {
  const efectivo = d.formaPago === 'EFECTIVO'
  await llamarRpc('registrar_ingreso_extraordinario', {
    p_concepto: d.concepto.trim(),
    p_monto: Number(d.monto),
    p_forma_pago: d.formaPago,
    ...(!efectivo && d.fecha ? { p_fecha: d.fecha } : {}),
    ...(!efectivo && d.referencia.trim() ? { p_referencia: d.referencia.trim() } : {}),
  })
}

export async function anularIngreso(id: number, motivo: string): Promise<void> {
  await llamarRpc('anular_ingreso_extraordinario', { p_ingreso_id: id, p_motivo: motivo.trim() })
}
