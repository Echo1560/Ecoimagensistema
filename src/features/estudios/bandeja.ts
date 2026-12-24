import type { EstudioBandeja, EstadoDestino } from './api'

export const ETIQUETA_ESTADO_ESTUDIO: Record<string, string> = {
  PENDIENTE: 'Pendiente',
  EN_PROCESO: 'En proceso',
  POR_VALIDAR: 'Por validar',
  COMPLETADO: 'Completado',
  ENTREGADO: 'Entregado',
  ANULADO: 'Anulado',
}

export interface GruposBandeja {
  atrasados: EstudioBandeja[]
  pendientes: EstudioBandeja[]
  enProceso: EstudioBandeja[]
  porValidar: EstudioBandeja[]
  completados: EstudioBandeja[]
}

/**
 * Reparte los estudios en las columnas de la bandeja. Nunca muestra `ANULADO`.
 * Un estudio atrasado aparece en "Atrasados" y no se repite en su estado.
 */
export function agruparBandeja(estudios: EstudioBandeja[], turno = ''): GruposBandeja {
  const g: GruposBandeja = {
    atrasados: [],
    pendientes: [],
    enProceso: [],
    porValidar: [],
    completados: [],
  }
  const buscado = turno.trim().toUpperCase()
  for (const e of estudios) {
    if (e.estado === 'ANULADO') continue
    if (buscado && !(e.turno ?? '').toUpperCase().includes(buscado)) continue
    if (e.atrasado) g.atrasados.push(e)
    else if (e.estado === 'PENDIENTE') g.pendientes.push(e)
    else if (e.estado === 'EN_PROCESO') g.enProceso.push(e)
    else if (e.estado === 'POR_VALIDAR') g.porValidar.push(e)
    else if (e.estado === 'COMPLETADO') g.completados.push(e)
  }
  return g
}

export interface AccionEstado {
  etiqueta: string
  destino: EstadoDestino
}

/** Botones de cambio de estado por estado actual. El backend aplica las reglas y los permisos. */
export function accionesDe(estado: string): AccionEstado[] {
  switch (estado) {
    case 'PENDIENTE':
      return [{ etiqueta: 'Iniciar', destino: 'EN_PROCESO' }]
    case 'EN_PROCESO':
      return [{ etiqueta: 'Enviar a validar', destino: 'POR_VALIDAR' }]
    case 'POR_VALIDAR':
      return [{ etiqueta: 'Devolver a en proceso', destino: 'EN_PROCESO' }]
    case 'COMPLETADO':
      return [{ etiqueta: 'Marcar entregado', destino: 'ENTREGADO' }]
    default:
      return []
  }
}

/** Pantalla en la que sigue el trabajo de un estudio ya iniciado. */
export function pasoDe(
  e: Pick<EstudioBandeja, 'id' | 'area' | 'estado'>,
): { ruta: string; etiqueta: string; principal: boolean } | null {
  const lab = e.area === 'LAB'
  const ruta = lab ? `/laboratorio/${e.id}` : `/informe/${e.id}`
  switch (e.estado) {
    case 'EN_PROCESO':
      return { ruta, etiqueta: lab ? 'Ingresar resultados' : 'Redactar informe', principal: true }
    case 'POR_VALIDAR':
      return { ruta, etiqueta: lab ? 'Revisar y validar' : 'Ver informe', principal: lab }
    case 'COMPLETADO':
      return { ruta, etiqueta: 'Ver informe', principal: false }
    default:
      return null
  }
}
