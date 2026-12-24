import { useCallback, useSyncExternalStore } from 'react'

/** ¿Se cumple la consulta de medios? Sin `matchMedia` (pruebas) vale `porDefecto`. */
export function useMedia(consulta: string, porDefecto = false): boolean {
  const suscribir = useCallback(
    (cb: () => void) => {
      if (typeof window.matchMedia !== 'function') return () => {}
      const mq = window.matchMedia(consulta)
      mq.addEventListener('change', cb)
      return () => mq.removeEventListener('change', cb)
    },
    [consulta],
  )
  return useSyncExternalStore(suscribir, () =>
    typeof window.matchMedia === 'function' ? window.matchMedia(consulta).matches : porDefecto,
  )
}
