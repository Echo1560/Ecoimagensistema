import type { EstadoEstudio } from '@/components/ui/badge-estado'
import type { TurnoDia } from './api'

export const AREAS_TURNO = [
  { codigo: 'LAB', nombre: 'Laboratorio' },
  { codigo: 'ECO', nombre: 'Ecografía' },
  { codigo: 'RX', nombre: 'Radiología Ósea' },
  { codigo: 'DEN', nombre: 'Radiología Dental' },
] as const

export const ESTADOS_TURNO = [
  { codigo: 'EN_ESPERA', etiqueta: 'En espera' },
  { codigo: 'EN_ATENCION', etiqueta: 'En atención' },
  { codigo: 'LISTO', etiqueta: 'Listo' },
  { codigo: 'ENTREGADO', etiqueta: 'Entregado' },
  { codigo: 'POR_PAGAR', etiqueta: 'Por pagar' },
  { codigo: 'ANULADO', etiqueta: 'Anulado' },
] as const

export const ETIQUETA_ESTADO_TURNO: Record<string, string> = Object.fromEntries(
  ESTADOS_TURNO.map((e) => [e.codigo, e.etiqueta]),
)

/** Filtro propio de la pantalla: en la base, un ausente conserva el estado que tenía. */
export const AUSENTE = 'NO_SE_PRESENTO'

/** Color de la insignia (se reutilizan los de estudio); el texto siempre dice el estado. */
export const ESTILO_ESTADO_TURNO: Record<string, EstadoEstudio> = {
  EN_ESPERA: 'pendiente',
  EN_ATENCION: 'en_proceso',
  LISTO: 'completado',
  ENTREGADO: 'completado',
  POR_PAGAR: 'por_validar',
  ANULADO: 'anulado',
}

export interface FiltrosTurno {
  area: string
  estado: string
  texto: string
}

function normalizar(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
}

/** Un ausente solo cuenta como ausente: así el filtro muestra lo mismo que dice su contador. */
function cumpleEstado(t: TurnoDia, estado: string): boolean {
  if (!estado) return true
  if (t.no_se_presento_at) return estado === AUSENTE
  return t.estado === estado
}

/** Filtra por área y estado exactos y busca el texto en turno, paciente y cédula. */
export function filtrarTurnos(turnos: TurnoDia[], f: FiltrosTurno): TurnoDia[] {
  const q = normalizar(f.texto)
  return turnos.filter((t) => {
    if (f.area && t.area !== f.area) return false
    if (!cumpleEstado(t, f.estado)) return false
    if (!q) return true
    const campo = normalizar(
      `${t.turno} ${t.paciente_apellidos} ${t.paciente_nombres} ${t.paciente_identificacion}`,
    )
    return q.split(/\s+/).every((p) => campo.includes(p))
  })
}

export interface Contadores {
  total: number
  enEspera: number
  enAtencion: number
  listos: number
  entregados: number
  porPagar: number
  ausentes: number
}

export function contarTurnos(turnos: TurnoDia[]): Contadores {
  const n = (e: string) => turnos.filter((t) => cumpleEstado(t, e)).length
  return {
    total: turnos.length,
    enEspera: n('EN_ESPERA'),
    enAtencion: n('EN_ATENCION'),
    listos: n('LISTO'),
    entregados: n('ENTREGADO'),
    porPagar: n('POR_PAGAR'),
    ausentes: n(AUSENTE),
  }
}

export interface ColumnaCola {
  area: string
  nombre: string
  enAtencion: TurnoDia[]
  enEspera: TurnoDia[]
  porPagar: TurnoDia[]
  atendidos: TurnoDia[]
  /** «No se presentó»: fuera de la cola, con opción de deshacer. */
  ausentes: TurnoDia[]
}

/** Una columna por área: En atención, En espera (solo pagados) por número, Por pagar y ya atendidos. */
export function armarCola(turnos: TurnoDia[]): ColumnaCola[] {
  return AREAS_TURNO.map(({ codigo, nombre }) => {
    const delArea = turnos
      .filter((t) => t.area === codigo && !t.no_se_presento_at)
      .sort((a, b) => a.numero - b.numero)
    const ausentes = turnos
      .filter((t) => t.area === codigo && t.no_se_presento_at)
      .sort((a, b) => a.numero - b.numero)
    const de = (...estados: string[]) => delArea.filter((t) => estados.includes(t.estado ?? ''))
    return {
      area: codigo,
      nombre,
      enAtencion: de('EN_ATENCION'),
      enEspera: de('EN_ESPERA'),
      porPagar: de('POR_PAGAR'),
      atendidos: de('LISTO', 'ENTREGADO', 'ANULADO'),
      ausentes,
    }
  })
}

export function horaTurno(iso: string): string {
  return new Date(iso).toLocaleTimeString('es-EC', {
    timeZone: 'America/Guayaquil',
    hour: '2-digit',
    minute: '2-digit',
  })
}

/** Minutos de espera desde los que el turno se pone ámbar y rojo. */
export const ESPERA_AMBAR_MIN = 20
export const ESPERA_ROJO_MIN = 40

/** Colores por área (tokens `--area-*` de index.css; en impresión salen en blanco y negro). */
export const CLASE_AREA: Record<string, string> = {
  LAB: 'bg-area-lab text-area-lab-fg',
  ECO: 'bg-area-eco text-area-eco-fg',
  RX: 'bg-area-rx text-area-rx-fg',
  DEN: 'bg-area-den text-area-den-fg',
}

/** «Llamado hace X min», o `null` si nunca se llamó. */
export function llamadoHace(t: Pick<TurnoDia, 'llamado_at'>, ahora: number): string | null {
  if (!t.llamado_at) return null
  const min = Math.max(0, Math.floor((ahora - new Date(t.llamado_at).getTime()) / 60_000))
  return min < 1 ? 'Llamado hace menos de 1 min' : `Llamado hace ${min} min`
}

const SIN_ESPERA = ['ENTREGADO', 'ANULADO']

export type NivelEspera = 'normal' | 'ambar' | 'rojo'

export interface Espera {
  minutos: number
  nivel: NivelEspera
}

/** Minutos desde que se creó el turno; `null` si ya no corre (entregado o anulado). */
export function esperaDe(t: Pick<TurnoDia, 'hora' | 'estado'>, ahora: number): Espera | null {
  if (SIN_ESPERA.includes(t.estado ?? '')) return null
  const minutos = Math.max(0, Math.floor((ahora - new Date(t.hora).getTime()) / 60_000))
  const nivel =
    minutos >= ESPERA_ROJO_MIN ? 'rojo' : minutos >= ESPERA_AMBAR_MIN ? 'ambar' : 'normal'
  return { minutos, nivel }
}

export function listosParaEntregar(turnos: TurnoDia[]): TurnoDia[] {
  return turnos.filter((t) => t.estado === 'LISTO')
}

/** «En espera» (solo pagados) por área, para la tarjeta del Inicio. */
export function esperaPorArea(
  turnos: (Pick<TurnoDia, 'area' | 'estado'> & { no_se_presento_at?: string | null })[],
): Record<string, number> {
  const r: Record<string, number> = { LAB: 0, ECO: 0, RX: 0, DEN: 0 }
  for (const t of turnos)
    if (t.estado === 'EN_ESPERA' && !t.no_se_presento_at) r[t.area] = (r[t.area] ?? 0) + 1
  return r
}
