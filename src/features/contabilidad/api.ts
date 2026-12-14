import { llamarRpc } from '@/lib/supabase'

/** El RPC devuelve numeric dentro de jsonb: llega como número. */
type Importe = string | number

export type Periodo = 'DIA' | 'SEMANA' | 'MES' | 'RANGO'

export interface EstadoResultados {
  desde: string
  hasta: string
  ingresos: { cobros: Importe; devoluciones: Importe; extraordinarios: Importe; total: Importe }
  egresos: {
    GASTOS_FIJOS: Importe
    INSUMOS_REACTIVOS: Importe
    MANTENIMIENTO: Importe
    CAJA_CHICA: Importe
    total: Importe
  }
  utilidad_neta: Importe
  cantidad_cobros: number
  cantidad_devoluciones: number
  cantidad_extraordinarios: number
}

export interface LineaCostoConsumo {
  insumo_id: number
  codigo: string
  nombre: string
  unidad: string
  categoria: string
  cantidad_consumo: Importe
  cantidad_merma: Importe
  cantidad_salida_manual: Importe
  costo_consumo: Importe
  costo_merma: Importe
  costo_salida_manual: Importe
  costo_total: Importe
  sin_costo: boolean
}

export interface CostoConsumo {
  desde: string
  hasta: string
  costo_total: Importe
  insumos_sin_costo: number
  lineas: LineaCostoConsumo[]
}

/** Fecha de hoy (AAAA-MM-DD) en la jornada de Ecuador. */
export function hoyEcuador(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil' }).format(new Date())
}

function aFecha(texto: string): Date {
  return new Date(`${texto}T00:00:00Z`)
}

function aTexto(f: Date): string {
  return f.toISOString().slice(0, 10)
}

/** Rango [desde, hasta] de un período que contiene `hoy` (semana lunes–domingo, mes calendario). */
export function rangoDePeriodo(periodo: Exclude<Periodo, 'RANGO'>, hoy: string): [string, string] {
  const f = aFecha(hoy)
  if (periodo === 'DIA') return [hoy, hoy]
  if (periodo === 'SEMANA') {
    const retroceso = (f.getUTCDay() + 6) % 7
    const lunes = new Date(f)
    lunes.setUTCDate(f.getUTCDate() - retroceso)
    const domingo = new Date(lunes)
    domingo.setUTCDate(lunes.getUTCDate() + 6)
    return [aTexto(lunes), aTexto(domingo)]
  }
  const primero = new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth(), 1))
  const ultimo = new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth() + 1, 0))
  return [aTexto(primero), aTexto(ultimo)]
}

export function cargarEstadoResultados(desde: string, hasta: string): Promise<EstadoResultados> {
  return llamarRpc('estado_resultados', {
    p_desde: desde,
    p_hasta: hasta,
  }) as unknown as Promise<EstadoResultados>
}

export function cargarCostoConsumo(desde: string, hasta: string): Promise<CostoConsumo> {
  return llamarRpc('costo_consumo', {
    p_desde: desde,
    p_hasta: hasta,
  }) as unknown as Promise<CostoConsumo>
}
