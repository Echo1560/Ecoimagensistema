import { useEffect, useRef, type RefObject } from 'react'

/**
 * Al cambiar de página: título de la pestaña, vuelta al inicio y foco en `main`, salvo que la
 * pantalla ya haya enfocado su propio campo (Recepción).
 */
export function useCambioDePagina(
  main: RefObject<HTMLElement | null>,
  pathname: string,
  titulo: string,
) {
  useEffect(() => {
    const antes = document.title
    return () => {
      document.title = antes
    }
  }, [])
  useEffect(() => {
    document.title = titulo
  }, [titulo])

  const anterior = useRef(pathname)
  useEffect(() => {
    // Al cargar la app no se mueve el foco: Tab debe empezar por «Saltar al contenido».
    if (anterior.current === pathname) return
    anterior.current = pathname
    window.scrollTo(0, 0)
    const el = main.current
    if (el && !(document.activeElement !== el && el.contains(document.activeElement))) {
      el.focus({ preventScroll: true })
    }
  }, [main, pathname])
}
