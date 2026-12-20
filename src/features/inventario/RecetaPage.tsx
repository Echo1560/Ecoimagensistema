import { esAdminONegocio } from '@/features/auth/permisos'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { mensajeDeError } from '@/lib/errores'
import { useAuth } from '@/features/auth/auth-context'
import { listarServicios, type Servicio } from '@/features/catalogo/api'
import { esCantidadValida } from './api'
import {
  actualizarLinea,
  agregarLinea,
  listarInsumos,
  listarRecetaDeInsumo,
  listarRecetaDeServicio,
  type Insumo,
  type LineaReceta,
} from './recetaApi'

const CLASE_CAMPO = 'rounded border px-3 py-2'

export function RecetaPage() {
  const { perfil } = useAuth()
  const esAdmin = esAdminONegocio(perfil?.rol)
  const [servicios, setServicios] = useState<Servicio[]>([])
  const [insumos, setInsumos] = useState<Insumo[]>([])
  const [error, setError] = useState('')
  const [cargando, setCargando] = useState(true)
  const [recarga, setRecarga] = useState(0)

  useEffect(() => {
    let vigente = true
    Promise.all([listarServicios(), listarInsumos()])
      .then(([s, i]) => {
        if (!vigente) return
        setServicios(s)
        setInsumos(i)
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
  }, [])

  const insumoPorId = useMemo(() => new Map(insumos.map((i) => [i.id, i])), [insumos])
  const servicioPorId = useMemo(() => new Map(servicios.map((s) => [s.id, s])), [servicios])

  return (
    <section className="space-y-6">
      <h1 className="text-2xl font-semibold">Receta de insumos por servicio</h1>
      <p className="text-sm text-muted-foreground">
        Cada línea indica cuánto de un insumo se descuenta del inventario al iniciar un estudio de
        ese servicio.
      </p>
      {error && (
        <p
          role="alert"
          className="rounded border border-destructive/40 bg-error p-3 text-sm text-error-fg"
        >
          {error}
        </p>
      )}
      {cargando ? (
        <p role="status">Cargando…</p>
      ) : (
        <>
          <RecetaDeServicio
            esAdmin={esAdmin}
            servicios={servicios}
            insumos={insumos}
            insumoPorId={insumoPorId}
            onError={setError}
            onCambio={() => setRecarga((r) => r + 1)}
          />
          <UsoDeInsumo
            insumos={insumos}
            servicioPorId={servicioPorId}
            onError={setError}
            recarga={recarga}
          />
        </>
      )}
    </section>
  )
}

function RecetaDeServicio(props: {
  esAdmin: boolean
  servicios: Servicio[]
  insumos: Insumo[]
  insumoPorId: Map<number, Insumo>
  onError: (m: string) => void
  onCambio: () => void
}) {
  const { esAdmin, servicios, insumos, insumoPorId, onError, onCambio } = props
  const [servicioId, setServicioId] = useState('')
  const [lineas, setLineas] = useState<LineaReceta[]>([])
  const [cargadoClave, setCargadoClave] = useState('')
  const [version, setVersion] = useState(0)
  const [insumoNuevo, setInsumoNuevo] = useState('')
  const [cantidadNueva, setCantidadNueva] = useState('')
  const [ediciones, setEdiciones] = useState<Record<number, string>>({})
  const [ocupado, setOcupado] = useState(false)

  useEffect(() => {
    if (!servicioId) return
    let vigente = true
    const clave = `${servicioId}:${version}`
    listarRecetaDeServicio(Number(servicioId))
      .then((l) => {
        if (!vigente) return
        setLineas(l)
        setCargadoClave(clave)
      })
      .catch((e: unknown) => {
        if (!vigente) return
        onError(mensajeDeError(e))
        setCargadoClave(clave)
      })
    return () => {
      vigente = false
    }
  }, [servicioId, version, onError])

  const cargando = cargadoClave !== `${servicioId}:${version}`
  const usados = new Set(lineas.map((l) => l.insumo_id))
  const disponibles = insumos.filter((i) => i.activo && !usados.has(i.id))
  const unidad = (id: number) => insumoPorId.get(id)?.unidad ?? ''

  async function ejecutar(accion: () => Promise<void>) {
    setOcupado(true)
    onError('')
    try {
      await accion()
      setVersion((v) => v + 1)
      onCambio()
    } catch (err) {
      onError(mensajeDeError(err))
    } finally {
      setOcupado(false)
    }
  }

  function agregar(e: FormEvent) {
    e.preventDefault()
    if (!esCantidadValida(cantidadNueva)) {
      onError('La cantidad debe ser mayor que cero, con hasta 3 decimales.')
      return
    }
    void ejecutar(async () => {
      await agregarLinea({
        servicioId: Number(servicioId),
        insumoId: Number(insumoNuevo),
        cantidad: cantidadNueva.trim(),
      })
      setInsumoNuevo('')
      setCantidadNueva('')
    })
  }

  function guardarLinea(l: LineaReceta, cambios: { cantidad?: string; activo?: boolean }) {
    const cantidad = cambios.cantidad ?? String(l.cantidad)
    if (!esCantidadValida(cantidad)) {
      onError('La cantidad debe ser mayor que cero, con hasta 3 decimales.')
      return
    }
    void ejecutar(() =>
      actualizarLinea(l.id, { cantidad: cantidad.trim(), activo: cambios.activo ?? l.activo }).then(
        () =>
          setEdiciones((p) =>
            Object.fromEntries(Object.entries(p).filter(([k]) => k !== String(l.id))),
          ),
      ),
    )
  }

  return (
    <div className="space-y-3 rounded-lg border bg-surface p-4">
      <h2 className="font-semibold">Receta de un servicio</h2>
      <label className="block space-y-1 text-sm font-medium">
        Servicio
        <select
          value={servicioId}
          onChange={(e) => setServicioId(e.target.value)}
          className={`${CLASE_CAMPO} block w-full max-w-md`}
        >
          <option value="">Seleccione un servicio</option>
          {servicios.map((s) => (
            <option key={s.id} value={s.id}>
              {s.codigo} · {s.nombre}
            </option>
          ))}
        </select>
      </label>

      {servicioId && (
        <>
          {cargando ? (
            <p role="status">Cargando…</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b bg-muted">
                  <tr>
                    <th className="p-2">Insumo</th>
                    <th className="p-2">Cantidad por estudio</th>
                    <th className="p-2">Estado</th>
                    {esAdmin && (
                      <th className="p-2">
                        <span className="sr-only">Acciones</span>
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {lineas.length === 0 && (
                    <tr>
                      <td colSpan={esAdmin ? 4 : 3} className="p-3 text-muted-foreground">
                        Este servicio no tiene insumos configurados.
                      </td>
                    </tr>
                  )}
                  {lineas.map((l) => {
                    const nombre = insumoPorId.get(l.insumo_id)?.nombre ?? `Insumo ${l.insumo_id}`
                    const valor = ediciones[l.id] ?? String(l.cantidad)
                    return (
                      <tr key={l.id} className="border-b last:border-0">
                        <td className="p-2">{nombre}</td>
                        <td className="p-2">
                          {esAdmin ? (
                            <span className="inline-flex items-center gap-2">
                              <input
                                aria-label={`Cantidad de ${nombre}`}
                                inputMode="decimal"
                                value={valor}
                                onChange={(e) =>
                                  setEdiciones((p) => ({ ...p, [l.id]: e.target.value }))
                                }
                                className={`${CLASE_CAMPO} w-28`}
                              />
                              <span className="text-muted-foreground">{unidad(l.insumo_id)}</span>
                            </span>
                          ) : (
                            `${l.cantidad} ${unidad(l.insumo_id)}`
                          )}
                        </td>
                        <td className="p-2">{l.activo ? 'Activo' : 'Inactivo'}</td>
                        {esAdmin && (
                          <td className="space-x-2 p-2 text-right">
                            <button
                              type="button"
                              disabled={ocupado || valor === String(l.cantidad)}
                              onClick={() => guardarLinea(l, { cantidad: valor })}
                              aria-label={`Guardar cantidad de ${nombre}`}
                              className="rounded border px-2 py-1 disabled:opacity-60"
                            >
                              Guardar
                            </button>
                            <button
                              type="button"
                              disabled={ocupado}
                              onClick={() => guardarLinea(l, { activo: !l.activo })}
                              aria-label={`${l.activo ? 'Desactivar' : 'Activar'} ${nombre}`}
                              className="rounded border px-2 py-1 disabled:opacity-60"
                            >
                              {l.activo ? 'Desactivar' : 'Activar'}
                            </button>
                          </td>
                        )}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}

          {esAdmin && !cargando && (
            <form
              onSubmit={agregar}
              aria-label="Agregar insumo a la receta"
              className="flex flex-wrap items-end gap-3"
            >
              <label className="space-y-1 text-sm font-medium">
                Insumo
                <select
                  required
                  value={insumoNuevo}
                  onChange={(e) => setInsumoNuevo(e.target.value)}
                  className={`${CLASE_CAMPO} block`}
                >
                  <option value="">Seleccione un insumo</option>
                  {disponibles.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.nombre} ({i.unidad})
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-sm font-medium">
                Cantidad
                <input
                  required
                  inputMode="decimal"
                  value={cantidadNueva}
                  onChange={(e) => setCantidadNueva(e.target.value)}
                  className={`${CLASE_CAMPO} block w-28`}
                />
              </label>
              <button
                type="submit"
                disabled={ocupado}
                className="rounded bg-primary px-3 py-2 text-sm font-medium text-primary-foreground disabled:opacity-60"
              >
                Agregar a la receta
              </button>
            </form>
          )}
        </>
      )}
    </div>
  )
}

function UsoDeInsumo(props: {
  insumos: Insumo[]
  servicioPorId: Map<number, Servicio>
  onError: (m: string) => void
  recarga: number
}) {
  const { insumos, servicioPorId, onError, recarga } = props
  const [insumoId, setInsumoId] = useState('')
  const [lineas, setLineas] = useState<LineaReceta[]>([])
  const [cargadoId, setCargadoId] = useState('')

  useEffect(() => {
    if (!insumoId) return
    let vigente = true
    listarRecetaDeInsumo(Number(insumoId))
      .then((l) => {
        if (!vigente) return
        setLineas(l)
        setCargadoId(insumoId)
      })
      .catch((e: unknown) => {
        if (!vigente) return
        onError(mensajeDeError(e))
        setLineas([])
        setCargadoId(insumoId)
      })
    return () => {
      vigente = false
    }
  }, [insumoId, onError, recarga])

  const cargando = cargadoId !== insumoId
  const unidad = insumos.find((i) => String(i.id) === insumoId)?.unidad ?? ''

  return (
    <div className="space-y-3 rounded-lg border bg-surface p-4">
      <h2 className="font-semibold">Servicios que usan un insumo</h2>
      <label className="block space-y-1 text-sm font-medium">
        Insumo
        <select
          value={insumoId}
          onChange={(e) => setInsumoId(e.target.value)}
          className={`${CLASE_CAMPO} block w-full max-w-md`}
        >
          <option value="">Seleccione un insumo</option>
          {insumos.map((i) => (
            <option key={i.id} value={i.id}>
              {i.nombre}
            </option>
          ))}
        </select>
      </label>
      {insumoId &&
        (cargando ? (
          <p role="status">Cargando…</p>
        ) : lineas.length === 0 ? (
          <p className="text-sm text-muted-foreground">Ningún servicio usa este insumo.</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {lineas.map((l) => {
              const s = servicioPorId.get(l.servicio_id)
              return (
                <li key={l.id}>
                  {s ? `${s.codigo} · ${s.nombre}` : `Servicio ${l.servicio_id}`} — {l.cantidad}{' '}
                  {unidad}
                  {!l.activo && ' (inactivo)'}
                </li>
              )
            })}
          </ul>
        ))}
    </div>
  )
}
