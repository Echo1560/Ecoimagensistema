import { llamarRpc } from '@/lib/supabase'
import { hoyEcuador } from '@/features/contabilidad/api'

/** numeric dentro de jsonb: llega como número (montos con 2 decimales). */
type Importe = string | number

export type PeriodoPanel = 'HOY' | 'SEMANA' | 'MES' | 'ANIO' | 'RANGO'

export interface Comparativo {
  actual: Importe
  anterior: Importe
  diferencia: Importe
  /** `null` si el valor anterior es 0. */
  porcentaje: number | null
}

export interface IngresoArea {
  area: string
  nombre: string
  monto: Importe
  porcentaje: number
}

export interface PuntoTendencia {
  fecha: string
  hasta: string
  ingresos: Importe
  estudios: number
}

export interface ServicioTop {
  servicio_id: number
  codigo: string
  nombre: string
  area: string
  cantidad: number
  monto: Importe
}

export interface FormaPagoPanel {
  metodo: string
  cobros: Importe
  cantidad_cobros: number
  devoluciones: Importe
  extraordinarios: Importe
  neto: Importe
  porcentaje: number
}

export interface EgresoCategoria {
  categoria: string
  monto: Importe
  cantidad: number
  porcentaje: number
}

export interface MontoCantidad {
  monto: Importe
  cantidad: number
}

export interface ControlPanel {
  descuentos: MontoCantidad
  anulaciones: MontoCantidad
  devoluciones: MontoCantidad
  pagos_anulados: MontoCantidad
  arqueos: {
    cierres: number
    con_diferencia: number
    faltante: Importe
    sobrante: Importe
    neto: Importe
    detalle: {
      sesion_id: number
      jornada: string
      cajero: string
      diferencia: Importe
      cerrado_at: string
    }[]
  }
  cajas_abiertas: {
    sesion_id: number
    cajero: string
    jornada: string
    estado: string
    abierta_at: string
    de_dias_anteriores: boolean
  }[]
}

export interface OperacionArea {
  area: string
  nombre: string
  pendientes: number
  en_proceso: number
  por_validar: number
  listos_entrega: number
  atrasados: number
}

export interface PanelNegocio {
  desde: string
  hasta: string
  anterior: { desde: string; hasta: string }
  generado_at: string
  cifras: {
    ingresos: Comparativo
    egresos: Comparativo
    utilidad: Comparativo
    estudios: Comparativo
    ordenes: Comparativo
    ticket_promedio: Comparativo
  }
  ingresos_por_area: IngresoArea[]
  tendencia: { granularidad: 'dia' | 'mes'; puntos: PuntoTendencia[] }
  top_servicios: { por_monto: ServicioTop[]; por_cantidad: ServicioTop[] }
  formas_pago: FormaPagoPanel[]
  egresos_por_categoria: EgresoCategoria[]
  control: ControlPanel
  pacientes: { atendidos: number; nuevos: number; recurrentes: number }
  operacion: {
    estudios_por_area: OperacionArea[]
    inventario: {
      lotes_vencidos: number
      lotes_por_vencer: number
      reposicion_pendiente: number
      reposicion_pedida: number
      bajo_minimo: number
      faltantes: number
    }
  }
}

export function cargarPanelNegocio(desde: string, hasta: string): Promise<PanelNegocio> {
  return llamarRpc('panel_negocio', {
    p_desde: desde,
    p_hasta: hasta,
  }) as unknown as Promise<PanelNegocio>
}

/** Rango [desde, hasta] del período que contiene `hoy` (semana lunes–domingo, mes y año calendario). */
export function rangoPanel(periodo: Exclude<PeriodoPanel, 'RANGO'>, hoy: string): [string, string] {
  const [a = 0, m = 1, d = 1] = hoy.split('-').map(Number)
  const texto = (f: Date) => f.toISOString().slice(0, 10)
  if (periodo === 'HOY') return [hoy, hoy]
  if (periodo === 'ANIO') return [`${a}-01-01`, `${a}-12-31`]
  if (periodo === 'MES') {
    return [texto(new Date(Date.UTC(a, m - 1, 1))), texto(new Date(Date.UTC(a, m, 0)))]
  }
  const f = new Date(Date.UTC(a, m - 1, d))
  const lunes = new Date(f)
  lunes.setUTCDate(f.getUTCDate() - ((f.getUTCDay() + 6) % 7))
  const domingo = new Date(lunes)
  domingo.setUTCDate(lunes.getUTCDate() + 6)
  return [texto(lunes), texto(domingo)]
}

export { hoyEcuador }
