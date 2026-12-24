import { useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'

/**
 * Filtro guardado en la dirección, para que un enlace abra la pantalla ya filtrada. Un valor que
 * no está en `validos` se ignora. Vacío = sin filtro.
 */
export function useFiltroUrl(
  nombre: string,
  validos: readonly string[],
): [string, (valor: string) => void] {
  const [parametros, setParametros] = useSearchParams()
  const leido = parametros.get(nombre) ?? ''
  const cambiar = useCallback(
    (valor: string) =>
      setParametros(
        (antes) => {
          const p = new URLSearchParams(antes)
          if (valor) p.set(nombre, valor)
          else p.delete(nombre)
          return p
        },
        { replace: true },
      ),
    [nombre, setParametros],
  )
  return [validos.includes(leido) ? leido : '', cambiar]
}
