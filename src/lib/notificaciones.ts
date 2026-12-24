import { toast } from 'sonner'

/** Lo hecho, con el paso siguiente a un clic. */
export function notificarConPaso(mensaje: string, etiqueta: string, alSeguir: () => void): void {
  toast.success(mensaje, { duration: 8000, action: { label: etiqueta, onClick: alSeguir } })
}

/** Para lo reversible: se hace al momento y «Deshacer» queda disponible 8 segundos. */
export function notificarConDeshacer(mensaje: string, alDeshacer: () => void): void {
  toast.success(mensaje, {
    duration: 8000,
    action: { label: 'Deshacer', onClick: alDeshacer },
  })
}
