import { LeyendaConfidencial } from '@/lib/LeyendaConfidencial'
import { CodigoTurno } from '@/features/turnos/AreaChip'
import { comparar, formatearUSD } from '@/lib/dinero'
import type { DatosCentro } from '@/features/centro/api'
import { Membrete } from '@/features/centro/Membrete'
import type { ImpresionOrden } from './api'

const ETIQUETA_METODO: Record<string, string> = {
  EFECTIVO: 'Efectivo',
  TRANSFERENCIA: 'Transferencia',
}

function fechaHora(iso: string): string {
  return new Date(iso).toLocaleString('es-EC', {
    timeZone: 'America/Guayaquil',
    dateStyle: 'short',
    timeStyle: 'short',
  })
}

function Fila({ etiqueta, valor, fuerte }: { etiqueta: string; valor: string; fuerte?: boolean }) {
  return (
    <div className={`flex justify-between gap-2 ${fuerte ? 'text-[15px] font-bold' : ''}`}>
      <span className="min-w-0 break-words">{etiqueta}</span>
      <span className="shrink-0 tabular-nums">{valor}</span>
    </div>
  )
}

/** Recibo interno de una orden pagada. */
export function TicketRecibo({ orden, centro }: { orden: ImpresionOrden; centro?: DatosCentro }) {
  if (!orden.recibo) return null
  return (
    <div className="space-y-2 py-2">
      <LeyendaConfidencial />
      <header className="text-center">
        <Membrete datos={centro} variante="ticket" />
        <p className="font-bold">Recibo {orden.recibo.numero}</p>
        <p>{fechaHora(orden.recibo.emitido_at)}</p>
        <p>Orden {orden.codigo}</p>
      </header>
      <div className="border-t border-dashed border-black pt-1 break-words">
        <p>Paciente: {orden.paciente.nombre}</p>
        <p>Identificación: {orden.paciente.identificacion}</p>
      </div>
      <div className="border-t border-dashed border-black pt-1">
        {orden.servicios.map((s) => (
          <Fila key={s.id} etiqueta={s.nombre} valor={formatearUSD(s.precio)} />
        ))}
      </div>
      <div className="border-t border-dashed border-black pt-1">
        {comparar(orden.descuento, '0') > 0 && (
          <>
            <Fila etiqueta="Subtotal" valor={formatearUSD(orden.subtotal)} />
            <Fila etiqueta="Descuento" valor={`-${formatearUSD(orden.descuento)}`} />
          </>
        )}
        <Fila etiqueta="TOTAL" valor={formatearUSD(orden.total)} fuerte />
      </div>
      {orden.pagos.length > 0 && (
        <div className="border-t border-dashed border-black pt-1">
          <p className="font-bold">Pagos</p>
          {orden.pagos.map((p) => (
            <Fila
              key={p.id}
              etiqueta={`${ETIQUETA_METODO[p.metodo] ?? p.metodo}${p.referencia ? ` (ref. ${p.referencia})` : ''}`}
              valor={formatearUSD(p.monto)}
            />
          ))}
        </div>
      )}
      <p className="border-t border-dashed border-black pt-1 text-center">
        Comprobante interno. No es una factura.
      </p>
    </div>
  )
}

/** Un comprobante de turno por área, cada uno en su propio corte de papel. */
export function TicketsTurno({ orden, centro }: { orden: ImpresionOrden; centro?: DatosCentro }) {
  return orden.turnos.map((t) => (
    <div key={t.codigo} className="space-y-2 py-2 text-center not-last:break-after-page">
      <Membrete datos={centro} variante="ticket" />
      <p className="text-[15px]">Turno de {t.nombreArea}</p>
      <p className="text-[48px] leading-none font-bold">
        <CodigoTurno turno={t.codigo} area={t.area} className="px-3 py-1 text-[48px]" />
      </p>
      <div className="break-words">
        <p>{orden.paciente.nombre}</p>
        <p>
          Orden {orden.codigo} · {fechaHora(orden.creada_at)}
        </p>
      </div>
      <ul className="border-t border-dashed border-black pt-1">
        {orden.servicios
          .filter((s) => s.area === t.area)
          .map((s) => (
            <li key={s.id}>{s.nombre}</li>
          ))}
      </ul>
    </div>
  ))
}
