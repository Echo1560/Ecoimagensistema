import { useEffect, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { enfocarPrimerError } from '@/lib/formulario'
import { useCambiosSinGuardar } from '@/lib/salida'
import { cn } from '@/lib/utils'
import { Aviso } from './aviso'
import { Button } from './button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './dialog'
import { DialogoConfirmar } from './dialogo-confirmar'

/**
 * Alta o edición en un diálogo, sin empujar la tabla. Con cambios, Esc, el clic fuera, la «X» y
 * «Cancelar» piden confirmación; sin cambios, se cierra. Mientras guarda no se cierra.
 */
export function DialogoFormulario({
  abierto,
  alCerrar,
  titulo,
  descripcion,
  conCambios,
  guardando = false,
  error,
  guardar = 'Guardar',
  guardandoTexto = 'Guardando…',
  deshabilitado = false,
  alEnviar,
  className,
  children,
}: {
  abierto: boolean
  alCerrar: () => void
  titulo: string
  descripcion?: ReactNode
  /** Hay algo escrito que se perdería al cerrar. */
  conCambios: boolean
  guardando?: boolean
  /** Error general, por ejemplo el de la base. Los de un campo van en su `Campo`. */
  error?: string
  /** Texto del botón que envía. */
  guardar?: string
  guardandoTexto?: string
  /** Impide enviar mientras falte algo. */
  deshabilitado?: boolean
  alEnviar: () => void
  className?: string
  children: ReactNode
}) {
  const [descartando, setDescartando] = useState(false)
  const formulario = useRef<HTMLFormElement>(null)
  const avisoError = useRef<HTMLDivElement>(null)
  useCambiosSinGuardar(abierto && conCambios)

  // El botón estuvo deshabilitado y perdió el foco: pasa al mensaje.
  useEffect(() => {
    if (error) avisoError.current?.focus()
  }, [error])

  function cerrar() {
    if (guardando) return
    if (conCambios) setDescartando(true)
    else alCerrar()
  }

  return (
    <Dialog open={abierto} onOpenChange={(nuevo) => !nuevo && cerrar()}>
      <DialogContent
        className={className}
        {...(descripcion ? {} : { 'aria-describedby': undefined })}
      >
        <DialogHeader className="pr-8">
          <DialogTitle>{titulo}</DialogTitle>
          {descripcion && <DialogDescription>{descripcion}</DialogDescription>}
        </DialogHeader>
        <form
          ref={formulario}
          aria-label={titulo}
          className="grid min-w-0 gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (guardando) return
            // Los errores de los campos se pintan ya, para llevar el foco al primero.
            flushSync(alEnviar)
            enfocarPrimerError(formulario.current)
          }}
        >
          {error && (
            <Aviso ref={avisoError} tipo="error" tabIndex={-1} className="outline-none">
              {error}
            </Aviso>
          )}
          {children}
          <DialogFooter>
            <Button variant="contorno" disabled={guardando} onClick={cerrar}>
              Cancelar
            </Button>
            <Button type="submit" cargando={guardando} disabled={deshabilitado}>
              {guardando ? guardandoTexto : guardar}
            </Button>
          </DialogFooter>
        </form>
        <DialogoConfirmar
          abierto={descartando}
          alCambiar={setDescartando}
          titulo="¿Cerrar sin guardar?"
          descripcion="Lo que escribió en este formulario se perderá."
          confirmar="Sí, descartar"
          cancelar="Seguir editando"
          alConfirmar={alCerrar}
        />
      </DialogContent>
    </Dialog>
  )
}

/** Dos columnas desde 640 px para los campos cortos de un formulario. */
export function DosColumnas({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn('grid items-start gap-4 sm:grid-cols-2', className)}>{children}</div>
}
