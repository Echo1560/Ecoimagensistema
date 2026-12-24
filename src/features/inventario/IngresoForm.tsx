import { useEffect, useState } from 'react'
import { Campo } from '@/components/ui/campo'
import { DialogoFormulario, DosColumnas } from '@/components/ui/dialogo-formulario'
import { Input } from '@/components/ui/input'
import { SelectNativo } from '@/components/ui/select-nativo'
import { mensajeDeError } from '@/lib/errores'
import {
  esCantidadValida,
  ingresarLote,
  listarProveedores,
  type Proveedor,
  type StockInsumo,
} from './api'

interface Props {
  abierto: boolean
  insumo: Pick<StockInsumo, 'insumo_id' | 'nombre' | 'unidad' | 'controla_caducidad'>
  /** Se abre justo después de crear el insumo: se ofrece su primer ingreso. */
  primero?: boolean
  onListo: () => void
  onCancelar: () => void
}

/** Ingreso de mercadería (solo Admin): proveedor, lote, caducidad y cantidad. */
export function IngresoForm({ abierto, insumo, primero, onListo, onCancelar }: Props) {
  const [proveedores, setProveedores] = useState<Proveedor[]>([])
  const [proveedorId, setProveedorId] = useState('')
  const [numeroLote, setNumeroLote] = useState('')
  const [caducidad, setCaducidad] = useState('')
  const [cantidad, setCantidad] = useState('')
  const [motivo, setMotivo] = useState('')
  const [errorCantidad, setErrorCantidad] = useState('')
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

  async function enviar() {
    const valida = esCantidadValida(cantidad)
    setErrorCantidad(valida ? '' : 'La cantidad debe ser mayor que cero, con hasta 3 decimales.')
    setError('')
    if (!valida) return
    setGuardando(true)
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
    <DialogoFormulario
      abierto={abierto}
      alCerrar={onCancelar}
      titulo={`Ingreso de mercadería: ${insumo.nombre}`}
      descripcion={
        primero
          ? 'El insumo ya quedó guardado. Registre su primer ingreso, o pulse Cancelar para hacerlo más tarde.'
          : insumo.controla_caducidad
            ? undefined
            : 'Este insumo no controla caducidad: la mercadería se suma a su lote genérico.'
      }
      conCambios={[proveedorId, numeroLote, caducidad, cantidad, motivo].some((v) => v !== '')}
      guardando={guardando}
      error={error}
      guardar="Ingresar"
      alEnviar={() => void enviar()}
    >
      <Campo etiqueta="Proveedor">
        {(c) => (
          <SelectNativo
            {...c}
            required
            value={proveedorId}
            onChange={(e) => setProveedorId(e.target.value)}
          >
            <option value="">Seleccione un proveedor</option>
            {proveedores.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre}
              </option>
            ))}
          </SelectNativo>
        )}
      </Campo>
      {insumo.controla_caducidad && (
        <DosColumnas>
          <Campo etiqueta="Número de lote">
            {(c) => (
              <Input
                {...c}
                required
                maxLength={40}
                value={numeroLote}
                onChange={(e) => setNumeroLote(e.target.value)}
              />
            )}
          </Campo>
          <Campo etiqueta="Fecha de caducidad">
            {(c) => (
              <Input
                {...c}
                type="date"
                required
                value={caducidad}
                onChange={(e) => setCaducidad(e.target.value)}
              />
            )}
          </Campo>
        </DosColumnas>
      )}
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
      <Campo etiqueta="Observación" opcional>
        {(c) => (
          <Input
            {...c}
            maxLength={300}
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
          />
        )}
      </Campo>
    </DialogoFormulario>
  )
}
