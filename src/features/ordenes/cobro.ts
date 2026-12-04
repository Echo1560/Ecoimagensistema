/** Cálculo del panel de cobro (vista previa; el cálculo oficial lo hace SQL). Sin `number`. */
import {
  aCentavos,
  comparar,
  desdeCentavos,
  esMontoValido,
  restar,
  sumar,
  type Monto,
} from '@/lib/dinero'

export interface EntradaCobro {
  /** Total de la orden tras el descuento. */
  total: Monto
  /** Efectivo recibido del cliente (texto del formulario; vacío = 0). */
  efectivo: string
  /** Monto por transferencia (texto del formulario; vacío = 0). */
  transferencia: string
}

export interface ResultadoCobro {
  valido: boolean
  /** Efectivo que se registra como pago (recibido menos el vuelto). */
  efectivoAplicado: Monto
  transferencia: Monto
  /** Cambio a devolver al cliente. */
  vuelto: Monto
  /** Lo que queda por cobrar tras este cobro. */
  saldo: Monto
  error: string | null
}

const CERO = '0.00'

function leer(txt: string): Monto | null {
  const t = txt.trim().replace(',', '.')
  if (t === '') return CERO
  return esMontoValido(t) && aCentavos(t) >= 0n ? desdeCentavos(aCentavos(t)) : null
}

export function calcularCobro({ total, efectivo, transferencia }: EntradaCobro): ResultadoCobro {
  const vacio = { efectivoAplicado: CERO, transferencia: CERO, vuelto: CERO, saldo: total }
  const e = leer(efectivo)
  const t = leer(transferencia)
  if (e === null || t === null) {
    return { ...vacio, valido: false, error: 'Ingrese montos válidos (hasta 2 decimales).' }
  }
  if (comparar(t, total) > 0) {
    return {
      ...vacio,
      valido: false,
      error: 'La transferencia no puede superar el total a cobrar.',
    }
  }
  const porCobrarEnEfectivo = restar(total, t)
  // Lo recibido en efectivo por encima de lo que falta es vuelto.
  const aplicado = comparar(e, porCobrarEnEfectivo) > 0 ? porCobrarEnEfectivo : e
  const vuelto = restar(e, aplicado)
  const saldo = restar(total, sumar(aplicado, t))
  return {
    valido: true,
    efectivoAplicado: aplicado,
    transferencia: t,
    vuelto,
    saldo,
    error: null,
  }
}
