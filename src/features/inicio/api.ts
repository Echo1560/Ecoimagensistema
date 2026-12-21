import { clienteSupabase } from '@/lib/supabase'
import { cajaActual, listarSesiones, type CajaActual } from '@/features/caja/api'
import { cargarEstadoResultados, hoyEcuador, rangoDePeriodo } from '@/features/contabilidad/api'
import { listarBandeja, type EstudioBandeja } from '@/features/estudios/api'
import { cargarAlertas } from '@/features/inventario/alertas'
import { esperaPorArea } from '@/features/turnos/turnos'
import { listosParaEntregar, resumirBandeja, type ResumenBandeja } from './resumen'

/** Solo lecturas con las políticas RLS de cada pantalla de origen: nada nuevo en la base. */

async function turnosDelDia(): Promise<number> {
  const r = await clienteSupabase()
    .from('turno')
    .select('id', { count: 'exact', head: true })
    .eq('fecha', hoyEcuador())
  if (r.error) throw r.error
  return r.count ?? 0
}

async function bandejaCompleta(): Promise<EstudioBandeja[]> {
  return listarBandeja({ fecha: hoyEcuador() })
}

export interface InicioRecepcion {
  caja: CajaActual | null
  turnos: number
  listos: number
  /** Turnos pagados en espera por área (LAB, ECO, RX, DEN). */
  espera: Record<string, number>
}

async function esperaDelDia(): Promise<Record<string, number>> {
  const r = await clienteSupabase()
    .from('turno_dia')
    .select('area, estado')
    .eq('estado', 'EN_ESPERA')
  if (r.error) throw r.error
  return esperaPorArea(r.data ?? [])
}

export async function cargarInicioRecepcion(): Promise<InicioRecepcion> {
  const [caja, turnos, bandeja, espera] = await Promise.all([
    cajaActual(),
    turnosDelDia(),
    bandejaCompleta(),
    esperaDelDia(),
  ])
  return { caja, turnos, listos: listosParaEntregar(bandeja), espera }
}

export async function cargarInicioTecnico(): Promise<ResumenBandeja> {
  return resumirBandeja(await bandejaCompleta())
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
    cargarAlertas(false),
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
