import { useId, useRef, type ReactNode } from 'react'
import { Search, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from './button'
import { Input } from './input'

/** Filtros de una lista: búsqueda primero, filtros después, «Limpiar» y número de resultados. */
export function BarraFiltros({
  etiqueta = 'Filtros',
  busqueda,
  children,
  activos = false,
  alLimpiar,
  resultados,
  className,
}: {
  /** Nombre accesible de la barra. */
  etiqueta?: string
  busqueda?: {
    etiqueta: string
    valor: string
    alCambiar: (valor: string) => void
    placeholder?: string
  }
  /** Los demás filtros, normalmente dentro de `Campo`. */
  children?: ReactNode
  /** Hay algún filtro puesto: muestra «Limpiar». */
  activos?: boolean
  alLimpiar?: () => void
  /** Texto con el número de resultados: «12 servicios». Se anuncia al cambiar. */
  resultados?: string
  className?: string
}) {
  const id = useId()
  const barra = useRef<HTMLDivElement>(null)

  function limpiar() {
    // El botón desaparece al limpiar: el foco pasa al primer filtro para no perderse.
    barra.current?.querySelector<HTMLElement>('input, select, [role="combobox"]')?.focus()
    alLimpiar?.()
  }

  return (
    <div
      ref={barra}
      role="search"
      aria-label={etiqueta}
      className={cn('flex flex-wrap items-end gap-3', className)}
    >
      {busqueda && (
        <div className="min-w-0 flex-1 basis-60 space-y-1 sm:max-w-sm">
          <label htmlFor={id} className="block text-sm font-medium">
            {busqueda.etiqueta}
          </label>
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              id={id}
              type="search"
              className="pl-9"
              value={busqueda.valor}
              placeholder={busqueda.placeholder}
              autoComplete="off"
              onChange={(e) => busqueda.alCambiar(e.target.value)}
            />
          </div>
        </div>
      )}
      {children}
      {activos && alLimpiar && (
        <Button variant="fantasma" onClick={limpiar} aria-label="Limpiar filtros">
          <X aria-hidden />
          Limpiar
        </Button>
      )}
      <p
        role="status"
        className="flex min-h-10 items-center text-sm text-muted-foreground tabular-nums sm:ml-auto"
      >
        {resultados}
      </p>
    </div>
  )
}
