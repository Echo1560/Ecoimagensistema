import { useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { UNSAFE_NavigationContext as NavigationContext } from 'react-router-dom'
import { DialogoConfirmar } from '@/components/ui/dialogo-confirmar'
import { SalidaContext, type Salida } from '@/lib/salida'

/** Posición que React Router anota en cada entrada del historial; falta si se escribió la dirección. */
function indiceDe(estado: unknown): number | null {
  const idx = (estado as { idx?: unknown } | null)?.idx
  return typeof idx === 'number' ? idx : null
}

/**
 * Pide confirmación antes de salir con cambios sin guardar. `useBlocker` exige un «data router» y la
 * app usa `HashRouter`, así que se vigila el paso común de toda navegación: enlaces, `Ctrl+K`, F2,
 * F8 y F9 pasan por el `navigator` del contexto; Atrás y Adelante, por `popstate`; cerrar o
 * recargar la pestaña, por `beforeunload`.
 */
export function GuardiaSalida({ children }: { children: ReactNode }) {
  const contexto = useContext(NavigationContext)
  const pantallas = useRef(new Set<string>())
  /** Entrada del historial en la que están los cambios, para volver a ella. */
  const entrada = useRef<{ url: string; estado: unknown }>({ url: '', estado: null })
  /** El próximo `popstate` es de esta guardia: deshace un Atrás. */
  const restaurando = useRef(false)
  /** El próximo `popstate` ya está confirmado. */
  const confirmado = useRef(false)
  const [pendiente, setPendiente] = useState<{ seguir: () => void } | null>(null)
  /** Aparte de `pendiente`, para que el texto no cambie mientras el diálogo se cierra. */
  const [bloqueando, setBloqueando] = useState(false)

  const salida = useMemo<Salida>(
    () => ({
      marcar: (id, conCambios) => {
        if (!conCambios) {
          pantallas.current.delete(id)
          return
        }
        pantallas.current.add(id)
        entrada.current = { url: window.location.href, estado: window.history.state }
      },
      salirCon: (accion) => {
        if (pantallas.current.size === 0) accion()
        else {
          setBloqueando(false)
          setPendiente({ seguir: accion })
        }
      },
    }),
    [],
  )

  const vigilado = useMemo(() => {
    const original = contexto.navigator
    // Hereda el resto (`go`, `createHref`…): Atrás y Adelante los vigila `popstate`.
    const navigator = Object.create(original) as typeof original
    navigator.push = (...a) => salida.salirCon(() => original.push(...a))
    navigator.replace = (...a) => {
      salida.salirCon(() => original.replace(...a))
      // F9 y el candado: quien se levanta del PC debe saber que la sesión sigue a la vista.
      setBloqueando((a[1] as { bloqueando?: boolean } | null)?.bloqueando === true)
    }
    return { ...contexto, navigator }
  }, [contexto, salida])

  // Tiene que correr antes que el oyente de `HashRouter`. En `window` la captura no se adelanta en
  // todos los navegadores: cuenta el orden de registro, y el efecto del hijo corre antes que el suyo.
  useLayoutEffect(() => {
    function alMoverse(e: PopStateEvent) {
      if (restaurando.current) {
        restaurando.current = false
        e.stopImmediatePropagation()
        return
      }
      if (confirmado.current) {
        confirmado.current = false
        return
      }
      if (pantallas.current.size === 0) return
      // React Router no se entera: la pantalla sigue montada con lo escrito.
      e.stopImmediatePropagation()
      const desde = indiceDe(entrada.current.estado)
      const hasta = indiceDe(e.state)
      const pasos = desde !== null && hasta !== null ? hasta - desde : 0
      if (pasos !== 0) {
        restaurando.current = true
        window.history.go(-pasos)
      } else {
        // Dirección escrita a mano: no se sabe la distancia, se vuelve a poner la actual encima.
        window.history.pushState(entrada.current.estado, '', entrada.current.url)
      }
      setBloqueando(false)
      setPendiente({
        seguir: () => {
          confirmado.current = true
          window.history.go(pasos || -1)
        },
      })
    }
    function alCerrar(e: BeforeUnloadEvent) {
      if (pantallas.current.size > 0) e.preventDefault()
    }
    window.addEventListener('popstate', alMoverse, true)
    window.addEventListener('beforeunload', alCerrar)
    return () => {
      window.removeEventListener('popstate', alMoverse, true)
      window.removeEventListener('beforeunload', alCerrar)
    }
  }, [])

  return (
    <SalidaContext.Provider value={salida}>
      <NavigationContext.Provider value={vigilado}>{children}</NavigationContext.Provider>
      <DialogoConfirmar
        abierto={pendiente !== null}
        alCambiar={(abierto) => {
          if (!abierto) setPendiente(null)
        }}
        titulo="¿Salir sin guardar?"
        descripcion={
          bloqueando
            ? 'La pantalla aún NO está bloqueada. Hay cambios sin guardar: si la bloquea ahora, se pierden.'
            : 'Hay cambios sin guardar en esta pantalla. Si sale ahora, se pierden.'
        }
        confirmar="Sí, salir sin guardar"
        cancelar="Seguir editando"
        alConfirmar={() => pendiente?.seguir()}
      />
    </SalidaContext.Provider>
  )
}
