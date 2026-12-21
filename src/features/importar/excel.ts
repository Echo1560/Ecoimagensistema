/**
 * Lectura y plantillas .xlsx en el navegador (TITA-249). `exceljs` se carga
 * al usarlo para no pesar en el resto de la app; funciona sin internet.
 */
import { celdaATexto, clavePorEncabezado, definicionDe, type TipoImportacion } from './plantillas'

export const MAX_FILAS = 2000
export const MAX_BYTES = 5 * 1024 * 1024

export interface FilaExcel extends Record<string, string | number> {
  fila: number
}

export class ErrorArchivo extends Error {}

export function errorArchivo(f: File): string | null {
  if (!/\.xlsx$/i.test(f.name)) return 'El archivo debe ser un Excel .xlsx (use la plantilla).'
  if (f.size > MAX_BYTES) return 'El archivo pesa más de 5 MB.'
  return null
}

/** Primera hoja: fila 1 = encabezados; el resto, datos. Filas vacías se omiten. */
export async function leerExcel(archivo: File, tipo: TipoImportacion): Promise<FilaExcel[]> {
  const { default: ExcelJS } = await import('exceljs')
  const libro = new ExcelJS.Workbook()
  try {
    await libro.xlsx.load(await archivo.arrayBuffer())
  } catch {
    throw new ErrorArchivo('No se pudo leer el archivo. ¿Es un Excel .xlsx válido?')
  }
  const hoja = libro.worksheets[0]
  if (!hoja) throw new ErrorArchivo('El archivo no tiene hojas.')

  const claves: string[] = []
  hoja.getRow(1).eachCell({ includeEmpty: false }, (celda, col) => {
    claves[col] = clavePorEncabezado(celdaATexto(celda.value))
  })
  const def = definicionDe(tipo)
  const faltan = def.columnas
    .filter((c) => c.obligatoria && !claves.includes(c.clave))
    .map((c) => c.titulo)
  if (faltan.length > 0) {
    throw new ErrorArchivo(
      `Faltan columnas en la primera fila: ${faltan.join(', ')}. Descargue la plantilla y úsela tal cual.`,
    )
  }

  const filas: FilaExcel[] = []
  for (let n = 2; n <= hoja.rowCount; n++) {
    const row = hoja.getRow(n)
    const fila: FilaExcel = { fila: n }
    let hayDatos = false
    claves.forEach((clave, col) => {
      if (!clave) return
      const t = celdaATexto(row.getCell(col).value)
      if (t !== '') hayDatos = true
      fila[clave] = t
    })
    if (hayDatos) filas.push(fila)
  }
  if (filas.length === 0) throw new ErrorArchivo('El archivo no tiene filas de datos.')
  if (filas.length > MAX_FILAS) {
    throw new ErrorArchivo(`El archivo tiene más de ${MAX_FILAS} filas; divídalo en partes.`)
  }
  return filas
}

/** Descarga la plantilla vacía (encabezados + una fila de ejemplo + hoja de ayuda). */
export async function descargarPlantilla(tipo: TipoImportacion): Promise<void> {
  const { default: ExcelJS } = await import('exceljs')
  const def = definicionDe(tipo)
  const libro = new ExcelJS.Workbook()
  const hoja = libro.addWorksheet('Datos')
  hoja.addRow(def.columnas.map((c) => c.titulo)).font = { bold: true }
  hoja.addRow(def.ejemplo)
  hoja.columns = def.columnas.map((c) => ({ width: Math.max(16, c.titulo.length + 6) }))
  const ayuda = libro.addWorksheet('Ayuda')
  ayuda.addRow(['Columna', 'Obligatoria', 'Qué poner']).font = { bold: true }
  def.columnas.forEach((c) => ayuda.addRow([c.titulo, c.obligatoria ? 'Sí' : 'No', c.ayuda]))
  ayuda.addRow([])
  ayuda.addRow(['Borre la fila de ejemplo y escriba sus datos desde la fila 2.'])
  ayuda.columns = [{ width: 22 }, { width: 14 }, { width: 50 }]

  const datos = await libro.xlsx.writeBuffer()
  const blob = new Blob([datos], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = def.archivoPlantilla
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}
