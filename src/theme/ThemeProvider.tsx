import { useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { AuthContext } from '@/features/auth/auth-context'
import { ThemeContext, type Tema } from './theme-context'

const CLAVE_BASE = 'ecoimagen.tema'

function esTema(v: unknown): v is Tema {
  return v === 'claro' || v === 'noche' || v === 'sistema'
}

function leer(clave: string): Tema | null {
  try {
    const v = window.localStorage.getItem(clave)
    return esTema(v) ? v : null
  } catch {
    return null
  }
}

function sistemaEsNoche(): boolean {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  )
}

/**
 * Tema claro / noche / sistema. Se guarda por usuario (clave con el id del perfil);
 * sin sesión usa una clave general. Sigue prefers-color-scheme cuando es «sistema».
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const auth = useContext(AuthContext)
  const usuarioId = auth?.perfil?.id ?? null
  const clave = usuarioId ? `${CLAVE_BASE}.${usuarioId}` : CLAVE_BASE

  // Elección guardada: por usuario y, si no tiene, la general. Se guarda con la clave a la que pertenece.
  const [eleccion, setEleccion] = useState<{ clave: string; tema: Tema | null }>(() => ({
    clave,
    tema: leer(clave) ?? leer(CLAVE_BASE),
  }))
  const [noche, setNoche] = useState(sistemaEsNoche)

  if (eleccion.clave !== clave) {
    setEleccion({ clave, tema: leer(clave) ?? leer(CLAVE_BASE) })
  }
  const tema: Tema = eleccion.tema ?? 'sistema'

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const alCambiar = (e: MediaQueryListEvent) => setNoche(e.matches)
    mq.addEventListener('change', alCambiar)
    return () => mq.removeEventListener('change', alCambiar)
  }, [])

  const efectivo = tema === 'sistema' ? (noche ? 'noche' : 'claro') : tema

  useEffect(() => {
    const raiz = document.documentElement
    raiz.classList.toggle('dark', efectivo === 'noche')
    raiz.style.colorScheme = efectivo === 'noche' ? 'dark' : 'light'
  }, [efectivo])

  const cambiarTema = useCallback(
    (nuevo: Tema) => {
      const raiz = document.documentElement
      // Transición suave solo en el cambio explícito (se retira al terminar).
      raiz.classList.add('theme-transition')
      window.setTimeout(() => raiz.classList.remove('theme-transition'), 300)
      setEleccion({ clave, tema: nuevo })
      try {
        window.localStorage.setItem(clave, nuevo)
      } catch {
        /* almacenamiento no disponible: el cambio vale solo para esta sesión */
      }
    },
    [clave],
  )

  const valor = useMemo(() => ({ tema, efectivo, cambiarTema }), [tema, efectivo, cambiarTema])
  return <ThemeContext.Provider value={valor}>{children}</ThemeContext.Provider>
}
