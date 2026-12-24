import { useEffect, useState } from 'react'
import { CalendarCheck } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { mensajeDeError } from '@/lib/errores'
import { formatearUSD } from '@/lib/dinero'
import {
  alertasResumen,
  cargarResumenDeAyer,
  etiquetaMetodo,
  fechaCorta,
  type ResumenDiario,
} from './resumenDiario'

/**
 * Tarjeta «Resumen de ayer» de Inicio para admin y dueño (TITA-250). Muestra la misma jornada
 * que recibe el dueño por correo; si aún no se generó, la base la calcula al vuelo.
 */
export function ResumenAyer() {
  const [estado, setEstado] = useState<{ r: ResumenDiario | null; error: string | null }>({
    r: null,
    error: null,
  })
  useEffect(() => {
    let vigente = true
    cargarResumenDeAyer().then(
      (r) => vigente && setEstado({ r, error: null }),
      (e: unknown) => vigente && setEstado({ r: null, error: mensajeDeError(e) }),
    )
    return () => {
      vigente = false
    }
  }, [])

  const { r, error } = estado
  const d = r?.datos
  const alertas = d ? alertasResumen(d.alertas) : []
  return (
    <Card data-testid="resumen-ayer" aria-labelledby="resumen-ayer-titulo">
      <CardHeader className="flex-row items-center gap-2 pb-2 text-muted-foreground [&_svg]:size-4">
        <CalendarCheck aria-hidden />
        <CardTitle id="resumen-ayer-titulo" className="text-sm font-medium">
          Resumen de ayer{r ? ` · ${fechaCorta(r.fecha)}` : ''}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        {error && (
          <p role="alert" className="text-error-fg">
            No se pudo cargar el resumen de ayer: {error}
          </p>
        )}
        {!r && !error && <Skeleton data-testid="esqueleto" className="h-16 w-full" />}
        {d && (
          <>
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <Dato titulo="Ingresos" valor={formatearUSD(d.ingresos)} />
              <Dato titulo="Egresos" valor={formatearUSD(d.egresos)} />
              <Dato titulo="Utilidad" valor={formatearUSD(d.utilidad)} />
              <Dato titulo="Órdenes" valor={String(d.ordenes)} />
              <Dato titulo="Estudios" valor={String(d.estudios)} />
            </dl>
            <p className="text-muted-foreground">
              {d.formas_pago
                .map((f) => `${etiquetaMetodo(f.metodo)} ${formatearUSD(f.monto)}`)
                .join(' · ')}
            </p>
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
              {d.areas.map((a) => (
                <li key={a.area}>
                  {a.nombre}: {a.ordenes} orden{a.ordenes === 1 ? '' : 'es'}, {a.estudios} estudio
                  {a.estudios === 1 ? '' : 's'}
                </li>
              ))}
            </ul>
            <p
              data-testid="resumen-ayer-alertas"
              className={alertas.length ? 'font-medium text-foreground' : 'text-muted-foreground'}
            >
              {alertas.length ? `Por revisar: ${alertas.join(', ')}.` : 'Sin alertas por revisar.'}
            </p>
            {!r.guardado && (
              <p className="text-xs text-muted-foreground">
                Calculado ahora: ayer todavía no se cerró ninguna caja.
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}

function Dato({ titulo, valor }: { titulo: string; valor: string }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{titulo}</dt>
      <dd className="text-lg font-semibold tabular-nums">{valor}</dd>
    </div>
  )
}
