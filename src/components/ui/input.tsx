import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export const campoBase =
  'w-full min-w-0 rounded-md border border-input bg-surface px-3 py-2 text-base text-foreground shadow-xs transition-[border-color,box-shadow] duration-rapido ease-estandar placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 sm:text-sm'

export function Input({ className, type = 'text', ...props }: ComponentProps<'input'>) {
  return <input type={type} className={cn(campoBase, 'min-h-10', className)} {...props} />
}
