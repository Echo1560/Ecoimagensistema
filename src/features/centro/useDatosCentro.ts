import { useEffect, useState } from 'react'
import { DATOS_CENTRO_INICIALES, obtenerDatosCentro, type DatosCentro } from './api'

/**
 * Datos del centro para la pantalla. Mientras cargan (o si fallan) devuelve
 * los iniciales. `version` vuelve a leerlos.
 */
export function useDatosCentro(version = 0): DatosCentro {
  const [datos, setDatos] = useState<DatosCentro>(DATOS_CENTRO_INICIALES)
  useEffect(() => {
    let vigente = true
    obtenerDatosCentro()
      .then((d) => {
        if (vigente) setDatos(d)
      })
      .catch(() => {
        /* se queda con los iniciales */
      })
    return () => {
      vigente = false
    }
  }, [version])
  return datos
}
