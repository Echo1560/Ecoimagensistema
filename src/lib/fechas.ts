/**
 * Fechas en pantalla, siempre con la hora de Ecuador sea cual sea la del equipo.
 * No se usa para lo que viaja a la base ni para los impresos.
 */
const ZONA = 'America/Guayaquil'
const SIN_FECHA = '—'
const SOLO_FECHA = /^(\d{4})-(\d{2})-(\d{2})$/

export type ValorFecha = string | Date | null | undefined

/** `AAAA-MM-DD` es un día, no un instante: se ancla al mediodía para que la zona no lo cambie. */
function aInstante(valor: ValorFecha): Date | null {
  if (!valor) return null
  const d =
    typeof valor === 'string' && SOLO_FECHA.test(valor)
      ? new Date(`${valor}T12:00:00-05:00`)
      : new Date(valor)
  return Number.isNaN(d.getTime()) ? null : d
}

const CORTA = new Intl.DateTimeFormat('es-EC', {
  timeZone: ZONA,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
})
const HORA = new Intl.DateTimeFormat('es-EC', {
  timeZone: ZONA,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})
const LARGA = new Intl.DateTimeFormat('es-EC', {
  timeZone: ZONA,
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})

/** `24/12/2026` */
export function formatearFecha(valor: ValorFecha): string {
  const d = aInstante(valor)
  return d ? CORTA.format(d) : SIN_FECHA
}

/** `24/12/2026 14:05` */
export function formatearFechaHora(valor: ValorFecha): string {
  const d = aInstante(valor)
  return d ? `${CORTA.format(d)} ${HORA.format(d)}` : SIN_FECHA
}

/** `jueves, 24 de diciembre de 2026` */
export function formatearFechaLarga(valor: ValorFecha): string {
  const d = aInstante(valor)
  return d ? LARGA.format(d) : SIN_FECHA
}
