import { llamarRpc } from '@/lib/supabase'

/** Contenido de `resumen_diario().datos` (TITA-250). */
export interface DatosResumenDiario {
  fecha: string
  ingresos: number
  egresos: number
  utilidad: number
  ordenes: number
  estudios: number
  formas_pago: { metodo: string; monto: number }[]
  areas: { area: string; nombre: string; ingresos: number; ordenes: number; estudios: number }[]
  alertas: {
    atrasados: number
    /** Ausentes en resúmenes guardados antes de TITA-259: se leen como 0. */
    criticos?: number
    criticos_sin_aviso?: number
    cajas_abiertas: number
    inventario: {
      lotes_vencidos: number
      lotes_por_vencer: number
      reposicion_pendiente: number
      bajo_minimo: number
      faltantes: number
    }
  }
}

export interface ResumenDiario {
  fecha: string
  guardado: boolean
  version: number | null
  datos: DatosResumenDiario
}

export interface MiResumenDiario {
  suscrito: boolean
  correo: string | null
  hora: string | null
}

/** Solo admin y dueño. Sin fecha: la jornada de ayer. */
export async function cargarResumenDeAyer(): Promise<ResumenDiario> {
  return (await llamarRpc('resumen_diario', {})) as unknown as ResumenDiario
}

export async function cargarMiResumenDiario(): Promise<MiResumenDiario> {
  return (await llamarRpc('mi_resumen_diario')) as unknown as MiResumenDiario
}

export async function suscribirResumenDiario(activo: boolean): Promise<MiResumenDiario> {
  return (await llamarRpc('suscribir_resumen_diario', {
    p_activo: activo,
  })) as unknown as MiResumenDiario
}

const METODOS: Record<string, string> = { EFECTIVO: 'Efectivo', TRANSFERENCIA: 'Transferencia' }
export const etiquetaMetodo = (m: string) =>
  METODOS[m] ?? m.charAt(0) + m.slice(1).toLowerCase().replaceAll('_', ' ')

/** «2026-12-20» → «20/12/2026» sin pasar por zonas horarias. */
export function fechaCorta(iso: string): string {
  const [a, m, d] = iso.split('-')
  return `${d}/${m}/${a}`
}

/** Frases de alerta del resumen; vacío si no hay nada que revisar. */
export function alertasResumen(a: DatosResumenDiario['alertas']): string[] {
  const i = a.inventario
  const f: string[] = []
  if (a.atrasados > 0)
    f.push(
      `${a.atrasados} estudio${a.atrasados === 1 ? '' : 's'} atrasado${a.atrasados === 1 ? '' : 's'}`,
    )
  const criticos = a.criticos ?? 0
  if (criticos > 0) {
    const sinAviso = a.criticos_sin_aviso ?? 0
    f.push(
      `${criticos} estudio${criticos === 1 ? '' : 's'} con valores críticos` +
        (sinAviso > 0 ? ` (${sinAviso} sin aviso registrado)` : ''),
    )
  }
  const lotes = i.lotes_vencidos + i.lotes_por_vencer
  if (lotes > 0)
    f.push(`${lotes} lote${lotes === 1 ? '' : 's'} vencido${lotes === 1 ? '' : 's'} o por vencer`)
  if (i.bajo_minimo > 0)
    f.push(`${i.bajo_minimo} insumo${i.bajo_minimo === 1 ? '' : 's'} bajo el mínimo`)
  if (i.faltantes > 0) f.push(`${i.faltantes} faltante${i.faltantes === 1 ? '' : 's'} de consumo`)
  if (a.cajas_abiertas > 0)
    f.push(
      `${a.cajas_abiertas} caja${a.cajas_abiertas === 1 ? '' : 's'} abierta${a.cajas_abiertas === 1 ? '' : 's'}`,
    )
  return f
}
