import { Toaster as Sonner, type ToasterProps } from 'sonner'
import { useTema } from '@/theme/theme-context'

/** Toasts (sonner): entran deslizándose y se anuncian a lectores de pantalla (aria-live). */
export function Toaster(props: ToasterProps) {
  const { efectivo } = useTema()
  return (
    <Sonner
      theme={efectivo === 'noche' ? 'dark' : 'light'}
      position="bottom-right"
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
