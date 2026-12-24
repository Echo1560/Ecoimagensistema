import { useSyncExternalStore } from 'react'
import { WifiOff } from 'lucide-react'

function suscribir(cb: () => void) {
  window.addEventListener('online', cb)
  window.addEventListener('offline', cb)
  return () => {
    window.removeEventListener('online', cb)
    window.removeEventListener('offline', cb)
  }
}

/** Aviso fijo cuando el dispositivo pierde la conexión: no se muestran datos viejos. */
export function AvisoSinConexion() {
  const enLinea = useSyncExternalStore(
    suscribir,
    () => navigator.onLine,
    () => true,
  )
  if (enLinea) return null
  return (
    <div
      role="alert"
      className="flex items-center justify-center gap-2 border-b border-error-fg/40 bg-error px-3 py-2 text-sm font-medium text-error-fg"
    >
      <WifiOff aria-hidden className="size-4 shrink-0" />
      Sin conexión. Los datos no se actualizan hasta que vuelva la conexión.
    </div>
  )
}
