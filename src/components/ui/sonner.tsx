import { Toaster as Sonner, type ToasterProps } from 'sonner'
import { useTema } from '@/theme/theme-context'

/** Notificaciones (sonner) abajo a la izquierda, para no tapar el botón de cobro. Entran deslizándose y se anuncian a lectores de pantalla (aria-live). */
export function Toaster(props: ToasterProps) {
  const { efectivo } = useTema()
  return (
    <Sonner
      theme={efectivo === 'noche' ? 'dark' : 'light'}
      position="bottom-left"
      style={{ zIndex: 60 }}
      toastOptions={{
        classNames: {
          toast: '!bg-surface !text-surface-foreground !border-border',
          description: '!text-muted-foreground',
        },
      }}
      {...props}
    />
  )
}
