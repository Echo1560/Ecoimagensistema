import { useEffect, useState, type FormEvent } from 'react'
import { mensajeDeError } from '@/lib/errores'
import {
  esCantidadValida,
  ingresarLote,
  listarProveedores,
  type Proveedor,
  type StockInsumo,
} from './api'

const CLASE_CAMPO = 'w-full rounded border px-3 py-2'

interface Props {
  insumo: StockInsumo
  onListo: () => void
  onCancelar: () => void
}

/** Ingreso de mercadería (solo Admin): proveedor, lote, caducidad y cantidad. */
export function IngresoForm({ insumo, onListo, onCancelar }: Props) {
  const [proveedores, setProveedores] = useState<Proveedor[]>([])
  const [proveedorId, setProveedorId] = useState('')
  const [numeroLote, setNumeroLote] = useState('')
  const [caducidad, setCaducidad] = useState('')
  const [cantidad, setCantidad] = useState('')
  const [motivo, setMotivo] = useState('')
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)

  useEffect(() => {
    let vigente = true
    listarProveedores()
      .then((p) => {
        if (vigente) setProveedores(p.filter((x) => x.activo))
      })
      .catch((e: unknown) => {
        if (vigente) setError(mensajeDeError(e))
      })
    return () => {
      vigente = false
    }
  }, [])

  async function enviar(e: FormEvent) {
    e.preventDefault()
    if (!esCantidadValida(cantidad)) {
      setError('La cantidad debe ser mayor que cero, con hasta 3 decimales.')
      return
    }
    setGuardando(true)
    setError('')
    try {
      await ingresarLote({
        insumoId: insumo.insumo_id,
        proveedorId: Number(proveedorId),
        cantidad: cantidad.trim(),
        numeroLote: insumo.controla_caducidad ? numeroLote.trim() : null,
        fechaCaducidad: insumo.controla_caducidad ? caducidad : null,
        motivo: motivo.trim() || null,
      })
      onListo()
    } catch (err) {
      setError(mensajeDeError(err))
    } finally {
      setGuardando(false)
    }
  }

  return (
    <form
      onSubmit={(e) => void enviar(e)}
      aria-label="Ingreso de mercadería"
      className="grid max-w-xl gap-3 rounded-lg border bg-surface p-4"
    >
      <h2 className="font-semibold">Ingreso de mercadería: {insumo.nombre}</h2>
      {error && (
        <p
          role="alert"
          className="rounded border border-destructive/40 bg-error p-2 text-sm text-error-fg"
        >
          {error}
        </p>
      )}
      <label className="space-y-1 text-sm font-medium">
        Proveedor
        <select
          required
          value={proveedorId}
          onChange={(e) => setProveedorId(e.target.value)}
          className={CLASE_CAMPO}
        >
          <option value="">Seleccione un proveedor</option>
          {proveedores.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nombre}
            </option>
          ))}
        </select>
      </label>
      {insumo.controla_caducidad ? (
        <>
          <label className="space-y-1 text-sm font-medium">
            Número de lote
            <input
              required
              maxLength={40}
              value={numeroLote}
              onChange={(e) => setNumeroLote(e.target.value)}
              className={CLASE_CAMPO}
            />
          </label>
          <label className="space-y-1 text-sm font-medium">
            Fecha de caducidad
            <input
              type="date"
              required
              value={caducidad}
              onChange={(e) => setCaducidad(e.target.value)}
              className={CLASE_CAMPO}
            />
          </label>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          Este insumo no controla caducidad: la mercadería se suma a su lote genérico.
        </p>
      )}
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
        Observación (opcional)
        <input
          maxLength={300}
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          className={CLASE_CAMPO}
        />
      </label>
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={guardando}
          className="rounded bg-primary px-3 py-2 text-sm font-medium text-primary-foreground disabled:opacity-60"
        >
          {guardando ? 'Guardando…' : 'Ingresar'}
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
