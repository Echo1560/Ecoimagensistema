import type { ReactNode } from 'react'
import * as Menu from '@radix-ui/react-dropdown-menu'
import { MoreHorizontal } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from './button'
import { useCapaDesplegable } from './capa'
import { MOV_DESPLEGABLE } from './movimiento'

export interface AccionMenu {
  etiqueta: string
  icono?: ReactNode
  alElegir: () => void
  peligro?: boolean
  deshabilitada?: boolean
}

/** Menú «⋯» con las acciones secundarias de una fila o tarjeta. */
export function MenuAcciones({
  registro,
  acciones,
  className,
}: {
  /** De qué registro son: «Ana Pérez», «orden 0012». Va en el nombre accesible. */
  registro: string
  acciones: AccionMenu[]
  className?: string
}) {
  const capa = useCapaDesplegable()
  if (acciones.length === 0) return null
  return (
    // Sin `modal`: no bloquea el desplazamiento de la página ni oculta el resto.
    <Menu.Root modal={false}>
      <Menu.Trigger asChild>
        <Button
          variant="fantasma"
          size="icon"
          aria-label={`Más acciones de ${registro}`}
          className={className}
        >
          <MoreHorizontal aria-hidden />
        </Button>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content
          align="end"
          sideOffset={4}
          collisionPadding={8}
          className={cn(
            'min-w-44 rounded-md border bg-surface p-1 text-surface-foreground shadow-md',
            capa,
            MOV_DESPLEGABLE,
          )}
        >
          {acciones.map((a) => (
            <Menu.Item
              key={a.etiqueta}
              disabled={a.deshabilitada}
              onSelect={a.alElegir}
              className={cn(
                'flex min-h-10 cursor-pointer items-center gap-2 rounded-sm px-3 py-2 text-sm outline-none select-none data-[disabled]:cursor-default data-[disabled]:opacity-50 data-[highlighted]:bg-muted [&_svg]:size-4 [&_svg]:shrink-0',
                a.peligro && 'text-destructive',
              )}
            >
              {a.icono}
              {a.etiqueta}
            </Menu.Item>
          ))}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  )
}
