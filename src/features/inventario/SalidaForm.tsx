import { useEffect, useState, type FormEvent } from 'react'
import { mensajeDeError } from '@/lib/errores'
import {
  esCantidadValida,
  listarLotesConStock,
  listarLotesGenericos,
  registrarSalida,
  type StockInsumo,
} from './api'
import { Semaforo } from './Semaforo'
import { formatearCantidad, formatearFecha } from './formato'

const CLASE_CAMPO = 'w-full rounded border px-3 py-2'

interface OpcionLote {
  id: number
  numero: string
  caducidad: string | null
  disponible: number
  semaforo: string | null
  icono: string | null
}

interface Props {
  insumo: StockInsumo
  onListo: () => void
  onCancelar: () => void
}

/** Salida manual de un lote con motivo (Admin o Técnico del área del insumo). */
export function SalidaForm({ insumo, onListo, onCancelar }: Props) {
  const [lotes, setLotes] = useState<OpcionLote[]>([])
  const [cargando, setCargando] = useState(true)
  const [loteId, setLoteId] = useState('')
  const [cantidad, setCantidad] = useState('')
  const [motivo, setMotivo] = useState('')
  const [tipo, setTipo] = useState<'SALIDA_MANUAL' | 'MERMA'>('SALIDA_MANUAL')
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)

  useEffect(() => {
    let vigente = true
    const cargar = insumo.controla_caducidad
      ? listarLotesConStock(insumo.insumo_id).then((ls) =>
          ls.map<OpcionLote>((l) => ({
            id: l.lote_id,
            numero: l.numero_lote,
            caducidad: l.fecha_caducidad,
            disponible: l.cantidad_disponible,
            semaforo: l.semaforo,
            icono: l.icono,
          })),
        )
      : listarLotesGenericos(insumo.insumo_id).then((ls) =>
          ls.map<OpcionLote>((l) => ({
            id: l.id,
            numero: 'Lote genérico',
            caducidad: null,
            disponible: l.cantidad_disponible,
            semaforo: null,
            icono: null,
          })),
        )
    cargar
      .then((r) => {
        if (!vigente) return
        setLotes(r)
        if (r.length === 1 && r[0]) setLoteId(String(r[0].id))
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
  }, [insumo])

  async function enviar(e: FormEvent) {
    e.preventDefault()
    if (!esCantidadValida(cantidad)) {
      setError('La cantidad debe ser mayor que cero, con hasta 3 decimales.')
      return
    }
    setGuardando(true)
    setError('')
    try {
      await registrarSalida({
        loteId: Number(loteId),
        cantidad: cantidad.trim(),
        motivo: motivo.trim(),
        tipo,
      })
      onListo()
    } catch (err) {
      setError(mensajeDeError(err))
    } finally {
      setGuardando(false)
    }
  }

  const elegido = lotes.find((l) => String(l.id) === loteId)

  return (
    <form
      onSubmit={(e) => void enviar(e)}
      aria-label="Salida manual"
      className="grid max-w-xl gap-3 rounded-lg border bg-surface p-4"
    >
      <h2 className="font-semibold">Salida manual: {insumo.nombre}</h2>
      {error && (
        <p
          role="alert"
          className="rounded border border-destructive/40 bg-error p-2 text-sm text-error-fg"
        >
          {error}
        </p>
      )}
      {cargando ? (
        <p role="status">Cargando lotes…</p>
      ) : lotes.length === 0 ? (
        <p className="text-sm text-muted-foreground">Este insumo no tiene lotes con stock.</p>
      ) : (
        <label className="space-y-1 text-sm font-medium">
          Lote
          <select
            required
            value={loteId}
            onChange={(e) => setLoteId(e.target.value)}
            className={CLASE_CAMPO}
          >
            <option value="">Seleccione un lote</option>
            {lotes.map((l) => (
              <option key={l.id} value={l.id}>
                {l.numero}
                {l.caducidad ? ` · vence ${formatearFecha(l.caducidad)}` : ''} · disponible{' '}
                {formatearCantidad(l.disponible)}
              </option>
            ))}
          </select>
        </label>
      )}
      {elegido && elegido.semaforo && (
        <p className="text-sm">
          <Semaforo valor={elegido.semaforo} icono={elegido.icono} />
        </p>
      )}
      <label className="space-y-1 text-sm font-medium">
        Tipo de salida
        <select
          value={tipo}
          onChange={(e) => setTipo(e.target.value as 'SALIDA_MANUAL' | 'MERMA')}
          className={CLASE_CAMPO}
        >
          <option value="SALIDA_MANUAL">Salida manual</option>
          <option value="MERMA">Merma o descarte (p. ej. lote vencido)</option>
        </select>
      </label>
      <label className="space-y-1 text-sm font-medium">
        Cantidad ({insumo.unidad})
        <input
          required
          inputMode="decimal"
          value={cantidad}
          onChange={(e) => setCantidad(e.target.value)}
          className={CLASE_CAMPO}
        />
      </label>
      <label className="space-y-1 text-sm font-medium">
        Motivo
        <input
          required
          maxLength={300}
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          className={CLASE_CAMPO}
        />
      </label>
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={guardando || lotes.length === 0}
          className="rounded bg-primary px-3 py-2 text-sm font-medium text-primary-foreground disabled:opacity-60"
        >
          {guardando ? 'Guardando…' : 'Registrar salida'}
        </button>
        <button
          type="button"
          onClick={onCancelar}
          className="rounded border px-3 py-2 text-sm font-medium"
        >
          Cancelar
        </button>
      </div>
    </form>
  )
}
