import { useEffect, useState } from 'react'
import { BotonExportarExcel } from '@/components/BotonExportarExcel'
import { mensajeDeError } from '@/lib/errores'
import {
  ETIQUETA_TIPO_MOVIMIENTO,
  listarKardex,
  listarLotesDeInsumo,
  type Movimiento,
  type StockInsumo,
} from './api'
import { hojaKardex } from './exportar'
import { formatearCantidad } from './formato'

interface Props {
  insumo: StockInsumo
  onCerrar: () => void
}

/** Kardex de un insumo, con filtro opcional por lote. */
export function KardexPanel({ insumo, onCerrar }: Props) {
  const [lotes, setLotes] = useState<{ id: number; numero: string }[]>([])
  const [loteId, setLoteId] = useState('')
  const [movimientos, setMovimientos] = useState<Movimiento[]>([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let vigente = true
    listarLotesDeInsumo(insumo.insumo_id)
      .then((ls) => {
        if (vigente) setLotes(ls.map((l) => ({ id: l.id, numero: l.numero_lote })))
      })
      .catch((e: unknown) => {
        if (vigente) setError(mensajeDeError(e))
      })
    return () => {
      vigente = false
    }
  }, [insumo])

  useEffect(() => {
    let vigente = true
    listarKardex({ insumoId: insumo.insumo_id, loteId: loteId ? Number(loteId) : undefined })
      .then((m) => {
        if (!vigente) return
        setMovimientos(m)
        setError('')
      })
      .catch((e: unknown) => {
        if (vigente) setError(mensajeDeError(e))
      })
      .finally(() => {
        if (vigente) setCargando(false)
      })
    return () => {
      vigente = false
    }
  }, [insumo, loteId])

  const numeroDeLote = (id: number) => lotes.find((l) => l.id === id)?.numero ?? String(id)

  return (
    <section aria-label="Kardex" className="space-y-3 rounded-lg border bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Kardex: {insumo.nombre}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <BotonExportarExcel
            reporte="KARDEX"
            archivo={`kardex_${insumo.codigo}`}
            detalle={`Kardex: ${insumo.codigo}`}
            disabled={cargando || movimientos.length === 0}
            className="inline-flex items-center gap-2 rounded border px-3 py-1.5 text-sm disabled:opacity-50"
            obtenerHojas={() =>
              hojaKardex(movimientos, numeroDeLote, [
                `Ecoimagen Rocafuerte — Kardex: ${insumo.nombre} (${insumo.codigo})`,
                loteId ? `Lote: ${numeroDeLote(Number(loteId))}` : 'Todos los lotes',
              ])
            }
          />
          <button type="button" onClick={onCerrar} className="rounded border px-3 py-1.5 text-sm">
            Cerrar kardex
          </button>
        </div>
      </div>
      <label className="block max-w-xs space-y-1 text-sm font-medium">
        Lote
        <select
          value={loteId}
          onChange={(e) => {
            setCargando(true)
            setLoteId(e.target.value)
          }}
          className="w-full rounded border px-3 py-2"
        >
          <option value="">Todos los lotes</option>
          {lotes.map((l) => (
            <option key={l.id} value={l.id}>
              {l.numero}
            </option>
          ))}
        </select>
      </label>
      {error && (
        <p
          role="alert"
          className="rounded border border-red-200 bg-red-50 p-2 text-sm text-red-800"
        >
          {error}
        </p>
      )}
      {cargando ? (
        <p role="status">Cargando…</p>
      ) : movimientos.length === 0 ? (
        <p className="text-sm text-slate-600">Sin movimientos.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b bg-slate-100">
              <tr>
                <th className="p-2">Fecha</th>
                <th className="p-2">Tipo</th>
                <th className="p-2">Lote</th>
                <th className="p-2 text-right">Cantidad</th>
                <th className="p-2 text-right">Saldo del lote</th>
                <th className="p-2">Motivo</th>
              </tr>
            </thead>
            <tbody>
              {movimientos.map((m) => (
                <tr key={m.id} className="border-b last:border-0">
                  <td className="p-2">
                    {new Date(m.created_at).toLocaleString('es-EC', {
                      dateStyle: 'short',
                      timeStyle: 'short',
                    })}
                  </td>
                  <td className="p-2">{ETIQUETA_TIPO_MOVIMIENTO[m.tipo] ?? m.tipo}</td>
                  <td className="p-2">{numeroDeLote(m.lote_id)}</td>
                  <td className="p-2 text-right">
                    {m.cantidad > 0 ? '+' : ''}
                    {formatearCantidad(m.cantidad)}
                  </td>
                  <td className="p-2 text-right">{formatearCantidad(m.saldo_lote)}</td>
                  <td className="p-2">{m.motivo ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
