import type { ComponentProps, ReactNode } from 'react'
import { CircleAlert, CircleCheck, Info, TriangleAlert } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from './button'

export type TipoAviso = 'info' | 'exito' | 'atencion' | 'error'

const ESTILO: Record<TipoAviso, { Icono: typeof Info; prefijo: string; clase: string }> = {
  info: {
    Icono: Info,
    prefijo: 'Información',
    clase: 'border-estado-proceso-fg/30 bg-estado-proceso text-estado-proceso-fg',
  },
  exito: {
    Icono: CircleCheck,
    prefijo: 'Listo',
    clase: 'border-estado-completado-fg/30 bg-estado-completado text-estado-completado-fg',
  },
  atencion: {
    Icono: TriangleAlert,
    prefijo: 'Atención',
    clase: 'border-estado-validar-fg/30 bg-estado-validar text-estado-validar-fg',
  },
  error: {
    Icono: CircleAlert,
    prefijo: 'Error',
    clase: 'border-error-fg/30 bg-error text-error-fg',
  },
}

/**
 * Mensaje que se queda en la pantalla. El error interrumpe al lector de pantalla (`alert`); el
 * resto espera su turno (`status`). El tipo se dice con icono y texto, no solo con color.
 */
export function Aviso({
  tipo = 'info',
  titulo,
  accion,
  className,
  children,
  ...props
}: {
  tipo?: TipoAviso
  titulo?: string
  /** Botón o enlace, por ejemplo «Reintentar». */
  accion?: ReactNode
} & Omit<ComponentProps<'div'>, 'title'>) {
  const { Icono, prefijo, clase } = ESTILO[tipo]
  return (
    <div
      role={tipo === 'error' ? 'alert' : 'status'}
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border p-3 text-sm',
        clase,
        className,
      )}
      {...props}
    >
      <Icono className={cn('size-5 shrink-0', titulo && 'self-start')} aria-hidden />
      <div className="min-w-0 flex-1 basis-48">
        <span className="sr-only">{prefijo}: </span>
        {titulo && <p className="font-semibold">{titulo}</p>}
        {children}
      </div>
      {accion}
    </div>
  )
}

/** No se pudo cargar: qué pasó y «Reintentar». Lo que ya estaba en pantalla se queda. */
export function AvisoReintentar({
  children,
  alReintentar,
}: {
  children: ReactNode
  alReintentar: () => void
}) {
  return (
    <Aviso
      tipo="error"
      accion={
        <Button variant="contorno" size="sm" onClick={alReintentar}>
          Reintentar
        </Button>
      }
    >
      {children}
    </Aviso>
  )
}
