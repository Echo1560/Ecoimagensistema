import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Keyboard } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

const ATAJOS: { teclas: string; accion: string }[] = [
  { teclas: 'F2', accion: 'Buscar paciente' },
  { teclas: 'Ctrl + K', accion: 'Buscar paciente desde cualquier pantalla' },
  { teclas: 'F3', accion: 'Nuevo paciente (Recepción)' },
  { teclas: 'F4', accion: 'Editar la ficha abierta (Recepción)' },
  { teclas: 'F5', accion: 'Nueva orden para el paciente abierto (Recepción)' },
  { teclas: 'F8', accion: 'Abrir Turnos del día (Recepción, Dueño y Admin)' },
  { teclas: 'Ctrl + Enter', accion: 'Cobrar o confirmar el formulario en el que está' },
  { teclas: 'Esc', accion: 'Cerrar el diálogo o volver' },
  { teclas: '?', accion: 'Ver esta lista de atajos' },
]

/** ¿El foco está en un campo donde se escribe texto? Ahí `?` es un carácter más. */
function estaEscribiendo(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false
  return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)
}

/**
 * Atajos válidos en toda la app: `?` abre la lista y Ctrl+Enter envía el formulario
 * donde está el foco (cobrar, confirmar, guardar).
 */
export function AtajosGlobales({ conTurnos = false }: { conTurnos?: boolean }) {
  const [abierto, setAbierto] = useState(false)
  const navegar = useNavigate()

  useEffect(() => {
    function alTeclear(e: KeyboardEvent) {
      if (e.key === 'F8' && conTurnos && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault()
        navegar('/turnos')
      } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        const formulario = e.target instanceof HTMLElement ? e.target.closest('form') : null
        // Como un Enter normal: solo si el botón de envío existe y no está deshabilitado
        // (así no se repite un cobro mientras el anterior sigue en curso).
        const boton = formulario?.querySelector<HTMLButtonElement>(
          'button[type="submit"], button:not([type])',
        )
        if (formulario && boton && !boton.disabled) {
          e.preventDefault()
          formulario.requestSubmit(boton)
        }
      } else if (
        e.key === '?' &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !estaEscribiendo(e.target) &&
        !document.querySelector(
          '[role="dialog"][aria-modal="true"], [role="dialog"][data-state="open"]',
        )
      ) {
        e.preventDefault()
        setAbierto(true)
      }
    }
    window.addEventListener('keydown', alTeclear)
    return () => window.removeEventListener('keydown', alTeclear)
  }, [conTurnos, navegar])

  return (
    <>
      <Button
        variant="fantasma"
        size="icon"
        onClick={() => setAbierto(true)}
        aria-label="Atajos de teclado (?)"
        title="Atajos de teclado (?)"
      >
        <Keyboard aria-hidden />
      </Button>
      <Dialog open={abierto} onOpenChange={setAbierto}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Atajos de teclado</DialogTitle>
            <DialogDescription>
              Para trabajar en ventanilla sin soltar el teclado.
            </DialogDescription>
          </DialogHeader>
          <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2 text-sm">
            {ATAJOS.map((a) => (
              <div key={a.teclas} className="contents">
                <dt>
                  <kbd className="rounded border bg-muted px-1.5 py-0.5 text-xs">{a.teclas}</kbd>
                </dt>
                <dd>{a.accion}</dd>
              </div>
            ))}
          </dl>
        </DialogContent>
      </Dialog>
    </>
  )
}
