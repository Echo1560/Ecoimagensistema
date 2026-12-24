import { useState } from 'react'
import { FileSpreadsheet } from 'lucide-react'
import { Button } from '@/components/ui/button'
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
      <Button
        variant="contorno"
        onClick={() => void exportar()}
        disabled={disabled}
        cargando={exportando}
        className={className}
      >
        <FileSpreadsheet aria-hidden="true" />
        {exportando ? 'Exportando…' : 'Exportar a Excel'}
      </Button>
      {error && (
        <span role="alert" className="text-sm text-destructive">
          {error}
        </span>
      )}
    </span>
  )
}
