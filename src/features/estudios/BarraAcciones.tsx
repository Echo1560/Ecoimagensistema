import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** Acciones de la pantalla, siempre a la vista abajo. A la izquierda, el avance o lo que falta. */
export function BarraAcciones({
  estado,
  children,
  className,
}: {
  estado?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <div
      role="group"
      aria-label="Acciones"
      className={cn(
        // Sin acciones no se pinta una barra vacía.
        'sticky bottom-0 z-pegajoso -mx-4 -mb-4 flex flex-wrap items-center gap-2 border-t bg-surface px-4 py-3 text-surface-foreground empty:hidden print:hidden',
        className,
      )}
    >
      {estado && <div className="min-w-0 text-sm max-sm:basis-full sm:mr-auto">{estado}</div>}
      {children}
    </div>
  )
}
