import { useEffect, useRef, useState } from 'react'
import { mensajeDeError } from '@/lib/errores'
import { cierreVigente, cuadreCaja, type Cierre, type Cuadre } from './api'
import { ReporteCierre } from './ReporteCierre'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'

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
  if (!datos)
    return (
      <div role="status" className="space-y-2">
        <span className="sr-only">Cargando reporte…</span>
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
      </div>
    )

  return (
    <div ref={contenedor} className="space-y-3">
      <ReporteCierre cuadre={datos.cuadre} cierre={datos.cierre} />
      <div className="text-center">
        <Button type="button" onClick={imprimir}>
          Imprimir reporte (80 mm)
        </Button>
      </div>
    </div>
  )
}
