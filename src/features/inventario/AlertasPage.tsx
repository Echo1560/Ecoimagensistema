import { useCallback, useEffect, useState } from 'react'
import { mensajeDeError } from '@/lib/errores'
import { cargarAlertas, type Alertas } from './alertas'
import { marcarReposicionPedida } from './api'
import { Semaforo } from './Semaforo'
import { formatearCantidad, formatearFecha } from './formato'

const ICONO: Record<string, string> = { AMARILLO: '🟡', ROJO: '🔴', VENCIDO: '⚫' }

/** Panel de alertas de inventario (Admin): lotes, insumos bajo mínimo y faltantes de consumo. */
export function AlertasPage() {
  const [alertas, setAlertas] = useState<Alertas | null>(null)
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const [ocupado, setOcupado] = useState<number | null>(null)

  const cargar = useCallback(async () => {
    try {
      setAlertas(await cargarAlertas(true))
      setError('')
    } catch (e) {
      setAviso('')
      setError(mensajeDeError(e))
    }
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial de datos remotos
    void cargar()
  }, [cargar])

  async function pedir(id: number, nombre: string) {
    setOcupado(id)
    try {
      await marcarReposicionPedida(id)
      setAviso(`${nombre} marcado como pedido.`)
      await cargar()
    } catch (e) {
      setAviso('')
      setError(mensajeDeError(e))
    } finally {
      setOcupado(null)
    }
  }

  const fecha = new Date().toLocaleDateString('es-EC', { timeZone: 'America/Guayaquil' })

  return (
    <section className="space-y-6">
      <h1 className="text-2xl font-semibold">Alertas de inventario</h1>
      {aviso && (
        <p
          role="status"
          className="rounded border border-estado-completado-fg/30 bg-estado-completado text-estado-completado-fg p-3 text-sm"
        >
          {aviso}
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="rounded border border-destructive/40 bg-error p-3 text-sm text-error-fg"
        >
          {error}
        </p>
      )}
      {!alertas ? (
        !error && <p role="status">Cargando…</p>
      ) : (
        <>
          <section aria-labelledby="alerta-lotes" className="space-y-2">
            <h2 id="alerta-lotes" className="text-lg font-semibold">
              Lotes por vencer y vencidos
            </h2>
            {alertas.lotes.length === 0 ? (
              <p className="text-sm text-muted-foreground">Sin lotes en alerta.</p>
            ) : (
              <div className="overflow-x-auto rounded-lg border bg-surface">
                <table className="w-full text-left text-sm">
                  <thead className="border-b bg-muted">
                    <tr>
                      <th className="p-2">Insumo</th>
                      <th className="p-2">Lote</th>
                      <th className="p-2">Caducidad</th>
                      <th className="p-2">Estado</th>
                      <th className="p-2 text-right">Disponible</th>
                    </tr>
                  </thead>
                  <tbody>
                    {alertas.lotes.map((l) => (
                      <tr key={l.lote_id} className="border-b last:border-0">
                        <td className="p-2">{l.insumo_nombre}</td>
                        <td className="p-2">{l.numero_lote}</td>
                        <td className="p-2">{formatearFecha(l.fecha_caducidad)}</td>
                        <td className="p-2">
                          <Semaforo
                            valor={l.semaforo}
                            icono={l.icono ?? ICONO[l.semaforo ?? ''] ?? null}
                          />
                        </td>
                        <td className="p-2 text-right">
                          {formatearCantidad(l.cantidad_disponible)} {l.unidad}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section aria-labelledby="alerta-faltantes" className="space-y-2">
            <h2 id="alerta-faltantes" className="text-lg font-semibold">
              Faltantes de consumo
            </h2>
            {alertas.faltantes.length === 0 ? (
              <p className="text-sm text-muted-foreground">Sin faltantes pendientes.</p>
            ) : (
              <div className="overflow-x-auto rounded-lg border bg-surface">
                <table className="w-full text-left text-sm">
                  <thead className="border-b bg-muted">
                    <tr>
                      <th className="p-2">Insumo</th>
                      <th className="p-2">Orden</th>
                      <th className="p-2">Servicio</th>
                      <th className="p-2 text-right">Faltó</th>
                    </tr>
                  </thead>
                  <tbody>
                    {alertas.faltantes.map((f) => (
                      <tr key={f.faltante_id} className="border-b last:border-0">
                        <td className="p-2">{f.insumo_nombre}</td>
                        <td className="p-2">{f.orden_codigo}</td>
                        <td className="p-2">{f.servicio_nombre}</td>
                        <td className="p-2 text-right">
                          {formatearCantidad(f.cantidad)} {f.unidad}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section aria-labelledby="alerta-reposicion" className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h2 id="alerta-reposicion" className="text-lg font-semibold print:hidden">
                Lista de reposición
              </h2>
              <button
                type="button"
                onClick={() => window.print()}
                disabled={alertas.reposicion.length === 0}
                className="rounded border px-3 py-1.5 text-sm disabled:opacity-50"
              >
                Imprimir lista
              </button>
            </div>
            {alertas.reposicion.length === 0 ? (
              <p className="text-sm text-muted-foreground">No hay insumos por reponer.</p>
            ) : (
              <div
                aria-label="Lista de reposición imprimible"
                role="region"
                className="informe-a4 a-imprimir overflow-x-auto rounded-lg border bg-surface print:overflow-visible"
              >
                <p className="hidden p-2 text-lg font-semibold print:block">
                  Ecoimagen Rocafuerte — Lista de reposición ({fecha})
                </p>
                <table className="w-full text-left text-sm">
                  <thead className="border-b bg-muted">
                    <tr>
                      <th className="p-2">Insumo</th>
                      <th className="p-2 text-right">Stock</th>
                      <th className="p-2 text-right">Mínimo</th>
                      <th className="p-2 text-right">A reponer</th>
                      <th className="p-2">Estado</th>
                      <th className="p-2 print:hidden">
                        <span className="sr-only">Acciones</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {alertas.reposicion.map((r) => (
                      <tr key={r.id} className="border-b last:border-0">
                        <td className="p-2">
                          {r.nombre} <span className="text-muted-foreground">({r.codigo})</span>
                        </td>
                        <td className="p-2 text-right">
                          {formatearCantidad(r.stock_actual)} {r.unidad}
                        </td>
                        <td className="p-2 text-right">
                          {formatearCantidad(r.stock_minimo_actual)}
                        </td>
                        <td className="p-2 text-right">{formatearCantidad(r.faltante)}</td>
                        <td className="p-2">{r.estado === 'PEDIDO' ? 'Pedido' : 'Por pedir'}</td>
                        <td className="p-2 text-right print:hidden">
                          {r.estado === 'PENDIENTE' && (
                            <button
                              type="button"
                              disabled={ocupado === r.id}
                              onClick={() => void pedir(r.id, r.nombre)}
                              aria-label={`Marcar ${r.nombre} como pedido`}
                              className="rounded border px-2 py-1 disabled:opacity-50"
                            >
                              Marcar pedido
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </section>
  )
}
