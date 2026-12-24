import { useEffect, useState } from 'react'
import { DatabaseBackup } from 'lucide-react'
import { cargarEstadoRespaldo, detalleAviso, type ResumenRespaldo } from './respaldo'

// Guía incluida en la app (public/guia): funciona sin internet y con HashRouter (ruta relativa).
const GUIA = `${import.meta.env.BASE_URL}guia/respaldos.html`

/**
 * Aviso de respaldos para admin y dueño (TITA-251). Rojo si el último respaldo falló;
 * ámbar si falta uno reciente (26 h el diario, 8 días el semanal). En la demo en la nube
 * dice «No aplica». Si todo está al día, o no se pudo consultar, no muestra nada.
 */
export function AvisoRespaldo() {
  const [resumen, setResumen] = useState<ResumenRespaldo | null>(null)
  useEffect(() => {
    let vigente = true
    cargarEstadoRespaldo().then(
      (r) => vigente && setResumen(r),
      () => undefined, // sin permiso o base antigua: el aviso simplemente no aparece
    )
    return () => {
      vigente = false
    }
  }, [])

  if (!resumen) return null
  if (!resumen.aplica) {
    return (
      <p className="text-sm text-muted-foreground" data-testid="respaldo-no-aplica">
        <DatabaseBackup aria-hidden className="mr-1 inline size-4 align-text-bottom" />
        Respaldos locales: No aplica (demo en la nube).
      </p>
    )
  }
  if (resumen.estado === 'OK') return null

  const fallo = resumen.estado === 'FALLO'
  return (
    <div
      role={fallo ? 'alert' : 'status'}
      data-testid="aviso-respaldo"
      data-estado={resumen.estado}
      className={
        fallo
          ? 'flex items-start gap-3 rounded-md border border-error-fg/40 bg-error p-3 text-sm text-error-fg'
          : 'flex items-start gap-3 rounded-md border border-estado-validar-fg/40 bg-estado-validar p-3 text-sm text-estado-validar-fg'
      }
    >
      <DatabaseBackup aria-hidden className="mt-0.5 size-5 shrink-0" />
      <div className="flex flex-col gap-1">
        <p className="font-semibold">
          {fallo ? 'El respaldo falló' : 'Falta un respaldo reciente'}
        </p>
        <p>{detalleAviso(resumen)}</p>
        <a href={GUIA} className="w-fit font-medium underline underline-offset-2">
          Guía de respaldos: qué revisar en el servidor
        </a>
      </div>
    </div>
  )
}
