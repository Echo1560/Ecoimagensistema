import { useRef } from 'react'

/** Lo que tenía el foco. Si era una opción de un menú (que se desmonta), el botón del menú. */
function origenDelFoco(): HTMLElement | null {
  const activo = document.activeElement
  if (!(activo instanceof HTMLElement) || activo === document.body) return null
  const menu = activo.closest('[role="menu"]')
  return menu ? document.getElementById(menu.getAttribute('aria-labelledby') ?? '') : activo
}

/**
 * Devuelve el foco a quien abrió el diálogo. Radix solo lo hace con su propio `Trigger`;
 * aquí también vale para los diálogos que se abren desde el estado de la pantalla.
 */
export function useDevolverFoco() {
  const origen = useRef<HTMLElement | null>(null)
  return {
    recordar: () => {
      origen.current = origenDelFoco()
    },
    devolver: (e: Event) => {
      const destino = origen.current
      origen.current = null
      if (e.defaultPrevented) return
      const activo = document.activeElement
      if (activo && activo !== document.body) {
        // Otra pantalla u otro diálogo ya tomó el foco: no se le quita.
        e.preventDefault()
      } else if (destino?.isConnected) {
        e.preventDefault()
        destino.focus()
      } else if (destino) {
        // Quien abrió ya no existe (una opción de un menú cerrado): mejor la pantalla que nada.
        const contenido = document.getElementById('contenido')
        if (!contenido) return
        e.preventDefault()
        contenido.focus({ preventScroll: true })
      }
    },
  }
}

/** Tras recargar una lista: si el botón pulsado ya no existe, el foco pasa al contenido. */
export function recuperarFoco(): void {
  if (document.activeElement && document.activeElement !== document.body) return
  document.getElementById('contenido')?.focus({ preventScroll: true })
}
