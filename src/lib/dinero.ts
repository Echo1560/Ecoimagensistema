/**
 * Dinero en TypeScript (ver docs/contratos.md, sección Dinero).
 *
 * - Un monto es un `string` decimal con punto: `"12.50"`, `"-0.30"`.
 * - Nunca se opera con `number`: internamente se usa `bigint` en centavos.
 * - La moneda es USD; se muestra con formato es-EC (`$1.234,50`).
 * - Los cálculos oficiales (totales, IVA, cuadre) se hacen en SQL. Este helper
 *   sirve para vistas previas, validación de formularios y formato.
 */

import { ErrorApp } from './errores'

/** Monto en USD como decimal en texto (máximo 2 decimales). */
export type Monto = string

const FORMATO_MONTO = /^-?\d+(?:\.\d{1,2})?$/
const FORMATO_CANTIDAD = /^-?\d+(?:\.\d{1,3})?$/

function montoInvalido(valor: unknown): ErrorApp {
  return new ErrorApp('DATO_INVALIDO', `El monto "${String(valor)}" no es válido.`)
}

/**
 * Normaliza un monto recibido de la API o de un formulario.
 * Acepta `number` solo en la frontera (PostgREST serializa `numeric` como número
 * JSON; para `NUMERIC(12,2)` la conversión es exacta) y lo pasa a `string`.
 */
export function aMonto(valor: string | number): Monto {
  return desdeCentavos(aCentavos(valor))
}

/** Convierte un monto a centavos enteros. */
export function aCentavos(valor: string | number): bigint {
  let txt: string
  if (typeof valor === 'number') {
    if (!Number.isFinite(valor)) throw montoInvalido(valor)
    txt = String(valor)
    if (/e/i.test(txt)) throw montoInvalido(valor)
  } else {
    txt = valor.trim()
  }
  if (!FORMATO_MONTO.test(txt)) throw montoInvalido(valor)

  const negativo = txt.startsWith('-')
  const [entero = '0', fraccion = ''] = (negativo ? txt.slice(1) : txt).split('.')
  const centavos = BigInt(entero) * 100n + BigInt(fraccion.padEnd(2, '0'))
  return negativo ? -centavos : centavos
}

/** Convierte centavos enteros a monto con exactamente 2 decimales. */
export function desdeCentavos(centavos: bigint): Monto {
  const negativo = centavos < 0n
  const abs = negativo ? -centavos : centavos
  const entero = abs / 100n
  const fraccion = (abs % 100n).toString().padStart(2, '0')
  return `${negativo ? '-' : ''}${entero}.${fraccion}`
}

export function sumar(...montos: (string | number)[]): Monto {
  return desdeCentavos(montos.reduce<bigint>((acc, m) => acc + aCentavos(m), 0n))
}

export function restar(a: string | number, b: string | number): Monto {
  return desdeCentavos(aCentavos(a) - aCentavos(b))
}

/**
 * Multiplica un monto por una cantidad (hasta 3 decimales, como `NUMERIC(12,3)`)
 * y redondea a centavos alejándose de cero en el medio, igual que `round()` de Postgres.
 */
export function multiplicar(monto: string | number, cantidad: string | number): Monto {
  const txt = typeof cantidad === 'number' ? String(cantidad) : cantidad.trim()
  if (!FORMATO_CANTIDAD.test(txt)) {
    throw new ErrorApp('DATO_INVALIDO', `La cantidad "${String(cantidad)}" no es válida.`)
  }
  const negativo = txt.startsWith('-')
  const [entero = '0', fraccion = ''] = (negativo ? txt.slice(1) : txt).split('.')
  const milesimas = BigInt(entero) * 1000n + BigInt(fraccion.padEnd(3, '0'))

  // centavos * milésimas → unidades de 1/1000 de centavo.
  const producto = aCentavos(monto) * (negativo ? -milesimas : milesimas)
  const abs = producto < 0n ? -producto : producto
  const redondeado = (abs + 500n) / 1000n
  return desdeCentavos(producto < 0n ? -redondeado : redondeado)
}

/** -1 si a < b, 0 si son iguales, 1 si a > b. */
export function comparar(a: string | number, b: string | number): -1 | 0 | 1 {
  const x = aCentavos(a)
  const y = aCentavos(b)
  return x < y ? -1 : x > y ? 1 : 0
}

export function esCero(monto: string | number): boolean {
  return aCentavos(monto) === 0n
}

/** true si el texto es un monto válido (útil para validar formularios). */
export function esMontoValido(valor: string): boolean {
  return FORMATO_MONTO.test(valor.trim())
}

const FORMATO_USD = new Intl.NumberFormat('es-EC', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

/** Formato para mostrar: `"1234.5"` → `"$1.234,50"`, `"-0.3"` → `"-$0,30"`. */
export function formatearUSD(monto: string | number): string {
  const normal = aMonto(monto)
  const negativo = normal.startsWith('-')
  // Intl recibe el decimal como texto: no pasa por punto flotante.
  const txt = FORMATO_USD.format((negativo ? normal.slice(1) : normal) as `${number}`)
  return negativo ? `-${txt}` : txt
}
