import { useCallback, useEffect, useState } from 'react'
import { mensajeDeError } from '@/lib/errores'
import { listarArchivosEstudio, urlArchivoEstudio, type ArchivoEstudio } from '@/lib/almacenamiento'

function tamano(bytes: number): string {
  return bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`
}

/**
 * Archivos de un estudio: nombre, tamaño y botón para abrirlos. Cada apertura pide
 * una URL firmada (queda en el registro de accesos). `version` fuerza recargar.
 */
export function ArchivosEstudio({
  estudioId,
  version = 0,
}: {
  estudioId: number
  version?: number
}) {
  const [archivos, setArchivos] = useState<ArchivoEstudio[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let vigente = true
    listarArchivosEstudio(estudioId)
      .then((l) => {
        if (!vigente) return
        setArchivos(l)
        setError('')
      })
      .catch((e: unknown) => {
        if (vigente) setError(mensajeDeError(e))
      })
    return () => {
      vigente = false
    }
  }, [estudioId, version])

  const abrir = useCallback(async (a: ArchivoEstudio) => {
    setError('')
    // Abrir la pestaña en el clic evita que el navegador bloquee la ventana.
    const ventana = window.open('', '_blank')
    if (!ventana) {
      setError(
        'El navegador bloqueó la ventana. Permita las ventanas emergentes e intente de nuevo.',
      )
      return
    }
    try {
      const { url } = await urlArchivoEstudio(a.id)
      if (ventana) {
        ventana.opener = null
        ventana.location.href = url
      }
    } catch (e) {
      ventana.close()
      setError(mensajeDeError(e))
    }
  }, [])

  return (
    <div className="text-sm">
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
      {archivos === null && !error && <p className="text-slate-600">Cargando archivos…</p>}
      {archivos?.length === 0 && <p className="text-slate-600">Sin archivos.</p>}
      <ul className="space-y-1">
        {archivos?.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center gap-2">
            <span>
              {a.nombre_original} · {tamano(a.tamano_bytes)}
            </span>
            <button
              type="button"
              onClick={() => void abrir(a)}
              aria-label={`Ver ${a.nombre_original}`}
              className="rounded border px-2 py-0.5 hover:bg-slate-100"
            >
              Ver
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
