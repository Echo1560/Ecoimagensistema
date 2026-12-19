import { useEffect, useRef, useState } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { mensajeDeError } from '@/lib/errores'
import { datosImpresion, type ImpresionOrden } from './api'
import { TicketRecibo, TicketsTurno } from './Tickets'

type Que = 'recibo' | 'turnos'

const CLASE_BOTON = 'rounded border px-3 py-1 text-sm font-medium hover:bg-slate-100'
const PX_POR_MM = 96 / 25.4

/**
 * Largo del papel según el ticket más alto, para no gastar rollo de más (`size`
 * no admite `80mm auto`). Nunca menor que el ancho: saldría apaisado.
 */
function reglaPagina(contenedor: HTMLElement): string {
  const px = Math.max(0, ...Array.from(contenedor.children, (c) => (c as HTMLElement).offsetHeight))
  const largo = Math.max(81, Math.ceil(px / PX_POR_MM) + 6)
  return `@media print { @page ticket { size: 80mm ${largo}mm; margin: 0; } }`
}

/** Botones para imprimir o reimprimir el recibo y los turnos en papel de 80 mm (M1-08). */
export function ImprimirOrden({ ordenId, conRecibo }: { ordenId: number; conRecibo: boolean }) {
  const [impresion, setImpresion] = useState<{ que: Que; orden: ImpresionOrden } | null>(null)
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState('')
  const ticket = useRef<HTMLDivElement>(null)
  const estilo = useRef<HTMLStyleElement>(null)

  // Al cerrar el diálogo se retira el ticket: Ctrl+P vuelve a imprimir la pantalla.
  useEffect(() => {
    const limpiar = () => setImpresion(null)
    window.addEventListener('afterprint', limpiar)
    return () => window.removeEventListener('afterprint', limpiar)
  }, [])

  async function imprimir(que: Que) {
    setError('')
    setCargando(true)
    try {
      const orden = await datosImpresion(ordenId)
      if (que === 'recibo' && !orden.recibo) {
        setError('La orden todavía no tiene recibo.')
        return
      }
      // El ticket debe estar en el DOM antes de abrir el diálogo.
      flushSync(() => setImpresion({ que, orden }))
      if (ticket.current && estilo.current) {
        estilo.current.textContent = reglaPagina(ticket.current)
      }
      window.print()
    } catch (e) {
      setError(mensajeDeError(e))
    } finally {
      setCargando(false)
    }
  }

  return (
    <div className="space-y-1">
      <div className="flex flex-wrap gap-2">
        {conRecibo && (
          <button
            type="button"
            onClick={() => void imprimir('recibo')}
            disabled={cargando}
            className={CLASE_BOTON}
          >
            Imprimir recibo
          </button>
        )}
        <button
          type="button"
          onClick={() => void imprimir('turnos')}
          disabled={cargando}
          className={CLASE_BOTON}
        >
          Imprimir turnos
        </button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-error-fg">
          {error}
        </p>
      )}
      {impresion &&
        createPortal(
          <>
            <style ref={estilo} />
            {/* Fuera de la pantalla, con el ancho de impresión para poder medirlo. */}
            <div
              ref={ticket}
              aria-hidden="true"
              className="ticket-80mm a-imprimir absolute top-0 -left-[9999px] w-[72mm] bg-white text-[12px] leading-snug text-black print:static"
            >
              {impresion.que === 'recibo' ? (
                <TicketRecibo orden={impresion.orden} />
              ) : (
                <TicketsTurno orden={impresion.orden} />
              )}
            </div>
          </>,
          document.body,
        )}
    </div>
  )
}
