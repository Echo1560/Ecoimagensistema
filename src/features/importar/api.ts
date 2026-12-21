import { llamarRpc } from '@/lib/supabase'
import type { FilaExcel } from './excel'
import type { TipoImportacion } from './plantillas'

export type EstadoFila = 'NUEVA' | 'ACTUALIZADA' | 'SIN_CAMBIOS' | 'ERROR'

export interface ResultadoFila {
  fila: number
  estado: EstadoFila
  descripcion: string
  errores: string[]
}

export interface ResultadoImportacion {
  tipo: TipoImportacion
  aplicada: boolean
  importacion_id: number | null
  resumen: {
    filas: number
    nuevas: number
    actualizadas: number
    sin_cambios: number
    errores: number
  }
  filas: ResultadoFila[]
}

/** `aplicar = false` es la vista previa: valida todo y no guarda nada. */
export async function importarExcel(
  tipo: TipoImportacion,
  filas: FilaExcel[],
  aplicar: boolean,
  archivo: string,
): Promise<ResultadoImportacion> {
  const r = await llamarRpc('importar_excel', {
    p_tipo: tipo,
    p_filas: filas as never,
    p_aplicar: aplicar,
    p_archivo: archivo,
  })
  return r as unknown as ResultadoImportacion
}
