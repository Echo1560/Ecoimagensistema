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
  etiqueta: etiquetaPropia,
  ...props
}: { estado: EstadoEstudio; etiqueta?: string } & ComponentProps<'span'>) {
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
      {etiquetaPropia ?? etiqueta}
    </span>
  )
}

const DESDE_DB: Record<string, { estado: EstadoEstudio; etiqueta: string }> = {
  PENDIENTE: { estado: 'pendiente', etiqueta: 'Pendiente' },
  EN_PROCESO: { estado: 'en_proceso', etiqueta: 'En proceso' },
  POR_VALIDAR: { estado: 'por_validar', etiqueta: 'Por validar' },
  COMPLETADO: { estado: 'completado', etiqueta: 'Completado' },
  ENTREGADO: { estado: 'completado', etiqueta: 'Entregado' },
  ANULADO: { estado: 'anulado', etiqueta: 'Anulado' },
}

/** Insignia a partir del estado tal como viene de la BD (PENDIENTE, EN_PROCESO…). */
export function BadgeEstudio({
  estado,
  ...props
}: { estado: string } & Omit<ComponentProps<typeof BadgeEstado>, 'estado' | 'etiqueta'>) {
  const d = DESDE_DB[estado]
  if (!d) return <span {...props}>{estado}</span>
  return <BadgeEstado estado={d.estado} etiqueta={d.etiqueta} {...props} />
}
