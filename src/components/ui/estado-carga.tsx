import { cn } from '@/lib/utils'
import { Skeleton } from './skeleton'

/**
 * Esqueleto con la forma de lo que va a salir. Aparece solo si la carga pasa de 200 ms (retraso
 * en CSS, sin temporizadores). Al refrescar no se usa: los datos anteriores siguen a la vista.
 */
export function EstadoCarga({
  forma = 'tabla',
  filas = 5,
  etiqueta = 'Cargando…',
  className,
}: {
  forma?: 'tabla' | 'tarjetas' | 'ficha'
  filas?: number
  /** Texto para lectores de pantalla. */
  etiqueta?: string
  className?: string
}) {
  const lista = Array.from({ length: filas }, (_, i) => i)
  return (
    <div role="status" className={cn('animate-aparecer-tarde', className)}>
      <span className="sr-only">{etiqueta}</span>
      {forma === 'tabla' && (
        <div className="overflow-hidden rounded-lg border bg-surface">
          <div className="border-b bg-muted p-3">
            <Skeleton className="h-4 w-1/3" />
          </div>
          {lista.map((i) => (
            <div key={i} className="flex h-11 items-center gap-6 border-b px-3 last:border-0">
              <Skeleton className="h-4 flex-1" />
              <Skeleton className="h-4 w-1/4" />
              <Skeleton className="h-4 w-1/6" />
            </div>
          ))}
        </div>
      )}
      {forma === 'tarjetas' && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {lista.map((i) => (
            <div key={i} className="space-y-3 rounded-lg border bg-surface p-4">
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-8 w-2/3" />
            </div>
          ))}
        </div>
      )}
      {forma === 'ficha' && (
        <div className="space-y-4 rounded-lg border bg-surface p-4">
          <Skeleton className="h-6 w-1/2" />
          {lista.map((i) => (
            <Skeleton key={i} className="h-4 w-full" />
          ))}
        </div>
      )}
    </div>
  )
}
