import type { Cita } from './api'

export const AREAS_AGENDA = [
  { codigo: 'ECO', nombre: 'Ecografía' },
  { codigo: 'RX', nombre: 'Radiología Ósea' },
] as const

export const DIAS_SEMANA = [
  'Lunes',
  'Martes',
  'Miércoles',
  'Jueves',
  'Viernes',
  'Sábado',
  'Domingo',
] as const

export const ETIQUETA_ESTADO_CITA: Record<string, string> = {
  AGENDADA: 'Agendada',
  CONFIRMADA: 'Confirmada',
  LLEGO: 'Llegó',
  NO_ASISTIO: 'No asistió',
  CANCELADA: 'Cancelada',
}

/** Estados que ocupan el cupo (los demás lo liberan). */
export const ESTADOS_ACTIVOS = ['AGENDADA', 'CONFIRMADA', 'LLEGO']

export function citaActiva(c: Pick<Cita, 'estado'>): boolean {
  return ESTADOS_ACTIVOS.includes(c.estado)
}

/** Estados a los que se puede pasar desde el actual (espeja `cambiar_estado_cita`). */
export function siguientesEstados(c: Pick<Cita, 'estado' | 'orden_id'>): string[] {
  if (c.orden_id !== null) return []
  if (c.estado === 'AGENDADA') return ['CONFIRMADA', 'LLEGO', 'NO_ASISTIO', 'CANCELADA']
  if (c.estado === 'CONFIRMADA') return ['LLEGO', 'NO_ASISTIO', 'CANCELADA']
  if (c.estado === 'LLEGO') return ['NO_ASISTIO', 'CANCELADA']
  return []
}

/** «Llegó → Crear orden» está disponible mientras la cita siga viva y sin orden. */
export function puedeCrearOrden(c: Pick<Cita, 'estado' | 'orden_id'>): boolean {
  return c.orden_id === null && ESTADOS_ACTIVOS.includes(c.estado)
}

const MS_DIA = 86_400_000

function partes(fecha: string): number[] {
  return fecha.split('-').map(Number)
}

/** Suma días a una fecha AAAA-MM-DD sin depender de la zona horaria. */
export function sumarDias(fecha: string, dias: number): string {
  const [a, m, d] = partes(fecha)
  return new Date(Date.UTC(a!, m! - 1, d!) + dias * MS_DIA).toISOString().slice(0, 10)
}

/** Día de la semana ISO: 1 = lunes … 7 = domingo. */
export function diaIso(fecha: string): number {
  const [a, m, d] = partes(fecha)
  const dow = new Date(Date.UTC(a!, m! - 1, d!)).getUTCDay()
  return dow === 0 ? 7 : dow
}

/** Los siete días (lunes a domingo) de la semana que contiene la fecha. */
export function diasDeSemana(fecha: string): string[] {
  const lunes = sumarDias(fecha, 1 - diaIso(fecha))
  return Array.from({ length: 7 }, (_, i) => sumarDias(lunes, i))
}

function formatear(fecha: string, opciones: Intl.DateTimeFormatOptions): string {
  const [a, m, d] = partes(fecha)
  return new Intl.DateTimeFormat('es-EC', { timeZone: 'UTC', ...opciones }).format(
    new Date(Date.UTC(a!, m! - 1, d!)),
  )
}

export function fechaLarga(fecha: string): string {
  return formatear(fecha, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
}

export function fechaCorta(fecha: string): string {
  return formatear(fecha, { weekday: 'short', day: 'numeric', month: 'short' })
}

/** `08:30:00` → `08:30`. */
export function horaCorta(hora: string): string {
  return hora.slice(0, 5)
}

/** Agrupa las citas por fecha. */
export function citasPorFecha(citas: Cita[]): Record<string, Cita[]> {
  const r: Record<string, Cita[]> = {}
  for (const c of citas) (r[c.fecha] ??= []).push(c)
  return r
}

/** Texto del recordatorio manual por WhatsApp. */
export function mensajeCita(
  paciente: string,
  area: string,
  servicio: string,
  fecha: string,
  hora: string,
): string {
  return (
    `Hola ${paciente}, le saludamos de Ecoimagen Rocafuerte. Le recordamos su cita de ${area} ` +
    `(${servicio}) el ${fechaLarga(fecha)} a las ${horaCorta(hora)}. ` +
    `Si no puede asistir, avísenos para reagendar.`
  )
}
