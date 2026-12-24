import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'
import { campoBase } from './input'

/**
 * Lista desplegable del sistema con el estilo común de los campos. Para listas largas o en el
 * celular, donde el selector nativo es más cómodo que `Select`.
 */
export function SelectNativo({ className, ...props }: ComponentProps<'select'>) {
  return <select className={cn(campoBase, 'min-h-10', className)} {...props} />
}
