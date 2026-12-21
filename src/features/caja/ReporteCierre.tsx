import { formatearUSD } from '@/lib/dinero'
import type { Cierre, Cuadre } from './api'
import { resultado } from './conteo'

const TEXTO_RESULTADO = {
  FALTANTE: 'FALTANTE',
  SOBRANTE: 'SOBRANTE',
  CUADRA: 'CAJA CUADRADA',
} as const

function fechaHora(iso: string): string {
  return new Date(iso).toLocaleString('es-EC', {
    timeZone: 'America/Guayaquil',
    dateStyle: 'short',
    timeStyle: 'short',
  })
}

function Fila({ etiqueta, valor, fuerte }: { etiqueta: string; valor: string; fuerte?: boolean }) {
  return (
    <div className={`flex justify-between gap-2 ${fuerte ? 'font-bold' : ''}`}>
      <span>{etiqueta}</span>
      <span className="tabular-nums">{valor}</span>
    </div>
  )
}

/**
 * Reporte del cierre de caja, de solo lectura. En pantalla es una tarjeta;
 * al imprimir (`.ticket-80mm`) sale en papel térmico de 80 mm.
 */
export function ReporteCierre({ cuadre, cierre }: { cuadre: Cuadre; cierre: Cierre }) {
  const res = resultado(cierre.diferencia)
  const hayTransferencias =
    cierre.pagos_transferencia !== '0.00' || cierre.devoluciones_transferencia !== '0.00'
  return (
    <section
      aria-label="Reporte de cierre de caja"
      className="ticket-80mm mx-auto w-[80mm] max-w-full rounded border bg-surface p-3 font-mono print:bg-white print:text-black text-xs leading-5"
    >
      <h2 className="text-center text-sm font-bold">Ecoimagen Rocafuerte</h2>
      <p className="text-center font-bold">CIERRE DE CAJA</p>
      <p className="text-center">
        Jornada {cuadre.jornada}
        {cierre.numero > 1 ? ` · cierre n.º ${cierre.numero}` : ''}
      </p>
      <hr className="my-1 border-dashed" />
      <Fila etiqueta="Cajero" valor={cuadre.cajero ?? '—'} />
      <Fila etiqueta="Apertura" valor={fechaHora(cuadre.abierta_at)} />
      <Fila etiqueta="Cierre" valor={fechaHora(cierre.cerrado_at)} />
      <hr className="my-1 border-dashed" />
      <p className="font-bold">Cobros por método</p>
      <Fila etiqueta="Efectivo" valor={formatearUSD(cierre.pagos_efectivo)} />
      <Fila etiqueta="Transferencia" valor={formatearUSD(cierre.pagos_transferencia)} />
      {hayTransferencias && (
        <Fila
          etiqueta="Devuelto por transferencia"
          valor={`-${formatearUSD(cierre.devoluciones_transferencia)}`}
        />
      )}
      <hr className="my-1 border-dashed" />
      <p className="font-bold">Cuadre de efectivo</p>
      <Fila etiqueta="Fondo inicial" valor={formatearUSD(cierre.fondo_inicial)} />
      <Fila etiqueta="+ Cobros en efectivo" valor={formatearUSD(cierre.pagos_efectivo)} />
      <Fila etiqueta="− Devoluciones" valor={formatearUSD(cierre.devoluciones_efectivo)} />
      <Fila etiqueta="− Egresos caja chica" valor={formatearUSD(cierre.egresos_efectivo)} />
      <Fila etiqueta="+ Ingresos extra" valor={formatearUSD(cierre.ingresos_efectivo)} />
      <Fila etiqueta="Efectivo esperado" valor={formatearUSD(cierre.efectivo_esperado)} fuerte />
      <Fila etiqueta="Efectivo contado" valor={formatearUSD(cierre.efectivo_contado)} fuerte />
      <hr className="my-1 border-dashed" />
      <p className="text-center text-sm font-bold" data-resultado={res}>
        {TEXTO_RESULTADO[res]}
        {res !== 'CUADRA' ? ` ${formatearUSD(cierre.diferencia.replace('-', ''))}` : ''}
      </p>
      <hr className="my-1 border-dashed" />
      <p className="font-bold">Arqueo</p>
      {cierre.conteo
        .filter((c) => c.cantidad > 0)
        .map((c) => (
          <Fila
            key={`${c.tipo}-${c.denominacion}`}
            etiqueta={`${c.cantidad} × ${c.tipo === 'BILLETE' ? 'billete' : 'moneda'} ${formatearUSD(c.denominacion)}`}
            valor={formatearUSD(c.subtotal)}
          />
        ))}
      {cierre.conteo.every((c) => c.cantidad === 0) && <p>Sin efectivo contado.</p>}
      {cierre.observacion && (
        <>
          <hr className="my-1 border-dashed" />
          <p>Observación: {cierre.observacion}</p>
        </>
      )}
      <div className="mt-8 border-t border-foreground pt-1 print:border-black text-center">
        Firma del cajero
      </div>
    </section>
  )
}
