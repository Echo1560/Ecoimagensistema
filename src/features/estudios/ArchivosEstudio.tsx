import { Aviso } from '@/components/ui/aviso'
import { buttonVariants } from '@/components/ui/button'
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
 * Si el padre ya tiene los archivos (`archivos`), no hace consulta propia: así una
 * lista de estudios los pide todos juntos y no uno por estudio.
 */
export function ArchivosEstudio({
  estudioId,
  version = 0,
  archivos: precargados,
}: {
  estudioId: number
  version?: number
  archivos?: ArchivoEstudio[]
}) {
  const [propios, setPropios] = useState<ArchivoEstudio[] | null>(null)
  const [error, setError] = useState('')
  const archivos = precargados ?? propios

  useEffect(() => {
    if (precargados) return
    let vigente = true
    listarArchivosEstudio(estudioId)
      .then((l) => {
        if (!vigente) return
        setPropios(l)
        setError('')
      })
      .catch((e: unknown) => {
        if (vigente) setError(mensajeDeError(e))
      })
    return () => {
      vigente = false
    }
  }, [estudioId, version, precargados])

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
        <Aviso tipo="error" className="mb-2">
          {error}
        </Aviso>
      )}
      {archivos === null && !error && <p className="text-muted-foreground">Cargando archivos…</p>}
      {archivos?.length === 0 && <p className="text-muted-foreground">Sin archivos.</p>}
      <ul className="space-y-1">
        {archivos?.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center gap-2">
            <span className="min-w-0 break-words">
              {a.nombre_original} · {tamano(a.tamano_bytes)}
            </span>
            <button
              type="button"
              onClick={() => void abrir(a)}
              aria-label={`Ver ${a.nombre_original}`}
              className={buttonVariants({ variant: 'contorno', size: 'sm' })}
            >
              Ver
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
