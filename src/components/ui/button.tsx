import type { ComponentProps } from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'

// eslint-disable-next-line react-refresh/only-export-components
export const buttonVariants = cva(
  'inline-flex shrink-0 items-center justify-center gap-2 rounded-md text-sm font-medium whitespace-nowrap transition-[background-color,color,scale,box-shadow] duration-rapido ease-estandar active:scale-[.98] active:duration-instante disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        principal: 'bg-primary text-primary-foreground hover:bg-primary/90 shadow-sm',
        secundaria: 'bg-secondary text-secondary-foreground hover:bg-secondary/70',
        contorno: 'border border-input bg-surface text-foreground hover:bg-muted',
        fantasma: 'text-foreground hover:bg-muted',
        peligro: 'bg-destructive text-destructive-foreground hover:bg-destructive/90 shadow-sm',
      },
      size: {
        default: 'min-h-10 px-4 py-2',
        sm: 'min-h-10 px-3 text-sm',
        lg: 'min-h-11 px-6 text-base',
        icon: 'size-10',
      },
    },
    defaultVariants: { variant: 'principal', size: 'default' },
  },
)

export interface ButtonProps extends ComponentProps<'button'>, VariantProps<typeof buttonVariants> {
  asChild?: boolean
  /** Muestra un indicador y bloquea el botón mientras la acción está en curso. */
  cargando?: boolean
}

export function Button({
  className,
  variant,
  size,
  asChild = false,
  cargando = false,
  disabled,
  children,
  ...props
}: ButtonProps) {
  if (asChild) {
    return (
      <Slot className={cn(buttonVariants({ variant, size }), className)} {...props}>
        {children}
      </Slot>
    )
  }
  return (
    <button
      type="button"
      className={cn(buttonVariants({ variant, size }), className)}
      disabled={disabled || cargando}
      aria-busy={cargando || undefined}
      {...props}
    >
      {cargando && <Loader2 className="animate-spin" aria-hidden />}
      {children}
    </button>
  )
}
