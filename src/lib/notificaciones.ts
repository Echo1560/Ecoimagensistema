import { toast } from 'sonner'

/** Para lo reversible: se hace al momento y «Deshacer» queda disponible 8 segundos. */
export function notificarConDeshacer(mensaje: string, alDeshacer: () => void): void {
  toast.success(mensaje, {
    duration: 8000,
    action: { label: 'Deshacer', onClick: alDeshacer },
  })
}
