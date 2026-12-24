import { Aviso } from '@/components/ui/aviso'
import { BarraFiltros } from '@/components/ui/barra-filtros'
import { Button } from '@/components/ui/button'
import { Campo } from '@/components/ui/campo'
import { Input } from '@/components/ui/input'
import { formatearFecha } from '@/lib/fechas'
import type { PeriodoPanel } from './api'
import type { Periodo } from './periodo'

const PERIODOS: { valor: PeriodoPanel; etiqueta: string }[] = [
  { valor: 'HOY', etiqueta: 'Hoy' },
  { valor: 'SEMANA', etiqueta: 'Semana' },
  { valor: 'MES', etiqueta: 'Mes' },
  { valor: 'ANIO', etiqueta: 'Año' },
  { valor: 'RANGO', etiqueta: 'Rango libre' },
]

/** `24/12/2026` o `01/12/2026 al 31/12/2026`. */
function textoRango(desde: string, hasta: string): string {
  return desde === hasta
    ? formatearFecha(desde)
    : `${formatearFecha(desde)} al ${formatearFecha(hasta)}`
}

/** Filtro de período común del Panel y los reportes. Cambiar una fecha pasa a «Rango libre». */
export function FiltroPeriodo({
  periodo: p,
  anterior,
  className,
}: {
  periodo: Periodo
  /** Período con el que se compara, si el reporte compara. */
  anterior?: { desde: string; hasta: string }
  className?: string
}) {
  const comparado = anterior && `comparado con ${textoRango(anterior.desde, anterior.hasta)}`
  return (
    <div className={className}>
      <BarraFiltros
        etiqueta="Período del reporte"
        resultados={
          p.valido
            ? [textoRango(p.desde, p.hasta), comparado].filter(Boolean).join(' · ')
            : undefined
        }
      >
        <div role="group" aria-label="Período" className="flex flex-wrap gap-1">
          {PERIODOS.map(({ valor, etiqueta }) => (
            <Button
              key={valor}
              variant={p.periodo === valor ? 'principal' : 'contorno'}
              className="px-3"
              aria-pressed={p.periodo === valor}
              onClick={() => p.elegir(valor)}
            >
              {etiqueta}
            </Button>
          ))}
        </div>
        <Campo etiqueta="Desde">
          {(c) => (
            <Input
              {...c}
              type="date"
              value={p.desde}
              onChange={(e) => p.cambiarDesde(e.target.value)}
              className="w-auto"
            />
          )}
        </Campo>
        <Campo etiqueta="Hasta">
          {(c) => (
            <Input
              {...c}
              type="date"
              value={p.hasta}
              onChange={(e) => p.cambiarHasta(e.target.value)}
              className="w-auto"
            />
          )}
        </Campo>
      </BarraFiltros>
      {!p.valido && (
        <Aviso tipo="error" className="mt-3">
          {p.desde && p.hasta
            ? 'La fecha «Desde» no puede ser posterior a «Hasta».'
            : 'Elija las dos fechas.'}
        </Aviso>
      )}
    </div>
  )
}
