import { useEffect, useRef, useState } from 'react'
import { mensajeDeError } from '@/lib/errores'
import { cierreVigente, cuadreCaja, type Cierre, type Cuadre } from './api'
import { ReporteCierre } from './ReporteCierre'

/** Montar con `key={sesionId}`. Carga y muestra (solo lectura) el reporte de cierre de una sesión cerrada, con botón de imprimir. */
export function ReporteSesion({ sesionId }: { sesionId: number }) {
  const [datos, setDatos] = useState<{ cuadre: Cuadre; cierre: Cierre } | null>(null)
  const [error, setError] = useState('')
  const contenedor = useRef<HTMLDivElement>(null)

  // Marca solo este reporte: puede haber otro en pantalla (el de la caja propia del admin).
  function imprimir() {
    const ticket = contenedor.current?.querySelector('.ticket-80mm')
    ticket?.classList.add('a-imprimir')
    window.print()
    ticket?.classList.remove('a-imprimir')
  }

  useEffect(() => {
    let vigente = true
    Promise.all([cuadreCaja(sesionId), cierreVigente(sesionId)])
      .then(([cuadre, cierre]) => {
        if (!vigente) return
        if (cierre) setDatos({ cuadre, cierre })
        else setError('No se encontró el cierre de esta caja.')
      })
      .catch((e: unknown) => vigente && setError(mensajeDeError(e)))
    return () => {
      vigente = false
    }
  }, [sesionId])

  if (error)
    return (
      <p role="alert" className="rounded bg-error p-3 text-error-fg">
        {error}
      </p>
    )
  if (!datos) return <p>Cargando reporte…</p>

  return (
    <div ref={contenedor} className="space-y-3">
      <ReporteCierre cuadre={datos.cuadre} cierre={datos.cierre} />
      <div className="text-center">
        <button
          type="button"
          onClick={imprimir}
          className="rounded bg-primary transition-[background-color,transform] duration-150 active:scale-[.98] hover:bg-primary/90 px-4 py-2 font-medium text-primary-foreground"
        >
          Imprimir reporte (80 mm)
        </button>
      </div>
    </div>
  )
}
