/**
 * Exportación a Excel (.xlsx) generada en el navegador, sin servicios externos:
 * funciona sin internet. Exporta lo que el usuario ya ve (mismas consultas, mismas
 * RLS); nunca llama a endpoints propios con más permisos.
 *
 * - Encabezados en español, formato de moneda USD y fechas dd/mm/aaaa.
 * - Fila final de totales: los montos se suman en centavos (bigint), igual que en
 *   pantalla, para que el total del archivo coincida exactamente.
 */

import { aCentavos, desdeCentavos } from './dinero'

export type TipoColumna = 'texto' | 'moneda' | 'cantidad' | 'fecha' | 'fechaHora'

export interface ColumnaExcel<T> {
  titulo: string
  tipo: TipoColumna
  /** Ancho en caracteres. */
  ancho?: number
  /** Valor de la celda: monto/cantidad como texto o número decimal, fecha como ISO. */
  valor: (fila: T) => string | number | null | undefined
  /** Suma la columna en la fila de totales (solo `moneda` y `cantidad`). */
  total?: boolean
  /** Filas que cuentan en el total (p. ej. solo las vigentes); por defecto, todas. */
  sumaEn?: (fila: T) => boolean
}

export interface HojaExcel<T> {
  /** Nombre de la pestaña (máx. 31 caracteres, sin `[]:*?/\`). */
  nombre: string
  /** Líneas de contexto sobre los encabezados (reporte, rango, generado por...). */
  encabezado?: string[]
  columnas: ColumnaExcel<T>[]
  filas: T[]
  /** Etiqueta de la fila de totales; si no se indica, no se agrega la fila. */
  etiquetaTotales?: string
}

export type CeldaValor = string | number | Date | null

const FORMATO_MONEDA = '"$"#,##0.00;[Red]-"$"#,##0.00'
const FORMATO_FECHA = 'dd/mm/yyyy'
const FORMATO_FECHA_HORA = 'dd/mm/yyyy hh:mm'

const ZONA_EC = 'America/Guayaquil'

/** Nombre de pestaña válido para Excel. */
export function nombreHoja(nombre: string): string {
  return nombre.replace(/[[\]:*?/\\]/g, ' ').slice(0, 31) || 'Reporte'
}

/** `AAAA-MM-DD` → fecha (sin hora). Devuelve null si no es válida. */
function fechaDeTexto(texto: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(texto)
  if (!m) return null
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
}

/**
 * Excel guarda fecha y hora sin zona: se escribe la hora de pared de Ecuador como
 * si fuera UTC para que se lea igual que en pantalla.
 */
