import type { ComponentProps } from 'react'
import * as Tabs from '@radix-ui/react-tabs'
import { cn } from '@/lib/utils'

/** Pestañas con flechas del teclado: `Pestanas` > `ListaPestanas` > `Pestana`, y `PanelPestana`. */
export const Pestanas = Tabs.Root

/** `aria-label` es obligatorio: dice qué se elige con las pestañas. */
export function ListaPestanas({
  className,
  ...props
}: ComponentProps<typeof Tabs.List> & { 'aria-label': string }) {
  return <Tabs.List className={cn('flex gap-1 overflow-x-auto border-b', className)} {...props} />
}

export function Pestana({ className, ...props }: ComponentProps<typeof Tabs.Trigger>) {
  return (
    <Tabs.Trigger
      className={cn(
        'relative inline-flex min-h-10 shrink-0 items-center gap-2 px-3 text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors duration-rapido ease-estandar',
        'after:absolute after:inset-x-0 after:bottom-0 after:h-[3px] after:origin-center after:scale-x-0 after:bg-marca after:transition-[scale] after:duration-base after:ease-estandar',
        'hover:text-foreground focus-visible:-outline-offset-2 disabled:opacity-50 data-[state=active]:text-primary data-[state=active]:after:scale-x-100',
        className,
      )}
      {...props}
    />
  )
}

export function PanelPestana({ className, ...props }: ComponentProps<typeof Tabs.Content>) {
  return <Tabs.Content className={cn('pt-4', className)} {...props} />
}
