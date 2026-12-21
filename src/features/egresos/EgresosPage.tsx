import { esAdminONegocio } from '@/features/auth/permisos'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { BotonExportarExcel } from '@/components/BotonExportarExcel'
import { useAuth } from '@/features/auth/auth-context'
import { esMontoValido, formatearUSD } from '@/lib/dinero'
import { mensajeDeError } from '@/lib/errores'
import {
  CATEGORIAS,
  ETIQUETA_CATEGORIA,
  ETIQUETA_FORMA_PAGO,
  anularEgreso,
  anularIngreso,
  hoyEcuador,
  listarEgresos,
  listarIngresos,
  listarProveedoresActivos,
  registrarEgreso,
  registrarIngreso,
  type CategoriaEgreso,
  type DatosEgreso,
  type DatosIngreso,
  type Egreso,
  type FiltroMovimientos,
  type FormaPago,
  type IngresoExtraordinario,
} from './api'
import { hojasEgresos } from './exportar'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Skeleton } from '@/components/ui/skeleton'

const CLASE_CAMPO = 'w-full rounded border px-3 py-2'
const CLASE_FORM = 'grid max-w-xl gap-3 rounded-lg border bg-surface p-4'
const CLASE_TABLA = 'overflow-x-auto rounded-lg border bg-surface'

type Anulando = { tipo: 'egreso' | 'ingreso'; id: number; resumen: string } | null

function nuevoEgreso(categoria: CategoriaEgreso): DatosEgreso {
  return {
    categoria,
    concepto: '',
    monto: '',
    formaPago: categoria === 'CAJA_CHICA' ? 'EFECTIVO' : 'TRANSFERENCIA',
    fechaPago: hoyEcuador(),
    proveedorId: null,
    comprobante: '',
    ruc: '',
  }
}

function nuevoIngreso(): DatosIngreso {
  return { concepto: '', monto: '', formaPago: 'EFECTIVO', fecha: hoyEcuador(), referencia: '' }
}

function montoValido(texto: string): boolean {
  return esMontoValido(texto) && Number(texto) > 0
}

