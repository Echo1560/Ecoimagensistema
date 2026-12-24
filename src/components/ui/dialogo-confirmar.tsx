import { useEffect, useRef, useState, type ReactNode } from 'react'
import * as AlertDialog from '@radix-ui/react-alert-dialog'
import { mensajeDeError } from '@/lib/errores'
import { cn } from '@/lib/utils'
import { Aviso } from './aviso'
import { Button } from './button'
import { CapaDesplegable } from './capa'
import { useDevolverFoco } from './foco'
import { MOV_DIALOGO, VELO } from './movimiento'

export interface DialogoConfirmarProps {
  abierto: boolean
  alCambiar: (abierto: boolean) => void
  /** Pregunta concreta: «¿Cerrar la caja?». */
  titulo: string
  /** Qué pasará al confirmar. */
  descripcion: ReactNode
  /** Repite el verbo: «Sí, cerrar caja». */
  confirmar: string
  cancelar?: string
  /** Botón de peligro (por defecto) o principal. */
  tono?: 'peligro' | 'principal'
  /** Impide confirmar mientras falte algo, por ejemplo el motivo. */
  deshabilitado?: boolean
  /** Si devuelve una promesa, el diálogo espera: se cierra al cumplirse y muestra el error si falla. */
  alConfirmar: () => void | Promise<unknown>
  /** Contenido extra: resumen, motivo… */
  children?: ReactNode
}

/** Confirmación de lo irreversible. El foco empieza en Cancelar, Esc cierra y el foco vuelve. */
export function DialogoConfirmar({
  abierto,
  alCambiar,
  titulo,
  descripcion,
  confirmar,
  cancelar = 'Cancelar',
  tono = 'peligro',
  deshabilitado = false,
  alConfirmar,
  children,
}: DialogoConfirmarProps) {
  const [enCurso, setEnCurso] = useState(false)
  const [error, setError] = useState('')
  // El estado tarda un pintado en deshabilitar el botón: la referencia frena el doble clic.
  const ocupado = useRef(false)
  const botonCancelar = useRef<HTMLButtonElement>(null)
  const foco = useDevolverFoco()

  // Los botones estuvieron deshabilitados y perdieron el foco: vuelve a Cancelar.
  useEffect(() => {
    if (error) botonCancelar.current?.focus()
  }, [error])

  function cambiar(nuevo: boolean) {
    if (ocupado.current) return
    setError('')
    alCambiar(nuevo)
  }

  async function aceptar() {
    if (ocupado.current) return
    ocupado.current = true
    setError('')
    try {
      const resultado = alConfirmar()
      if (resultado instanceof Promise) {
        setEnCurso(true)
        await resultado
      }
      alCambiar(false)
    } catch (e) {
      setError(mensajeDeError(e))
    } finally {
      ocupado.current = false
      setEnCurso(false)
    }
  }

  return (
    <AlertDialog.Root open={abierto} onOpenChange={cambiar}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className={VELO} />
        <AlertDialog.Content
          onOpenAutoFocus={foco.recordar}
          onCloseAutoFocus={foco.devolver}
          className={cn(
            'fixed top-1/2 left-1/2 z-dialogo grid max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 gap-4 overflow-y-auto rounded-lg border bg-surface p-6 text-surface-foreground shadow-lg',
            MOV_DIALOGO,
          )}
        >
          <div className="flex flex-col gap-1.5">
            <AlertDialog.Title className="text-lg font-semibold">{titulo}</AlertDialog.Title>
            <AlertDialog.Description asChild>
              <div className="text-sm text-muted-foreground">{descripcion}</div>
            </AlertDialog.Description>
          </div>
          <CapaDesplegable value="z-dialogo">{children}</CapaDesplegable>
          {error && <Aviso tipo="error">{error}</Aviso>}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialog.Cancel asChild>
              <Button ref={botonCancelar} variant="contorno" disabled={enCurso}>
                {cancelar}
              </Button>
            </AlertDialog.Cancel>
            <Button
              variant={tono}
              cargando={enCurso}
              disabled={deshabilitado}
              onClick={() => void aceptar()}
            >
              {confirmar}
            </Button>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  )
}
