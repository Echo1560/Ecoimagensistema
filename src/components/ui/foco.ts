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
      if (e.defaultPrevented || !destino?.isConnected) return
      e.preventDefault()
      destino.focus()
    },
  }
}
