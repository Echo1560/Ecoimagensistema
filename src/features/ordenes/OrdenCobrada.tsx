import { CircleCheck } from 'lucide-react'
import { aMonto, comparar, formatearUSD, type Monto } from '@/lib/dinero'
import { Button } from '@/components/ui/button'
import type { OrdenCreada, ResultadoCobro } from './api'
import { ImprimirOrden } from './ImprimirOrden'

/** Cobro terminado: vuelto, turnos e impresión a la vista, sin desplazar. */
export function OrdenCobrada({
  nombre,
  resultado,
  vuelto,
  turnos,
  onTerminar,
}: {
  nombre: string
  resultado: ResultadoCobro
  vuelto: Monto
  turnos: OrdenCreada['turnos']
  onTerminar: () => void
}) {
  const pagada = resultado.estado_pago === 'PAGADO'
  return (
    <article
      aria-label="Orden cobrada"
      className="max-w-2xl space-y-4 rounded-lg border bg-surface p-4 shadow-sm"
    >
      <div className="space-y-1">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <CircleCheck className="size-5 shrink-0 text-estado-completado-fg" aria-hidden />
          {pagada ? 'Orden pagada' : 'Abono registrado'}
        </h2>
        <p className="text-sm">
          {resultado.codigo} · {nombre} · Total {formatearUSD(aMonto(resultado.total))}
          {!pagada && <> · Saldo pendiente {formatearUSD(aMonto(resultado.saldo))}</>}
        </p>
        {resultado.recibo && (
          <p className="font-medium">
            Recibo {resultado.recibo.numero} · {formatearUSD(aMonto(resultado.recibo.total))}
          </p>
        )}
      </div>
      {comparar(vuelto, '0') > 0 && (
        <p className="rounded-lg bg-estado-completado p-3 text-2xl font-bold text-estado-completado-fg tabular-nums">
          Vuelto: {formatearUSD(vuelto)}
        </p>
      )}
      {turnos.length > 0 && (
        <div>
          <h3 className="text-sm font-medium text-muted-foreground">Turnos</h3>
          <ul className="mt-1 flex flex-wrap gap-2">
            {turnos.map((t) => (
              <li
                key={t.codigo}
                className="rounded-md border px-3 py-2 text-lg font-semibold whitespace-nowrap tabular-nums"
              >
                {t.codigo}
              </li>
            ))}
          </ul>
        </div>
      )}
      <ImprimirOrden ordenId={resultado.orden_id} conRecibo={resultado.recibo !== null} />
      <Button
        autoFocus
        // Un Enter que sigue pulsado desde «Cobrar» no debe cerrar esta pantalla.
        onKeyDown={(e) => {
          if (e.repeat) e.preventDefault()
        }}
        onClick={onTerminar}
      >
        Terminar
      </Button>
    </article>
  )
}
