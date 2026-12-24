import { cajaActual, listarSesiones, type CajaActual } from '@/features/caja/api'
import { cargarEstadoResultados, hoyEcuador, rangoDePeriodo } from '@/features/contabilidad/api'
import { listarBandeja } from '@/features/estudios/api'
import { cargarAlertas } from '@/features/inventario/alertas'
import { listarTurnosDia } from '@/features/turnos/api'
import { contarTurnos, esperaPorArea } from '@/features/turnos/turnos'
import { resumirBandeja, type ResumenBandeja } from './resumen'

/**
 * Cada cifra sale de la misma consulta y la misma cuenta que la pantalla a la que lleva su
 * tarjeta: así el número de la tarjeta es el de los registros que se ven al entrar.
 */

export interface InicioRecepcion {
  caja: CajaActual | null
  turnos: number
  enEspera: number
  /** Turnos con todos sus resultados listos. */
  listos: number
  /** Turnos pagados en espera por área (LAB, ECO, RX, DEN). */
  espera: Record<string, number>
}

export async function cargarInicioRecepcion(): Promise<InicioRecepcion> {
  const [caja, turnos] = await Promise.all([cajaActual(), listarTurnosDia()])
  const c = contarTurnos(turnos)
  return {
    caja,
    turnos: c.total,
    enEspera: c.enEspera,
    listos: c.listos,
    espera: esperaPorArea(turnos),
  }
}

export async function cargarInicioTecnico(): Promise<ResumenBandeja> {
  return resumirBandeja(await listarBandeja({ fecha: hoyEcuador() }))
}

export interface InicioAdmin {
  ingresosDia: string
  ingresosSemana: string
  alertas: { lotes: number; reposicion: number; faltantes: number }
  cajasAbiertas: number
}

export async function cargarInicioAdmin(): Promise<InicioAdmin> {
  const hoy = hoyEcuador()
  const [semDesde, semHasta] = rangoDePeriodo('SEMANA', hoy)
  const [dia, semana, alertas, sesiones] = await Promise.all([
    cargarEstadoResultados(hoy, hoy),
    cargarEstadoResultados(semDesde, semHasta),
    // Con `true`, como la pantalla de Alertas: recoge antes los insumos que bajaron del mínimo.
    cargarAlertas(true),
    listarSesiones(),
  ])
  return {
    ingresosDia: String(dia.ingresos.total),
    ingresosSemana: String(semana.ingresos.total),
    alertas: {
      lotes: alertas.lotes.length,
      reposicion: alertas.reposicion.length,
      faltantes: alertas.faltantes.length,
    },
    cajasAbiertas: sesiones.filter((s) => s.estado !== 'CERRADA').length,
  }
}
