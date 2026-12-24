import { useEffect, useEffectEvent, useId, useRef, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { Presence } from '@radix-ui/react-presence'
import { MOV_DESPLEGABLE } from '@/components/ui/movimiento'
import { cn } from '@/lib/utils'

const ENFOCABLES = 'a[href], button:not([disabled])'

interface Props {
  abierto: boolean
  alCambiar: (abierto: boolean) => void
  /** Se llama al cerrarse, sea cual sea el motivo (Esc, clic fuera, cambio de página). */
  alCerrarse?: () => void
  /** Contenido del botón. */
  boton: ReactNode
  claseBoton: string
  /** Nombre accesible del botón, si no basta con su texto. */
  etiqueta?: string
  /** El módulo actual está dentro. */
  activo?: boolean
  children: ReactNode
  className?: string
  /** Colocación y ancho del panel. */
  clasePanel?: string
}

/**
 * Desplegable de la barra con el patrón «disclosure» de APG: un botón con `aria-expanded` y su
 * panel, sin `role="menu"`. Se abre con clic, Enter, Espacio o flecha abajo, nunca al pasar el
 * ratón. Lo cierran Esc (devuelve el foco al botón), un clic fuera y la salida del foco.
 */
export function Desplegable({
  abierto,
  alCambiar,
  alCerrarse,
  boton,
  claseBoton,
  etiqueta,
  activo = false,
  children,
  className,
  clasePanel,
}: Props) {
  const id = useId()
  const raiz = useRef<HTMLDivElement>(null)
  const disparador = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)

  const alPulsarFuera = useEffectEvent((e: PointerEvent) => {
    if (!raiz.current?.contains(e.target as Node)) alCambiar(false)
  })
  const alPulsarEsc = useEffectEvent((e: KeyboardEvent) => {
    if (e.key !== 'Escape') return
    // En captura: el mismo Esc no debe llegar a la pantalla (en Recepción cierra la ficha).
    e.preventDefault()
    e.stopPropagation()
    alCambiar(false)
    disparador.current?.focus()
  })
  const avisarCierre = useEffectEvent(() => alCerrarse?.())
  useEffect(() => {
    if (!abierto) return
    const fuera = (e: PointerEvent) => alPulsarFuera(e)
    const esc = (e: KeyboardEvent) => alPulsarEsc(e)
    document.addEventListener('pointerdown', fuera)
    document.addEventListener('keydown', esc, true)
    return () => {
      document.removeEventListener('pointerdown', fuera)
      document.removeEventListener('keydown', esc, true)
      avisarCierre()
    }
  }, [abierto])

  const opciones = () => Array.from(panel.current?.querySelectorAll<HTMLElement>(ENFOCABLES) ?? [])

  function alTeclear(e: React.KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    if (e.target === disparador.current) {
      if (e.key !== 'ArrowDown') return
      e.preventDefault()
      if (!abierto) flushSync(() => alCambiar(true))
      opciones()[0]?.focus()
      return
    }
    const lista = opciones()
    const actual = lista.indexOf(e.target as HTMLElement)
    const destino = {
      ArrowDown: Math.min(actual + 1, lista.length - 1),
      ArrowUp: actual - 1,
      Home: 0,
      End: lista.length - 1,
    }[e.key]
    if (destino === undefined || actual < 0) return
    e.preventDefault()
    // Arriba desde la primera opción vuelve al botón.
    ;(lista[destino] ?? disparador.current)?.focus()
  }

  return (
    <div
      ref={raiz}
      className={className}
      onKeyDown={alTeclear}
      onBlur={(e) => {
        const destino = e.relatedTarget
        if (abierto && destino && !e.currentTarget.contains(destino)) alCambiar(false)
      }}
    >
      <button
        ref={disparador}
        type="button"
        data-nivel-barra
        aria-expanded={abierto}
        aria-controls={abierto ? id : undefined}
        aria-label={etiqueta}
        aria-current={activo || undefined}
        title={etiqueta}
        onClick={() => alCambiar(!abierto)}
        className={claseBoton}
      >
        {boton}
      </button>
      <Presence present={abierto}>
        <div
          ref={panel}
          id={id}
          data-state={abierto ? 'open' : 'closed'}
          // Mientras se desvanece ya no recibe foco ni clics.
          inert={!abierto}
          className={cn(
            'absolute top-full z-desplegable max-h-[calc(100dvh-var(--alto-barra)-0.5rem)] overflow-y-auto overscroll-contain rounded-b-md border bg-surface p-1 text-surface-foreground shadow-md',
            MOV_DESPLEGABLE,
            clasePanel,
          )}
        >
          {children}
        </div>
      </Presence>
    </div>
  )
}
