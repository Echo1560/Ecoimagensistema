import { esAdminONegocio } from '@/features/auth/permisos'
import { useEffect, useMemo, useState } from 'react'
import { BotonExportarExcel } from '@/components/BotonExportarExcel'
import { mensajeDeError } from '@/lib/errores'
import { useAuth } from '@/features/auth/auth-context'
import { listarAreas, type Area } from '@/features/usuarios/api'
import { listarStock, type StockInsumo } from './api'
import { IngresoForm } from './IngresoForm'
import { hojaInventario } from './exportar'
import { KardexPanel } from './KardexPanel'
import { SalidaForm } from './SalidaForm'
import { Semaforo } from './Semaforo'
import { formatearCantidad, formatearFecha } from './formato'

type Accion = { tipo: 'ingreso' | 'salida' | 'kardex'; insumo: StockInsumo }

export function InventarioPage() {
  const { perfil } = useAuth()
  const esAdmin = esAdminONegocio(perfil?.rol)
  const [stock, setStock] = useState<StockInsumo[]>([])
  const [areas, setAreas] = useState<Area[]>([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')
  const [busqueda, setBusqueda] = useState('')
  const [soloBajoMinimo, setSoloBajoMinimo] = useState(false)
  const [accion, setAccion] = useState<Accion | null>(null)
  const [aviso, setAviso] = useState('')
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let vigente = true
    Promise.all([listarStock(), listarAreas()])
      .then(([s, a]) => {
        if (!vigente) return
        setStock(s.filter((i) => i.activo))
        setAreas(a)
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
  }, [version])

  const visibles = useMemo(() => {
    const t = busqueda.trim().toLowerCase()
    return stock.filter(
      (i) =>
        (!soloBajoMinimo || i.bajo_minimo) &&
        (t === '' || i.nombre.toLowerCase().includes(t) || i.codigo.toLowerCase().includes(t)),
    )
  }, [stock, busqueda, soloBajoMinimo])

  const puedeSalida = (i: StockInsumo) => esAdmin || (i.area !== null && i.area === perfil?.area)

  function terminar(mensaje: string) {
    setAccion(null)
    setAviso(mensaje)
    setVersion((v) => v + 1)
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">Inventario</h1>
        <BotonExportarExcel
          reporte="KARDEX"
          archivo="inventario"
          detalle="Existencias de inventario"
          disabled={cargando}
          obtenerHojas={() =>
            hojaInventario(visibles, [
              'Ecoimagen Rocafuerte — Inventario',
              busqueda.trim() ? `Búsqueda: ${busqueda.trim()}` : 'Todos los insumos activos',
              ...(soloBajoMinimo ? ['Solo insumos bajo el mínimo'] : []),
            ])
          }
        />
      </div>

      {aviso && (
        <p
          role="status"
          className="rounded border border-estado-completado-fg/30 bg-estado-completado p-3 text-sm text-estado-completado-fg"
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

      {accion?.tipo === 'ingreso' && (
        <IngresoForm
          key={accion.insumo.insumo_id}
          insumo={accion.insumo}
          onListo={() => terminar('Ingreso registrado.')}
          onCancelar={() => setAccion(null)}
        />
      )}
      {accion?.tipo === 'salida' && (
        <SalidaForm
          key={accion.insumo.insumo_id}
          insumo={accion.insumo}
          onListo={() => terminar('Salida registrada.')}
          onCancelar={() => setAccion(null)}
        />
      )}
      {accion?.tipo === 'kardex' && (
        <KardexPanel
          key={accion.insumo.insumo_id}
          insumo={accion.insumo}
          onCerrar={() => setAccion(null)}
        />
      )}

      <div className="flex flex-wrap items-end gap-4">
        <label className="space-y-1 text-sm font-medium">
          Buscar insumo
          <input
            type="search"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Nombre o código"
            className="block rounded border px-3 py-2"
          />
        </label>
        <label className="flex items-center gap-2 pb-2 text-sm">
          <input
            type="checkbox"
            checked={soloBajoMinimo}
            onChange={(e) => setSoloBajoMinimo(e.target.checked)}
          />
          Solo bajo el mínimo
        </label>
      </div>

      {cargando ? (
        <p role="status">Cargando…</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-surface">
          <table className="w-full text-left text-sm">
            <thead className="border-b bg-muted">
              <tr>
                <th className="p-2">Código</th>
                <th className="p-2">Insumo</th>
                <th className="p-2">Área</th>
                <th className="p-2 text-right">Stock total</th>
                <th className="p-2 text-right">Mínimo</th>
                <th className="p-2">Próxima caducidad</th>
                <th className="p-2">
                  <span className="sr-only">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {visibles.length === 0 && (
                <tr>
                  <td colSpan={7} className="p-3 text-muted-foreground">
                    No hay insumos que mostrar.
                  </td>
                </tr>
              )}
              {visibles.map((i) => (
                <tr key={i.insumo_id} className="border-b last:border-0">
                  <td className="p-2">{i.codigo}</td>
                  <td className="p-2">{i.nombre}</td>
                  <td className="p-2">
                    {i.area
                      ? (areas.find((a) => a.codigo === i.area)?.nombre ?? i.area)
                      : 'General'}
                  </td>
                  <td className="p-2 text-right">
                    {formatearCantidad(i.stock_total)} {i.unidad}
                    {i.bajo_minimo && (
                      <span className="ml-2 rounded bg-estado-validar px-1.5 py-0.5 text-xs text-estado-validar-fg">
                        Bajo mínimo
                      </span>
                    )}
                  </td>
                  <td className="p-2 text-right">{formatearCantidad(i.stock_minimo)}</td>
                  <td className="space-x-2 p-2">
                    {i.controla_caducidad ? (
                      <>
                        <Semaforo valor={i.semaforo_proximo} icono={i.icono_proximo} />
                        <span>{formatearFecha(i.proxima_caducidad)}</span>
                      </>
                    ) : (
                      <span className="text-muted-foreground">No aplica</span>
                    )}
                  </td>
                  <td className="space-x-2 p-2 text-right whitespace-nowrap">
                    {esAdmin && (
                      <button
                        type="button"
                        onClick={() => setAccion({ tipo: 'ingreso', insumo: i })}
                        aria-label={`Ingresar mercadería de ${i.nombre}`}
                        className="rounded border px-2 py-1"
                      >
                        Ingresar
                      </button>
                    )}
                    {puedeSalida(i) && (
                      <button
                        type="button"
                        onClick={() => setAccion({ tipo: 'salida', insumo: i })}
                        aria-label={`Registrar salida de ${i.nombre}`}
                        className="rounded border px-2 py-1"
                      >
                        Salida
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setAccion({ tipo: 'kardex', insumo: i })}
                      aria-label={`Ver kardex de ${i.nombre}`}
                      className="rounded border px-2 py-1"
                    >
                      Kardex
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
