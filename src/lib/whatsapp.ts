/**
 * Enlaces de WhatsApp (M6-03, RF-37). Sin API de pago: se abre `wa.me` con el
 * mensaje listo y la persona de Recepción confirma el envío.
 */

/**
 * Celular ecuatoriano a formato internacional sin `+` (0991234567 → 593991234567).
 * Acepta espacios, guiones, paréntesis, `+593…`, `00593…` y `593…`. `null` si no
 * es un celular válido (09 + 8 dígitos).
 */
export function normalizarCelularEC(telefono: string): string | null {
  let d = telefono.replace(/[^\d+]/g, '')
  if (d.startsWith('+')) d = d.slice(1)
  else if (d.startsWith('00')) d = d.slice(2)
  d = d.replace(/\D/g, '')
  if (d.startsWith('593')) d = d.slice(3)
  else if (d.startsWith('0')) d = d.slice(1)
  return /^9\d{8}$/.test(d) ? `593${d}` : null
}

/** `https://wa.me/<número>?text=<mensaje>`; `null` si el celular no es válido. */
export function urlWhatsApp(telefono: string, mensaje: string): string | null {
  const numero = normalizarCelularEC(telefono)
  return numero ? `https://wa.me/${numero}?text=${encodeURIComponent(mensaje)}` : null
}

const NEGOCIO = 'Ecoimagen Rocafuerte'

export function mensajeTurno(
  paciente: string,
  codigoOrden: string,
  turnos: { codigo: string; nombreArea: string }[],
): string {
  const lista = turnos.map((t) => `${t.nombreArea}: turno ${t.codigo}`).join('; ')
  return `Hola ${paciente}, le saludamos de ${NEGOCIO}. Su orden ${codigoOrden}: ${lista}.`
}

export function mensajeResultados(paciente: string, codigoOrden: string, enlace: string): string {
  return (
    `Hola ${paciente}, le saludamos de ${NEGOCIO}. Sus resultados de la orden ${codigoOrden} ` +
    `están listos. Ábralos con este enlace y confirme su fecha de nacimiento (vale 7 días): ${enlace}`
  )
}
