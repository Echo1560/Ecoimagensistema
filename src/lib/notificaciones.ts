import { toast } from 'sonner'

const ID_PASO = 'paso-siguiente'

/** Lo hecho, con el paso siguiente a un clic. */
export function notificarConPaso(mensaje: string, etiqueta: string, alSeguir: () => void): void {
  toast.success(mensaje, {
    id: ID_PASO,
    duration: 8000,
    action: { label: etiqueta, onClick: alSeguir },
  })
}

/** La pantalla del paso ya está abierta: la notificación que llevaba a ella sobra. */
export function quitarPaso(): void {
  toast.dismiss(ID_PASO)
}

/** Para lo reversible: se hace al momento y «Deshacer» queda disponible 8 segundos. */
export function notificarConDeshacer(mensaje: string, alDeshacer: () => void): void {
  toast.success(mensaje, {
    duration: 8000,
    action: { label: 'Deshacer', onClick: alDeshacer },
  })
}
