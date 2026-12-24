import { useEffect, useState } from 'react'
import { Campo } from '@/components/ui/campo'
import { DialogoFormulario } from '@/components/ui/dialogo-formulario'
import { Input } from '@/components/ui/input'
import { SelectNativo } from '@/components/ui/select-nativo'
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

interface OpcionLote {
  id: number
  numero: string
  caducidad: string | null
  disponible: number
  semaforo: string | null
  icono: string | null
}

interface Props {
  abierto: boolean
  insumo: StockInsumo
  onListo: () => void
  onCancelar: () => void
}

/** Salida manual de un lote con motivo (Admin o Técnico del área del insumo). */
export function SalidaForm({ abierto, insumo, onListo, onCancelar }: Props) {
  const [lotes, setLotes] = useState<OpcionLote[]>([])
  const [cargando, setCargando] = useState(true)
  const [loteId, setLoteId] = useState('')
  /** El lote que se elige solo, cuando hay uno: no cuenta como cambio. */
  const [loteUnico, setLoteUnico] = useState('')
  const [cantidad, setCantidad] = useState('')
  const [motivo, setMotivo] = useState('')
  const [tipo, setTipo] = useState<'SALIDA_MANUAL' | 'MERMA'>('SALIDA_MANUAL')
  const [errorCantidad, setErrorCantidad] = useState('')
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
        if (r.length === 1 && r[0]) {
          setLoteId(String(r[0].id))
          setLoteUnico(String(r[0].id))
        }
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

  async function enviar() {
    const valida = esCantidadValida(cantidad)
    setErrorCantidad(valida ? '' : 'La cantidad debe ser mayor que cero, con hasta 3 decimales.')
    setError('')
    if (!valida) return
    setGuardando(true)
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
    <DialogoFormulario
      abierto={abierto}
      alCerrar={onCancelar}
      titulo={`Salida manual: ${insumo.nombre}`}
      conCambios={
        loteId !== loteUnico || cantidad !== '' || motivo !== '' || tipo !== 'SALIDA_MANUAL'
      }
      guardando={guardando}
      error={error}
      guardar="Registrar salida"
      deshabilitado={lotes.length === 0}
      alEnviar={() => void enviar()}
    >
      {cargando ? (
        <p role="status" className="text-sm text-muted-foreground">
          Cargando lotes…
        </p>
      ) : lotes.length === 0 ? (
        <p className="text-sm text-muted-foreground">Este insumo no tiene lotes con stock.</p>
      ) : (
        <div className="space-y-2">
          <Campo etiqueta="Lote">
            {(c) => (
              <SelectNativo
                {...c}
                required
                value={loteId}
                onChange={(e) => setLoteId(e.target.value)}
              >
                <option value="">Seleccione un lote</option>
                {lotes.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.numero}
                    {l.caducidad ? ` · vence ${formatearFecha(l.caducidad)}` : ''} · disponible{' '}
                    {formatearCantidad(l.disponible)}
                  </option>
                ))}
              </SelectNativo>
            )}
          </Campo>
          {elegido?.semaforo && <Semaforo valor={elegido.semaforo} icono={elegido.icono} />}
        </div>
      )}
      <Campo etiqueta="Tipo de salida">
        {(c) => (
          <SelectNativo
            {...c}
            value={tipo}
            onChange={(e) => setTipo(e.target.value as 'SALIDA_MANUAL' | 'MERMA')}
          >
            <option value="SALIDA_MANUAL">Salida manual</option>
            <option value="MERMA">Merma o descarte (p. ej. lote vencido)</option>
          </SelectNativo>
        )}
      </Campo>
      <Campo etiqueta={`Cantidad (${insumo.unidad})`} error={errorCantidad}>
        {(c) => (
          <Input
            {...c}
            required
            inputMode="decimal"
            className="tabular-nums"
            value={cantidad}
            onChange={(e) => setCantidad(e.target.value)}
          />
        )}
      </Campo>
      <Campo etiqueta="Motivo">
        {(c) => (
          <Input
            {...c}
            required
            maxLength={300}
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
          />
        )}
      </Campo>
    </DialogoFormulario>
  )
}
