import { llamarRpc } from '@/lib/supabase'

export type EstadoRespaldo = 'OK' | 'ATRASADO' | 'FALLO'

export interface RespaldoTipo {
  estado: EstadoRespaldo
  ultimo_ok: string | null
  ultima_corrida: string | null
  ultimo_resultado: 'OK' | 'FALLO' | null
  tamano_bytes: number | null
  detalle: string | null
}

/** Resultado de `estado_respaldo()` (TITA-251). En la demo en la nube `aplica` es false. */
export type ResumenRespaldo =
  | { aplica: false; estado: 'NO_APLICA' }
  | { aplica: true; estado: EstadoRespaldo; diario: RespaldoTipo; semanal: RespaldoTipo }

/** Solo admin y dueño: otros roles reciben 42501 (el aviso ni se pide). */
export async function cargarEstadoRespaldo(): Promise<ResumenRespaldo> {
  return (await llamarRpc('estado_respaldo')) as unknown as ResumenRespaldo
}

/** Texto de apoyo: qué respaldo falló o falta, para el aviso. */
export function detalleAviso(r: Extract<ResumenRespaldo, { aplica: true }>): string {
  const partes: string[] = []
  for (const [nombre, t] of [
    ['diario', r.diario],
    ['semanal', r.semanal],
  ] as const) {
    if (t.estado === 'FALLO') {
      partes.push(`El último respaldo ${nombre} falló${t.detalle ? ` (${t.detalle})` : ''}.`)
    } else if (t.estado === 'ATRASADO') {
      const ventana = nombre === 'diario' ? '26 horas' : '8 días'
      partes.push(
        t.ultimo_ok
          ? `No hay un respaldo ${nombre} correcto en las últimas ${ventana}.`
          : `Todavía no hay ningún respaldo ${nombre} correcto.`,
      )
    }
  }
  return partes.join(' ')
}
