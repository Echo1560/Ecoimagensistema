import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * Datos del paciente siempre a la vista, pegados bajo la barra. Solo pinta lo que recibe: la
 * pantalla decide qué puede ver cada rol.
 */
export function FranjaPaciente({
  nombre,
  identificacion,
  edad,
  sexo,
  orden,
  children,
  className,
}: {
  nombre: string
  identificacion?: string | null
  /** Ya calculada, con su unidad: «34 años», «8 meses». */
  edad?: string | null
  sexo?: string | null
  orden?: string | null
  /** Estado o acciones, a la derecha. */
  children?: ReactNode
  className?: string
}) {
  // Lo pegajoso de más abajo (la cabecera de `Tabla`) y el foco se colocan bajo la franja, que puede
  // ocupar más de una línea. La franja solo se pega dentro de su contenedor: ahí va la variable.
  const franja = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const el = franja.current
    const contenedor = el?.parentElement
    if (!el || !contenedor || typeof ResizeObserver === 'undefined') return
    const raiz = document.documentElement
    const observador = new ResizeObserver(() => {
      const alto = `${el.offsetHeight}px`
      contenedor.style.setProperty('--alto-franja', alto)
      raiz.style.scrollPaddingTop = `calc(var(--alto-barra) + ${alto} + 0.5rem)`
    })
    observador.observe(el)
    return () => {
      observador.disconnect()
      contenedor.style.removeProperty('--alto-franja')
      raiz.style.scrollPaddingTop = ''
    }
  }, [])

  const datos = [
    { termino: 'Identificación', valor: identificacion },
    { termino: 'Edad', valor: edad },
    { termino: 'Sexo', valor: sexo },
    { termino: 'Orden', valor: orden },
  ].filter((d) => d.valor)
  return (
    <section
      ref={franja}
      aria-label="Paciente"
      className={cn(
        'sticky top-(--alto-barra) z-pegajoso flex flex-wrap items-center justify-between gap-x-6 gap-y-1 rounded-b-lg border bg-surface px-4 py-2 text-surface-foreground shadow-sm print:hidden',
        className,
      )}
    >
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-0.5">
        <p className="font-semibold break-words">{nombre}</p>
        {datos.length > 0 && (
          <dl className="flex flex-wrap gap-x-4 gap-y-0.5 text-sm">
            {datos.map((d) => (
              <div key={d.termino} className="flex gap-1 whitespace-nowrap">
                <dt className="text-muted-foreground">{d.termino}:</dt>
                <dd className="tabular-nums">{d.valor}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </section>
  )
}
