import type { EstudioBandeja } from '@/features/estudios/api'
import { agruparBandeja } from '@/features/estudios/bandeja'

export interface ResumenBandeja {
  pendientes: number
  enProceso: number
  porValidar: number
  completados: number
  atrasados: number
}

/** Cuenta la bandeja con la misma regla de la pantalla de origen (`agruparBandeja`). */
export function resumirBandeja(estudios: EstudioBandeja[]): ResumenBandeja {
  const g = agruparBandeja(estudios)
  return {
    pendientes: g.pendientes.length,
    enProceso: g.enProceso.length,
    porValidar: g.porValidar.length,
    completados: g.completados.length,
    atrasados: g.atrasados.length,
  }
}

/** Resultados listos para entregar: completados, atrasados incluidos (ya validados). */
export function listosParaEntregar(estudios: EstudioBandeja[]): number {
  return estudios.filter((e) => e.estado === 'COMPLETADO').length
}
