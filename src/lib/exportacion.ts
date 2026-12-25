import { llamarRpc } from './supabase'

export type ReporteExportable =
  'CAJA' | 'EGRESOS' | 'ESTADO_RESULTADOS' | 'KARDEX' | 'PANEL' | 'MEDICOS'

/**
 * Deja en la bitácora de auditoría quién exportó qué reporte y de qué rango.
 * La RPC exige el mismo rol que la pantalla del reporte.
 */
export async function registrarExportacion(
  reporte: ReporteExportable,
  rango?: { desde?: string; hasta?: string; detalle?: string },
): Promise<void> {
  const args: Record<string, unknown> = { p_reporte: reporte }
  if (rango?.desde) args.p_desde = rango.desde
  if (rango?.hasta) args.p_hasta = rango.hasta
  if (rango?.detalle) args.p_detalle = rango.detalle
  await llamarRpc('registrar_exportacion', args as never)
}
