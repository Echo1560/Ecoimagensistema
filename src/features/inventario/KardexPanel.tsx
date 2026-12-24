import { useEffect, useState, type CSSProperties } from 'react'
import { BotonExportarExcel } from '@/components/BotonExportarExcel'
import { AvisoReintentar } from '@/components/ui/aviso'
import { BarraFiltros } from '@/components/ui/barra-filtros'
import { Button } from '@/components/ui/button'
import { Campo } from '@/components/ui/campo'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { EstadoCarga } from '@/components/ui/estado-carga'
import { SelectNativo } from '@/components/ui/select-nativo'
import { Tabla } from '@/components/ui/tabla'
import { mensajeDeError } from '@/lib/errores'
import { formatearFechaHora } from '@/lib/fechas'
import { contar } from '@/lib/utils'
import {
  ETIQUETA_TIPO_MOVIMIENTO,
  listarKardex,
  listarLotesDeInsumo,
  type Movimiento,
  type StockInsumo,
} from './api'
import { hojaKardex } from './exportar'
import { formatearCantidad } from './formato'

/** La cabecera fija de la tabla se pega al borde del diálogo, no a la barra superior. */
const SIN_BARRA = { '--alto-barra': '0px', '--alto-franja': '0px' } as CSSProperties

interface Props {
  abierto: boolean
  insumo: StockInsumo
  onCerrar: () => void
}

/** Kardex de un insumo, con filtro opcional por lote. */
export function KardexPanel({ abierto, insumo, onCerrar }: Props) {
  const [lotes, setLotes] = useState<{ id: number; numero: string }[]>([])
  const [loteId, setLoteId] = useState('')
  const [movimientos, setMovimientos] = useState<Movimiento[]>([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)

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
  }, [insumo, version])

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
  }, [insumo, loteId, version])

  const numeroDeLote = (id: number) => lotes.find((l) => l.id === id)?.numero ?? String(id)

  return (
    <Dialog open={abierto} onOpenChange={(nuevo) => !nuevo && onCerrar()}>
      <DialogContent className="max-w-5xl" style={SIN_BARRA} aria-describedby={undefined}>
        <DialogHeader className="pr-8">
          <DialogTitle>Kardex: {insumo.nombre}</DialogTitle>
        </DialogHeader>
        <BarraFiltros
          etiqueta="Filtrar movimientos"
          activos={loteId !== ''}
          alLimpiar={() => setLoteId('')}
          resultados={
            cargando ? undefined : contar(movimientos.length, 'movimiento', 'movimientos')
          }
        >
          <Campo etiqueta="Lote" className="w-full sm:w-64">
            {(c) => (
              <SelectNativo {...c} value={loteId} onChange={(e) => setLoteId(e.target.value)}>
                <option value="">Todos los lotes</option>
                {lotes.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.numero}
                  </option>
                ))}
              </SelectNativo>
            )}
          </Campo>
          <BotonExportarExcel
            reporte="KARDEX"
            archivo={`kardex_${insumo.codigo}`}
            detalle={`Kardex: ${insumo.codigo}`}
            disabled={cargando || movimientos.length === 0}
            obtenerHojas={() =>
              hojaKardex(movimientos, numeroDeLote, [
                `Ecoimagen Rocafuerte — Kardex: ${insumo.nombre} (${insumo.codigo})`,
                loteId ? `Lote: ${numeroDeLote(Number(loteId))}` : 'Todos los lotes',
              ])
            }
          />
        </BarraFiltros>
        {error && (
          <AvisoReintentar alReintentar={() => setVersion((v) => v + 1)}>{error}</AvisoReintentar>
        )}
        {cargando ? (
          <EstadoCarga />
        ) : error && movimientos.length === 0 ? null : (
          <Tabla
            titulo={`Kardex de ${insumo.nombre}`}
            tarjetas
            className="min-w-0"
            columnas={[
              {
                clave: 'fecha',
                titulo: 'Fecha',
                className: 'whitespace-nowrap tabular-nums',
                celda: (m) => formatearFechaHora(m.created_at),
              },
              {
                clave: 'tipo',
                titulo: 'Tipo',
                celda: (m) => ETIQUETA_TIPO_MOVIMIENTO[m.tipo] ?? m.tipo,
              },
              { clave: 'lote', titulo: 'Lote', celda: (m) => numeroDeLote(m.lote_id) },
              {
                clave: 'cantidad',
                titulo: 'Cantidad',
                numerica: true,
                celda: (m) => `${m.cantidad > 0 ? '+' : ''}${formatearCantidad(m.cantidad)}`,
              },
              {
                clave: 'saldo',
                titulo: 'Saldo del lote',
                numerica: true,
                celda: (m) => formatearCantidad(m.saldo_lote),
              },
              { clave: 'motivo', titulo: 'Motivo', celda: (m) => m.motivo ?? '—' },
            ]}
            filas={movimientos}
            claveFila={(m) => m.id}
            vacio={<EmptyState titulo="Sin movimientos" />}
          />
        )}
        <DialogFooter>
          <Button variant="contorno" onClick={onCerrar}>
            Cerrar kardex
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
