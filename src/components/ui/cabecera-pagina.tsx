import type { ReactNode } from 'react'
import { ArrowLeft } from 'lucide-react'
import { Link } from 'react-router-dom'
import { cn } from '@/lib/utils'

/** Cabecera común de las pantallas. En `acciones`, un solo botón principal por vista. */
export function CabeceraPagina({
  titulo,
  ayuda,
  volver,
  acciones,
  className,
}: {
  titulo: string
  /** Una línea corta: para qué sirve la pantalla. */
  ayuda?: ReactNode
  volver?: { a: string; etiqueta: string }
  acciones?: ReactNode
  className?: string
}) {
  return (
    <header className={cn('flex flex-wrap items-end justify-between gap-x-4 gap-y-3', className)}>
      <div className="min-w-0">
        {volver && (
          <Link
            to={volver.a}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-md text-sm font-medium text-primary underline-offset-4 hover:underline"
          >
            <ArrowLeft className="size-4" aria-hidden />
            {volver.etiqueta}
          </Link>
        )}
        <h1 className="text-2xl font-semibold break-words">{titulo}</h1>
        {ayuda && <p className="mt-1 text-sm text-muted-foreground">{ayuda}</p>}
      </div>
      {acciones && <div className="flex flex-wrap items-center gap-2">{acciones}</div>}
    </header>
  )
}
