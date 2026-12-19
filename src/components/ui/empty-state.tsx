import type { ComponentProps, ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** Estado vacío: explica qué falta y qué hacer. */
export function EmptyState({
  icono,
  titulo,
  descripcion,
  accion,
  className,
}: {
  icono?: ReactNode
  titulo: string
  descripcion?: string
  accion?: ReactNode
} & Omit<ComponentProps<'div'>, 'title'>) {
  return (
    <div
      className={cn(
        'flex flex-col items-center gap-2 rounded-lg border border-dashed bg-surface px-6 py-10 text-center',
        className,
      )}
    >
      {icono && <div className="text-muted-foreground [&_svg]:size-8">{icono}</div>}
      <p className="font-semibold">{titulo}</p>
      {descripcion && <p className="max-w-sm text-sm text-muted-foreground">{descripcion}</p>}
      {accion && <div className="mt-2">{accion}</div>}
    </div>
  )
}
