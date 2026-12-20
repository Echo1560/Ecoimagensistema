import { useState } from 'react'
import { FileSpreadsheet } from 'lucide-react'
import { mensajeDeError } from '@/lib/errores'
import { descargarBlob, generarXlsx, nombreArchivo, type HojaExcel } from '@/lib/excel'
import { registrarExportacion, type ReporteExportable } from '@/lib/exportacion'

interface Props {
  reporte: ReporteExportable
  /** Base del nombre del archivo (sin extensión). */
  archivo: string
  desde?: string
  hasta?: string
  /** Texto libre para la bitácora (p. ej. el insumo del kardex). */
  detalle?: string
  disabled?: boolean
  /** Devuelve las hojas con los datos que el usuario ya ve (con sus filtros). */
  obtenerHojas: () => HojaExcel<never>[] | Promise<HojaExcel<never>[]>
  className?: string
}

const CLASE =
  'inline-flex items-center gap-2 rounded border px-3 py-2 text-sm font-medium disabled:opacity-50'

/**
 * Botón «Exportar a Excel». Primero registra la exportación en la auditoría (la
 * RPC valida el rol del reporte) y luego genera el .xlsx en el navegador.
 * Quien no tiene acceso al reporte no ve la pantalla, y por tanto tampoco el botón.
 */
export function BotonExportarExcel({
  reporte,
  archivo,
  desde,
  hasta,
  detalle,
  disabled,
  obtenerHojas,
  className,
}: Props) {
  const [exportando, setExportando] = useState(false)
  const [error, setError] = useState('')

  async function exportar() {
    setExportando(true)
    setError('')
    try {
      await registrarExportacion(reporte, { desde, hasta, detalle })
      const blob = await generarXlsx(await obtenerHojas())
      descargarBlob(blob, nombreArchivo(archivo, desde, hasta))
    } catch (e) {
      setError(mensajeDeError(e))
    } finally {
      setExportando(false)
    }
  }

  return (
    <span className="inline-flex flex-col gap-1">
      <button
        type="button"
        onClick={() => void exportar()}
        disabled={disabled || exportando}
        className={className ?? CLASE}
      >
        <FileSpreadsheet aria-hidden="true" className="size-4" />
        {exportando ? 'Exportando…' : 'Exportar a Excel'}
      </button>
      {error && (
        <span role="alert" className="text-sm text-red-700">
          {error}
        </span>
      )}
    </span>
  )
}