function fechaHoraEcuador(iso: string): Date | null {
  const t = new Date(iso)
  if (Number.isNaN(t.getTime())) return null
  const p = new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONA_EC,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(t)
  const g = (tipo: string) => Number(p.find((x) => x.type === tipo)?.value ?? 0)
  return new Date(Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute')))
}

function numeroDe(v: string | number): number {
  return Number(v)
}

/** Celda de datos según el tipo de columna. */
export function valorDeCelda(tipo: TipoColumna, v: string | number | null | undefined): CeldaValor {
  if (v === null || v === undefined || v === '') return null
  switch (tipo) {
    case 'moneda':
      return numeroDe(desdeCentavos(aCentavos(v)))
    case 'cantidad':
      return numeroDe(v)
    case 'fecha':
      return fechaDeTexto(String(v))
    case 'fechaHora':
      return fechaHoraEcuador(String(v))
    default:
      return String(v)
  }
}

/** Totales por columna (centavos exactos para moneda; cantidades con 3 decimales). */
export function calcularTotales<T>(
  hoja: Pick<HojaExcel<T>, 'columnas' | 'filas'>,
): (number | null)[] {
  return hoja.columnas.map((c) => {
    if (!c.total) return null
    if (c.tipo === 'moneda') {
      let suma = 0n
      for (const f of hoja.filas) {
        if (c.sumaEn && !c.sumaEn(f)) continue
        const v = c.valor(f)
        if (v !== null && v !== undefined && v !== '') suma += aCentavos(v)
      }
      return numeroDe(desdeCentavos(suma))
    }
    let milesimas = 0
    for (const f of hoja.filas) {
      if (c.sumaEn && !c.sumaEn(f)) continue
      const v = c.valor(f)
      if (v !== null && v !== undefined && v !== '') milesimas += Math.round(numeroDe(v) * 1000)
    }
    return milesimas / 1000
  })
}

function formatoDe(tipo: TipoColumna): string | undefined {
  if (tipo === 'moneda') return FORMATO_MONEDA
  if (tipo === 'cantidad') return '#,##0.###'
  if (tipo === 'fecha') return FORMATO_FECHA
  if (tipo === 'fechaHora') return FORMATO_FECHA_HORA
  return undefined
}

type Celda = { value: CeldaValor } & Record<string, unknown>

function celda(tipo: TipoColumna, value: CeldaValor, extra: Record<string, unknown> = {}): Celda {
  const formato = formatoDe(tipo)
  const base: Celda = { value, ...extra }
  if (value === null) return base
  if (formato) base.format = formato
  if (tipo === 'moneda' || tipo === 'cantidad') base.type = Number
  if (tipo === 'fecha' || tipo === 'fechaHora') base.type = Date
  if (tipo === 'texto') base.type = String
  return base
}

/** Filas de la hoja (encabezado, títulos, datos y totales) listas para el generador. */
export function construirFilas<T>(hoja: HojaExcel<T>): Celda[][] {
  const filas: Celda[][] = []
  for (const linea of hoja.encabezado ?? []) filas.push([{ value: linea, fontWeight: 'bold' }])
  if (hoja.encabezado?.length) filas.push([])

  filas.push(
    hoja.columnas.map((c) => ({
      value: c.titulo,
      fontWeight: 'bold',
      backgroundColor: '#E2E8F0',
      align: c.tipo === 'moneda' || c.tipo === 'cantidad' ? 'right' : 'left',
    })),
  )
  for (const f of hoja.filas) {
    filas.push(hoja.columnas.map((c) => celda(c.tipo, valorDeCelda(c.tipo, c.valor(f)))))
  }
  if (hoja.etiquetaTotales !== undefined) {
    const totales = calcularTotales(hoja)
    filas.push(
      hoja.columnas.map((c, i) => {
        const t = totales[i]
        if (t !== null && t !== undefined) return celda(c.tipo, t, { fontWeight: 'bold' })
        return { value: i === 0 ? hoja.etiquetaTotales! : null, fontWeight: 'bold' }
      }),
    )
  }
  return filas
}

/** Genera el archivo .xlsx (una pestaña por hoja) con `exceljs`, cargado solo al exportar. */
export async function generarXlsx(hojas: HojaExcel<never>[]): Promise<Blob> {
  const { default: ExcelJS } = await import('exceljs')
  const libro = new ExcelJS.Workbook()
  for (const h of hojas) {
    const ws = libro.addWorksheet(nombreHoja(h.nombre))
    ws.columns = h.columnas.map((c) => ({ width: c.ancho ?? (c.tipo === 'texto' ? 28 : 16) }))
    for (const fila of construirFilas(h)) {
      const row = ws.addRow(fila.map((c) => c.value))
      fila.forEach((c, i) => {
        const cell = row.getCell(i + 1)
        if (typeof c.format === 'string') cell.numFmt = c.format
        if (c.fontWeight === 'bold') cell.font = { bold: true }
        if (typeof c.backgroundColor === 'string') {
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FF' + c.backgroundColor.replace('#', '') },
          }
        }
        if (c.align === 'right') cell.alignment = { horizontal: 'right' }
      })
    }
  }
  const datos = await libro.xlsx.writeBuffer()
  return new Blob([datos], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
}

/** Nombre de archivo: `caja_2026-12-01_a_2026-12-15.xlsx`. */
export function nombreArchivo(base: string, desde?: string, hasta?: string): string {
  const rango = desde && hasta ? (desde === hasta ? `_${desde}` : `_${desde}_a_${hasta}`) : ''
  return `${base}${rango}.xlsx`
}

export function descargarBlob(blob: Blob, nombre: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nombre
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
