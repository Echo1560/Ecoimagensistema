import type { ComponentProps, ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** Casilla de verificación con su texto: toda la fila de 40 px se puede pulsar. */
export function Casilla({
  children,
  className,
  ...props
}: Omit<ComponentProps<'input'>, 'type'> & { children: ReactNode }) {
  return (
    <label className={cn('flex min-h-10 items-center gap-2 text-sm', className)}>
      <input type="checkbox" className="size-4 shrink-0 accent-primary" {...props} />
      {children}
    </label>
  )
}
