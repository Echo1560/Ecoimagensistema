import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export type EstadoEstudio = 'pendiente' | 'en_proceso' | 'por_validar' | 'completado' | 'anulado'

const ESTILO: Record<EstadoEstudio, { etiqueta: string; clase: string }> = {
  pendiente: { etiqueta: 'Pendiente', clase: 'bg-estado-pendiente text-estado-pendiente-fg' },
  en_proceso: { etiqueta: 'En proceso', clase: 'bg-estado-proceso text-estado-proceso-fg' },
  por_validar: { etiqueta: 'Por validar', clase: 'bg-estado-validar text-estado-validar-fg' },
  completado: { etiqueta: 'Completado', clase: 'bg-estado-completado text-estado-completado-fg' },
  anulado: { etiqueta: 'Anulado', clase: 'bg-estado-anulado text-estado-anulado-fg line-through' },
}

/** Insignia de estado: se distingue por color y por texto (nunca solo por color). */
export function BadgeEstado({
  estado,
  className,
  ...props
}: { estado: EstadoEstudio } & ComponentProps<'span'>) {
  const { etiqueta, clase } = ESTILO[estado]
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap',
        clase,
        className,
      )}
      {...props}
    >
      {etiqueta}
    </span>
  )
}