function Campo({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  return (
    <label className="space-y-1 text-sm font-medium">
      {etiqueta}
      {children}
    </label>
  )
}

function Botones({ guardando, alCancelar }: { guardando: boolean; alCancelar: () => void }) {
  return (
    <div className="flex gap-2">
      <Button type="submit" disabled={guardando}>
        {guardando ? 'Guardando…' : 'Guardar'}
      </Button>
      <Button variant="contorno" type="button" onClick={alCancelar}>
        Cancelar
      </Button>
    </div>
  )
}

function EstadoFila({ anuladoAt, motivo }: { anuladoAt: string | null; motivo: string | null }) {
  return <td className="p-2">{anuladoAt ? `Anulado: ${motivo ?? ''}` : 'Vigente'}</td>
}

export function EgresosPage() {
  const { perfil } = useAuth()
  const esAdmin = esAdminONegocio(perfil?.rol)
  const [filtro, setFiltro] = useState<FiltroMovimientos>({
    desde: '',
    hasta: '',
    estado: 'VIGENTES',
  })
  const [categoriaFiltro, setCategoriaFiltro] = useState('')
  const [egresos, setEgresos] = useState<Egreso[]>([])
  const [ingresos, setIngresos] = useState<IngresoExtraordinario[]>([])
  const [proveedores, setProveedores] = useState<{ id: number; nombre: string }[]>([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const [version, setVersion] = useState(0)
  const [formEgreso, setFormEgreso] = useState<DatosEgreso | null>(null)
  const [formIngreso, setFormIngreso] = useState<DatosIngreso | null>(null)
  const [anulando, setAnulando] = useState<Anulando>(null)
  const [motivo, setMotivo] = useState('')
  const [guardando, setGuardando] = useState(false)

  useEffect(() => {
    if (!esAdmin) return
    let vigente = true
    listarProveedoresActivos()
      .then((p) => {
        if (vigente) setProveedores(p)
      })
      .catch(() => {
        // El proveedor es opcional: sin la lista se puede registrar igual.
      })
    return () => {
      vigente = false
    }
  }, [esAdmin])

  useEffect(() => {
    if (!perfil) return
    let vigente = true
    Promise.all([
      listarEgresos(filtro, categoriaFiltro),
      esAdmin ? listarIngresos(filtro) : Promise.resolve<IngresoExtraordinario[]>([]),
    ])
      .then(([e, i]) => {
        if (!vigente) return
        setEgresos(e)
        setIngresos(i)
        setError('')
      })
      .catch((err: unknown) => {
        if (vigente) setError(mensajeDeError(err))
      })
      .finally(() => {
        if (vigente) setCargando(false)
      })
    return () => {
      vigente = false
    }
  }, [perfil, esAdmin, filtro, categoriaFiltro, version])

  function cambiarEgreso<K extends keyof DatosEgreso>(campo: K, valor: DatosEgreso[K]) {
    setFormEgreso((f) => (f ? { ...f, [campo]: valor } : f))
  }
  function cambiarIngreso<K extends keyof DatosIngreso>(campo: K, valor: DatosIngreso[K]) {
    setFormIngreso((f) => (f ? { ...f, [campo]: valor } : f))
  }

  async function ejecutar(accion: () => Promise<void>, exito: string): Promise<boolean> {
    setGuardando(true)
    setError('')
    setAviso('')
    try {
      await accion()
      setAviso(exito)
      setVersion((v) => v + 1)
      return true
    } catch (err) {
      setError(mensajeDeError(err))
      return false
    } finally {
      setGuardando(false)
    }
  }

  async function guardarEgreso(e: FormEvent) {
    e.preventDefault()
    if (!formEgreso) return
    if (!montoValido(formEgreso.monto)) {
      setError('Ingrese un monto mayor a cero, con hasta 2 decimales.')
      return
    }
    if (await ejecutar(() => registrarEgreso(formEgreso), 'Egreso registrado.')) setFormEgreso(null)
  }

  async function guardarIngreso(e: FormEvent) {
    e.preventDefault()
    if (!formIngreso) return
    if (!montoValido(formIngreso.monto)) {
      setError('Ingrese un monto mayor a cero, con hasta 2 decimales.')
      return
    }
    if (await ejecutar(() => registrarIngreso(formIngreso), 'Ingreso registrado.'))
      setFormIngreso(null)
  }

  async function confirmarAnulacion(e: FormEvent) {
    e.preventDefault()
    if (!anulando) return
    const a = anulando
    const ok = await ejecutar(
      () => (a.tipo === 'egreso' ? anularEgreso(a.id, motivo) : anularIngreso(a.id, motivo)),
      'Registro anulado.',
    )
    if (ok) {
      setAnulando(null)
      setMotivo('')
    }
  }

  function pedirAnulacion(a: NonNullable<Anulando>) {
    setAnulando(a)
    setMotivo('')
    setError('')
    setAviso('')
  }

  const categoriasPermitidas: readonly CategoriaEgreso[] = esAdmin ? CATEGORIAS : ['CAJA_CHICA']
  const cajaChica = formEgreso?.categoria === 'CAJA_CHICA'

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">{esAdmin ? 'Egresos e ingresos' : 'Caja chica'}</h1>
        <div className="flex gap-2">
          <Button
            type="button"
            onClick={() => {
              setFormIngreso(null)
              setFormEgreso(nuevoEgreso(esAdmin ? 'GASTOS_FIJOS' : 'CAJA_CHICA'))
            }}
          >
            {esAdmin ? 'Nuevo egreso' : 'Nuevo gasto de caja chica'}
          </Button>
          {esAdmin && (
            <Button
              type="button"
              onClick={() => {
                setFormEgreso(null)
                setFormIngreso(nuevoIngreso())
              }}
            >
              Nuevo ingreso extraordinario
            </Button>
          )}
        </div>
      </div>

      {!esAdmin && (
        <p className="text-sm text-muted-foreground">
          Aquí registra los gastos menores pagados en efectivo desde su caja de hoy. Los demás
          egresos los registra el administrador.
        </p>
      )}

      {error && (
        <p
          role="alert"
          className="rounded border border-error-fg/40 bg-error p-3 text-sm text-error-fg"
        >
          {error}
        </p>
      )}
      {aviso && (
        <p
          role="status"
          className="rounded border border-estado-completado-fg/40 bg-estado-completado p-3 text-sm text-estado-completado-fg"
        >
          {aviso}
        </p>
      )}

      {formEgreso && (
        <form
          onSubmit={(e) => void guardarEgreso(e)}
          aria-label="Nuevo egreso"
          className={CLASE_FORM}
        >
          <h2 className="font-semibold">Nuevo egreso</h2>
          <Campo etiqueta="Categoría">
            <select
              value={formEgreso.categoria}
              disabled={!esAdmin}
              onChange={(e) => {
                const categoria = e.target.value as CategoriaEgreso
                cambiarEgreso('categoria', categoria)
                if (categoria === 'CAJA_CHICA') cambiarEgreso('formaPago', 'EFECTIVO')
              }}
              className={CLASE_CAMPO}
            >
              {categoriasPermitidas.map((c) => (
                <option key={c} value={c}>
                  {ETIQUETA_CATEGORIA[c]}
                </option>
              ))}
            </select>
          </Campo>
          <Campo etiqueta="Concepto">
            <input
              required
              maxLength={200}
              value={formEgreso.concepto}
              onChange={(e) => cambiarEgreso('concepto', e.target.value)}
              className={CLASE_CAMPO}
            />
          </Campo>
          <Campo etiqueta="Monto (USD)">
            <input
              required
              inputMode="decimal"
              value={formEgreso.monto}
              onChange={(e) => cambiarEgreso('monto', e.target.value)}
              className={CLASE_CAMPO}
            />
          </Campo>
          {cajaChica ? (
            <p className="text-sm text-muted-foreground">
              Se paga en efectivo y baja el efectivo esperado de la caja de hoy.
            </p>
          ) : (
            <>
              <Campo etiqueta="Forma de pago">
                <select
                  value={formEgreso.formaPago}
                  onChange={(e) => cambiarEgreso('formaPago', e.target.value as FormaPago)}
                  className={CLASE_CAMPO}
                >
                  <option value="TRANSFERENCIA">Transferencia</option>
                  <option value="EFECTIVO">Efectivo</option>
                </select>
              </Campo>
              <Campo etiqueta="Fecha de pago">
                <input
                  type="date"
                  required
                  max={hoyEcuador()}
                  value={formEgreso.fechaPago}
                  onChange={(e) => cambiarEgreso('fechaPago', e.target.value)}
                  className={CLASE_CAMPO}
                />
              </Campo>
              <Campo etiqueta="Proveedor (opcional)">
                <select
                  value={formEgreso.proveedorId ?? ''}
                  onChange={(e) =>
                    cambiarEgreso('proveedorId', e.target.value ? Number(e.target.value) : null)
                  }
                  className={CLASE_CAMPO}
                >
                  <option value="">Sin proveedor</option>
                  {proveedores.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nombre}
                    </option>
                  ))}
                </select>
              </Campo>
            </>
          )}
          <Campo etiqueta="N.º de comprobante (opcional)">
            <input
              maxLength={60}
              value={formEgreso.comprobante}
              onChange={(e) => cambiarEgreso('comprobante', e.target.value)}
              className={CLASE_CAMPO}
            />
          </Campo>
          <Campo etiqueta="RUC del emisor (13 dígitos, opcional)">
            <input
              inputMode="numeric"
              pattern="[0-9]{13}"
              title="El RUC tiene 13 dígitos"
              maxLength={13}
              value={formEgreso.ruc}
              onChange={(e) => cambiarEgreso('ruc', e.target.value)}
              className={CLASE_CAMPO}
            />
          </Campo>
          <Botones guardando={guardando} alCancelar={() => setFormEgreso(null)} />
        </form>
      )}

      {formIngreso && (
        <form
          onSubmit={(e) => void guardarIngreso(e)}
          aria-label="Nuevo ingreso extraordinario"
          className={CLASE_FORM}
        >
          <h2 className="font-semibold">Nuevo ingreso extraordinario</h2>
          <Campo etiqueta="Concepto">
            <input
              required
              maxLength={200}
              value={formIngreso.concepto}
              onChange={(e) => cambiarIngreso('concepto', e.target.value)}
              className={CLASE_CAMPO}
            />
          </Campo>
          <Campo etiqueta="Monto (USD)">
            <input
              required
              inputMode="decimal"
              value={formIngreso.monto}
              onChange={(e) => cambiarIngreso('monto', e.target.value)}
              className={CLASE_CAMPO}
            />
          </Campo>
          <Campo etiqueta="Forma de pago">
            <select
              value={formIngreso.formaPago}
              onChange={(e) => cambiarIngreso('formaPago', e.target.value as FormaPago)}
              className={CLASE_CAMPO}
            >
              <option value="EFECTIVO">Efectivo</option>
              <option value="TRANSFERENCIA">Transferencia</option>
            </select>
          </Campo>
          {formIngreso.formaPago === 'EFECTIVO' ? (
            <p className="text-sm text-muted-foreground">
              Entra por su caja abierta de hoy y sube el efectivo esperado.
            </p>
          ) : (
            <>
              <Campo etiqueta="Referencia de la transferencia">
                <input
                  required
                  maxLength={100}
                  value={formIngreso.referencia}
                  onChange={(e) => cambiarIngreso('referencia', e.target.value)}
                  className={CLASE_CAMPO}
                />
              </Campo>
              <Campo etiqueta="Fecha">
                <input
                  type="date"
                  required
                  max={hoyEcuador()}
                  value={formIngreso.fecha}
                  onChange={(e) => cambiarIngreso('fecha', e.target.value)}
                  className={CLASE_CAMPO}
                />
              </Campo>
            </>
          )}
          <Botones guardando={guardando} alCancelar={() => setFormIngreso(null)} />
        </form>
      )}

      {anulando && (
        <form
          onSubmit={(e) => void confirmarAnulacion(e)}
          aria-label="Anular registro"
          className={`${CLASE_FORM} border-error-fg/40`}
        >
          <h2 className="font-semibold">Anular: {anulando.resumen}</h2>
          <Campo etiqueta="Motivo de la anulación">
            <input
              required
              maxLength={300}
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              className={CLASE_CAMPO}
            />
          </Campo>
          <div className="flex gap-2">
            <Button type="submit" disabled={guardando || !motivo.trim()}>
              {guardando ? 'Anulando…' : 'Confirmar anulación'}
            </Button>
            <Button variant="contorno" type="button" onClick={() => setAnulando(null)}>
              Cancelar
            </Button>
          </div>
        </form>
      )}

      <fieldset className="flex flex-wrap items-end gap-3 rounded-lg border bg-surface p-3">
        <legend className="px-1 text-sm font-medium">Filtros</legend>
        <label className="space-y-1 text-sm">
          Desde
          <input
            type="date"
            value={filtro.desde}
            onChange={(e) => setFiltro({ ...filtro, desde: e.target.value })}
            className="block rounded border px-2 py-1"
          />
        </label>
        <label className="space-y-1 text-sm">
          Hasta
          <input
            type="date"
            value={filtro.hasta}
            onChange={(e) => setFiltro({ ...filtro, hasta: e.target.value })}
            className="block rounded border px-2 py-1"
          />
        </label>
        {esAdmin && (
          <label className="space-y-1 text-sm">
            Categoría
            <select
              value={categoriaFiltro}
              onChange={(e) => setCategoriaFiltro(e.target.value)}
              className="block rounded border px-2 py-1"
            >
              <option value="">Todas</option>
              {CATEGORIAS.map((c) => (
                <option key={c} value={c}>
                  {ETIQUETA_CATEGORIA[c]}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="space-y-1 text-sm">
          Estado
          <select
            value={filtro.estado}
            onChange={(e) =>
              setFiltro({ ...filtro, estado: e.target.value as FiltroMovimientos['estado'] })
            }
            className="block rounded border px-2 py-1"
          >
            <option value="VIGENTES">Vigentes</option>
            <option value="ANULADOS">Anulados</option>
            <option value="TODOS">Todos</option>
          </select>
        </label>
        <BotonExportarExcel
          reporte="EGRESOS"
          archivo="egresos"
          desde={filtro.desde || undefined}
          hasta={filtro.hasta || undefined}
          detalle={[
            `Estado: ${filtro.estado}`,
            categoriaFiltro ? `Categoría: ${categoriaFiltro}` : '',
          ]
            .filter(Boolean)
            .join('; ')}
          disabled={cargando}
          obtenerHojas={() =>
            hojasEgresos(egresos, esAdmin ? ingresos : null, [
              'Ecoimagen Rocafuerte — Egresos',
              `Rango: ${filtro.desde || 'inicio'} al ${filtro.hasta || 'hoy'}; estado: ${filtro.estado}${categoriaFiltro ? `; categoría: ${ETIQUETA_CATEGORIA[categoriaFiltro] ?? categoriaFiltro}` : ''}`,
            ])
          }
        />
      </fieldset>

      {cargando ? (
        <div role="status" className="space-y-2">
          <span className="sr-only">Cargando…</span>
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : (
        <>
          <div className="space-y-2">
            <h2 className="text-lg font-semibold">Egresos</h2>
            <div className={CLASE_TABLA}>
              <table className="w-full text-left text-sm">
                <thead className="border-b bg-muted">
                  <tr>
                    <th className="p-2">Fecha</th>
                    <th className="p-2">Categoría</th>
                    <th className="p-2">Concepto</th>
                    <th className="p-2">Proveedor</th>
                    <th className="p-2">Comprobante</th>
                    <th className="p-2">Pago</th>
                    <th className="p-2 text-right">Monto</th>
                    <th className="p-2">Estado</th>
                    <th className="p-2">
                      <span className="sr-only">Acciones</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {egresos.length === 0 && (
                    <tr>
                      <td colSpan={9} className="p-3">
                        <EmptyState
                          titulo="No hay egresos con estos filtros."
                          descripcion="Prueba con otro rango de fechas o categoría."
                        />
                      </td>
                    </tr>
                  )}
                  {egresos.map((g) => (
                    <tr key={g.id} className="border-b last:border-0">
                      <td className="p-2">{g.fecha_pago}</td>
                      <td className="p-2">{ETIQUETA_CATEGORIA[g.categoria] ?? g.categoria}</td>
                      <td className="p-2">{g.concepto}</td>
                      <td className="p-2">{g.proveedor?.nombre ?? '—'}</td>
                      <td className="p-2">
                        {g.comprobante ?? '—'}
                        {g.ruc && (
                          <span className="block text-xs text-muted-foreground">RUC {g.ruc}</span>
                        )}
                      </td>
                      <td className="p-2">{ETIQUETA_FORMA_PAGO[g.forma_pago] ?? g.forma_pago}</td>
                      <td className="p-2 text-right">{formatearUSD(g.monto)}</td>
                      <EstadoFila anuladoAt={g.anulado_at} motivo={g.motivo_anulacion} />
                      <td className="p-2 text-right">
                        {!g.anulado_at && (esAdmin || g.fecha_pago === hoyEcuador()) && (
                          <Button
                            variant="contorno"
                            size="sm"
                            type="button"
                            aria-label={`Anular egreso ${g.concepto}`}
                            onClick={() =>
                              pedirAnulacion({
                                tipo: 'egreso',
                                id: g.id,
                                resumen: `${g.concepto} (${formatearUSD(g.monto)})`,
                              })
                            }
                          >
                            Anular
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {esAdmin && (
            <div className="space-y-2">
              <h2 className="text-lg font-semibold">Ingresos extraordinarios</h2>
              <div className={CLASE_TABLA}>
                <table className="w-full text-left text-sm">
                  <thead className="border-b bg-muted">
                    <tr>
                      <th className="p-2">Fecha</th>
                      <th className="p-2">Concepto</th>
                      <th className="p-2">Pago</th>
                      <th className="p-2">Referencia</th>
                      <th className="p-2 text-right">Monto</th>
                      <th className="p-2">Estado</th>
                      <th className="p-2">
                        <span className="sr-only">Acciones</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {ingresos.length === 0 && (
                      <tr>
                        <td colSpan={7} className="p-3">
                          <EmptyState
                            titulo="No hay ingresos extraordinarios con estos filtros."
                            descripcion="Prueba con otro rango de fechas."
                          />
                        </td>
                      </tr>
                    )}
                    {ingresos.map((i) => (
                      <tr key={i.id} className="border-b last:border-0">
                        <td className="p-2">{i.fecha}</td>
                        <td className="p-2">{i.concepto}</td>
                        <td className="p-2">{ETIQUETA_FORMA_PAGO[i.forma_pago] ?? i.forma_pago}</td>
                        <td className="p-2">{i.referencia ?? '—'}</td>
                        <td className="p-2 text-right">{formatearUSD(i.monto)}</td>
                        <EstadoFila anuladoAt={i.anulado_at} motivo={i.motivo_anulacion} />
                        <td className="p-2 text-right">
                          {!i.anulado_at && (
                            <Button
                              variant="contorno"
                              size="sm"
                              type="button"
                              aria-label={`Anular ingreso ${i.concepto}`}
                              onClick={() =>
                                pedirAnulacion({
                                  tipo: 'ingreso',
                                  id: i.id,
                                  resumen: `${i.concepto} (${formatearUSD(i.monto)})`,
                                })
                              }
                            >
                              Anular
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  )
}
