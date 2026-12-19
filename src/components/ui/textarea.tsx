import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'
import { campoBase } from './input'

export function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return <textarea className={cn(campoBase, 'min-h-20', className)} {...props} />
}
