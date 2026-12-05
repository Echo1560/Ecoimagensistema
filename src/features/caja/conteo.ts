import { aCentavos, desdeCentavos, multiplicar, sumar, type Monto } from '@/lib/dinero'
import type { LineaConteo, TipoDenominacion } from './api'

export interface Denominacion {
  tipo: TipoDenominacion
  valor: string
  etiqueta: string
}

/** Las 13 denominaciones del arqueo (USD), de mayor a menor. */
export const DENOMINACIONES: readonly Denominacion[] = [
  ...['100', '50', '20', '10', '5', '2', '1'].map((v) => ({
    tipo: 'BILLETE' as const,
    valor: v,
    etiqueta: `Billete de $${v}`,
  })),
  { tipo: 'MONEDA', valor: '1', etiqueta: 'Moneda de $1' },
  { tipo: 'MONEDA', valor: '0.50', etiqueta: 'Moneda de 50 ¢' },
  { tipo: 'MONEDA', valor: '0.25', etiqueta: 'Moneda de 25 ¢' },
  { tipo: 'MONEDA', valor: '0.10', etiqueta: 'Moneda de 10 ¢' },
  { tipo: 'MONEDA', valor: '0.05', etiqueta: 'Moneda de 5 ¢' },
  { tipo: 'MONEDA', valor: '0.01', etiqueta: 'Moneda de 1 ¢' },
]

export const clave = (d: Denominacion) => `${d.tipo}-${d.valor}`

/** Cantidad entera válida (0–100000); vacío cuenta 0; null si el texto no es válido. */
export function cantidadValida(txt: string): number | null {
  const t = txt.trim()
  if (t === '') return 0
  if (!/^\d{1,6}$/.test(t)) return null
  const n = Number(t)
  return n <= 100000 ? n : null
}

export function subtotal(d: Denominacion, cantidad: number): Monto {
  return multiplicar(d.valor, String(cantidad))
}

export function totalContado(cantidades: Record<string, number>): Monto {
  return sumar('0', ...DENOMINACIONES.map((d) => subtotal(d, cantidades[clave(d)] ?? 0)))
}

export function aLineas(cantidades: Record<string, number>): LineaConteo[] {
  return DENOMINACIONES.map((d) => ({
    tipo: d.tipo,
    denominacion: d.valor,
    cantidad: cantidades[clave(d)] ?? 0,
  }))
}

/** contado − esperado: negativa = faltante, positiva = sobrante. */
export function diferencia(contado: Monto, esperado: Monto): Monto {
  return desdeCentavos(aCentavos(contado) - aCentavos(esperado))
}

export type Resultado = 'FALTANTE' | 'SOBRANTE' | 'CUADRA'
export function resultado(dif: Monto): Resultado {
  const c = aCentavos(dif)
  return c < 0n ? 'FALTANTE' : c > 0n ? 'SOBRANTE' : 'CUADRA'
}
