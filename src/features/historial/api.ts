import { llamarRpc } from '@/lib/supabase'
import type { PuntoPrevio } from '@/features/estudios/resultados'

export interface ArchivoHistorial {
  id: number
  nombre_original: string
  tipo_mime: string
  created_at: string
}

export interface EstudioHistorial {
  id: number
  servicio: string
  area: string
  estado: string
  fecha_compromiso: string
  iniciado_at: string | null
  validado_at: string | null
  validado_nombre: string | null
  entregado_at: string | null
  /** Informe de laboratorio firmado (COMPLETADO/ENTREGADO); lo decide la BD para todos los roles. */
  tiene_resultados: boolean
  /** Informe redactado y firmado de un estudio de imagen (Eco, RX, Dental). */
  tiene_informe?: boolean
  archivos: ArchivoHistorial[]
}

export interface OrdenHistorial {
  orden_id: number
  codigo: string
  fecha: string
  created_at: string
  estado_pago: 'PENDIENTE' | 'PAGADO' | 'ANULADO'
  anulada_at: string | null
  estudios: EstudioHistorial[]
}

export interface FiltrosHistorial {
  area?: string
  desde?: string
  hasta?: string
}

/** Historial del paciente, más reciente primero. Cada llamada queda en `acceso_expediente`. */
export async function historialPaciente(
  pacienteId: number,
  filtros: FiltrosHistorial = {},
): Promise<OrdenHistorial[]> {
  const datos = (await llamarRpc('historial_paciente', {
    p_paciente_id: pacienteId,
    p_area: filtros.area || undefined,
    p_desde: filtros.desde || undefined,
    p_hasta: filtros.hasta || undefined,
  })) as unknown as OrdenHistorial[] | null
  return datos ?? []
}

export interface ParametroTendencia {
  codigo: string
  nombre: string
  unidad: string | null
  /** Más reciente primero. */
  puntos: PuntoPrevio[]
}

/** Últimos valores validados por parámetro numérico (mini-gráfica del historial). */
export async function tendenciaLabPaciente(pacienteId: number): Promise<ParametroTendencia[]> {
  const datos = await llamarRpc('tendencia_lab_paciente', { p_paciente_id: pacienteId })
  return (datos as unknown as ParametroTendencia[]) ?? []
}
