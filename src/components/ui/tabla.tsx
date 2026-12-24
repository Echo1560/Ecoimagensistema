import { useEffect, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface ColumnaTabla<T> {
  clave: string
  titulo: string
  celda: (fila: T) => ReactNode
  /** Montos y cantidades: a la derecha, con cifras del mismo ancho y sin partirse. */
  numerica?: boolean
  /** El título es un botón que ordena por esta columna (necesita `orden`). */
  ordenable?: boolean
  className?: string
}

export interface OrdenTabla {
  clave: string
  ascendente: boolean
  alOrdenar: (clave: string) => void
}

/** Indica si la caja se desplaza a lo ancho: solo entonces debe recibir el foco. */
function useDesborda() {
  // Ref de callback: la caja puede aparecer después, cuando una tabla vacía recibe filas.
  const [el, caja] = useState<HTMLDivElement | null>(null)
  const [desborda, setDesborda] = useState(false)
  useEffect(() => {
    if (!el || typeof ResizeObserver === 'undefined') return
    const medir = () =>
      setDesborda(el.scrollWidth > el.clientWidth && getComputedStyle(el).overflowX === 'auto')
    const observador = new ResizeObserver(medir)
    observador.observe(el)
    if (el.firstElementChild) observador.observe(el.firstElementChild)
    return () => observador.disconnect()
  }, [el])
  return { caja, desborda }
}

/**
 * Tabla de datos. Desde 1024 px la cabecera queda fija bajo la barra; por debajo, la tabla se
 * desplaza dentro de su caja. Con `tarjetas`, cada fila pasa a tarjeta por debajo de 640 px.
 */
export function Tabla<T>({
  titulo,
  columnas,
  filas,
  claveFila,
  acciones,
  tarjetas = false,
  vacio,
  orden,
  pie,
  claseFila,
  datosFila,
  className,
}: {
  /** Nombre accesible de la tabla. */
  titulo: string
  columnas: ColumnaTabla<T>[]
  filas: T[]
  claveFila: (fila: T) => string | number
  /** Hasta 2 botones por fila; el resto, en `MenuAcciones`. */
  acciones?: (fila: T) => ReactNode
  tarjetas?: boolean
  /** Se muestra en lugar de la tabla cuando no hay filas. */
  vacio?: ReactNode
  /** Columna por la que está ordenada. En modo `tarjetas` la cabecera no se ve en el celular. */
  orden?: OrdenTabla
  /** Fila de totales: un `<tr>`. */
  pie?: ReactNode
  claseFila?: (fila: T) => string | undefined
  /** Atributos `data-*` de la fila. */
  datosFila?: (fila: T) => Record<`data-${string}`, string>
  className?: string
}) {
  const { caja, desborda } = useDesborda()
  if (filas.length === 0 && vacio) return <>{vacio}</>

  // `display: block` quita a la tabla su semántica: en modo tarjeta se declaran los roles.
  const rol = (r: string) => (tarjetas ? r : undefined)
  const th =
    'h-10 bg-muted px-3 text-xs font-medium text-muted-foreground whitespace-nowrap lg:sticky lg:top-[calc(var(--alto-barra)+var(--alto-franja))] lg:z-pegajoso lg:shadow-[inset_0_-1px_0_var(--border)] lg:first:rounded-tl-lg lg:last:rounded-tr-lg'

  return (
    <div
      ref={caja}
      {...(desborda ? { tabIndex: 0, role: 'region', 'aria-label': titulo } : {})}
      className={cn(
        'w-full overflow-x-auto rounded-lg border bg-surface text-surface-foreground lg:overflow-visible',
        tarjetas && 'max-sm:border-0 max-sm:bg-transparent',
        className,
      )}
    >
      <table
        role={rol('table')}
        aria-label={titulo}
        className={cn('w-full text-sm', tarjetas && 'max-sm:block')}
      >
        <thead role={rol('rowgroup')} className={cn('border-b', tarjetas && 'max-sm:sr-only')}>
          <tr role={rol('row')}>
            {columnas.map((c) => (
              <th
                key={c.clave}
                scope="col"
                role={rol('columnheader')}
                aria-sort={
                  !orden || !c.ordenable
                    ? undefined
                    : orden.clave !== c.clave
                      ? 'none'
                      : orden.ascendente
                        ? 'ascending'
                        : 'descending'
                }
                className={cn(th, c.numerica ? 'text-right' : 'text-left')}
              >
                {orden && c.ordenable ? (
                  <button
                    type="button"
                    onClick={() => orden.alOrdenar(c.clave)}
                    className={cn(
                      '-mx-2 inline-flex items-center gap-1 rounded-md px-2 transition-colors duration-rapido ease-estandar hover:text-foreground',
                      orden.clave === c.clave && 'text-foreground',
                    )}
                  >
                    {c.titulo}
                    {orden.clave === c.clave &&
                      (orden.ascendente ? (
                        <ArrowUp className="size-3.5" aria-hidden />
                      ) : (
                        <ArrowDown className="size-3.5" aria-hidden />
                      ))}
                  </button>
                ) : (
                  c.titulo
                )}
              </th>
            ))}
            {acciones && (
              <th scope="col" role={rol('columnheader')} className={cn(th, 'text-right')}>
                Acciones
              </th>
            )}
          </tr>
        </thead>
        <tbody role={rol('rowgroup')} className={cn(tarjetas && 'max-sm:block max-sm:space-y-3')}>
          {filas.map((f) => (
            <tr
              key={claveFila(f)}
              role={rol('row')}
              {...datosFila?.(f)}
              className={cn(
                'h-10 border-b transition-colors duration-rapido ease-estandar last:border-0 hover:bg-muted/50',
                acciones && 'h-11',
                tarjetas &&
                  'max-sm:block max-sm:h-auto max-sm:rounded-lg max-sm:border max-sm:bg-surface max-sm:p-3 max-sm:last:border',
                claseFila?.(f),
              )}
            >
              {columnas.map((c) => (
                <td
                  key={c.clave}
                  role={rol('cell')}
                  className={cn(
                    'px-3 py-1.5 align-middle',
                    c.numerica && 'text-right whitespace-nowrap tabular-nums',
                    tarjetas &&
                      'max-sm:flex max-sm:items-baseline max-sm:justify-between max-sm:gap-4 max-sm:px-0 max-sm:py-1 max-sm:text-right',
                    c.className,
                  )}
                >
                  {tarjetas && (
                    // La cabecera ya da el nombre de la columna al lector de pantalla.
                    <span
                      aria-hidden
                      className="shrink-0 text-xs font-medium text-muted-foreground sm:hidden"
                    >
                      {c.titulo}
                    </span>
                  )}
                  {tarjetas ? (
                    <span className="min-w-0 break-words">{c.celda(f)}</span>
                  ) : (
                    c.celda(f)
                  )}
                </td>
              ))}
              {acciones && (
                <td
                  role={rol('cell')}
                  className={cn('px-3 py-0.5', tarjetas && 'max-sm:block max-sm:px-0 max-sm:pt-2')}
                >
                  <div className="flex items-center justify-end gap-1">{acciones(f)}</div>
                </td>
              )}
            </tr>
          ))}
        </tbody>
        {pie && (
          <tfoot role={rol('rowgroup')} className="border-t bg-muted/60 font-semibold">
            {pie}
          </tfoot>
        )}
      </table>
    </div>
  )
}
