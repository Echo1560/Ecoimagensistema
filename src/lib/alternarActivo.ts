import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { mensajeDeError } from './errores'
import { notificarConDeshacer } from './notificaciones'

export interface CambioActivo {
  /** Identifica el registro: no admite dos cambios suyos a la vez. */
  clave: number
  /** Estado que se pide: `false` desactiva y ofrece «Deshacer». */
  activar: boolean
  /** La misma función para «Activar», «Desactivar» y «Deshacer». */
  ejecutar: (activo: boolean, deshaciendo: boolean) => Promise<unknown>
  activado: string
  desactivado: string
}

/** Pantallas a la vista: «Deshacer» puede pulsarse tras salir y volver a entrar. */
const aLaVista = new Set<() => void>()

/**
 * Activar y desactivar registros (docs/diseno-ui.md, «Confirmar o deshacer»): se hace al momento.
 * Falle o no, `recargar` trae el estado real. El error queda en la pantalla; si ya se salió de
 * ella, se avisa con una notificación.
 */
export function useAlternarActivo(recargar: () => void) {
  const [error, setError] = useState('')
  const enCurso = useRef(new Set<number>())
  const montada = useRef(false)
  useEffect(() => {
    montada.current = true
    return () => {
      montada.current = false
    }
  }, [])
  useEffect(() => {
    aLaVista.add(recargar)
    return () => {
      aLaVista.delete(recargar)
    }
  }, [recargar])

  const alternar = useCallback(async (c: CambioActivo) => {
    async function aplicar(activo: boolean, deshaciendo: boolean) {
      setError('')
      try {
        await c.ejecutar(activo, deshaciendo)
        if (activo) toast.success(c.activado)
        else notificarConDeshacer(c.desactivado, () => void aplicar(true, true))
      } catch (e) {
        const mensaje = deshaciendo
          ? `No se pudo deshacer. ${mensajeDeError(e)}`
          : mensajeDeError(e)
        if (montada.current) setError(mensaje)
        else toast.error(mensaje)
      }
      aLaVista.forEach((leer) => leer())
    }
    // El botón no se deshabilita, para no perder el foco: la referencia frena el doble clic.
    if (enCurso.current.has(c.clave)) return
    enCurso.current.add(c.clave)
    await aplicar(c.activar, false)
    enCurso.current.delete(c.clave)
  }, [])

  return { alternar, errorAlternar: error, limpiarError: () => setError('') }
}
