import { cn } from '@/lib/utils'
import { CLASE_AREA } from './turnos'

/** Código del turno grande, con el color y el texto del área (el color nunca va solo). */
export function CodigoTurno({
  turno,
  area,
  className,
}: {
  turno: string
  area: string
  className?: string
}) {
  return (
    <span
      data-area={area}
      className={cn(
        'inline-flex items-center rounded-md px-2.5 py-0.5 text-lg font-bold tracking-wide tabular-nums',
        CLASE_AREA[area],
        className,
      )}
    >
      {turno}
    </span>
  )
}
