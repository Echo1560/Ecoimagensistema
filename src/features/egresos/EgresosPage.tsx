import { esAdminONegocio } from '@/features/auth/permisos'
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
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
import { Aviso } from '@/components/ui/aviso'
import { BarraFiltros } from '@/components/ui/barra-filtros'
import { Button } from '@/components/ui/button'
import { CabeceraPagina } from '@/components/ui/cabecera-pagina'
import { Campo } from '@/components/ui/campo'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { DialogoConfirmar } from '@/components/ui/dialogo-confirmar'
import { EmptyState } from '@/components/ui/empty-state'
import { EstadoCarga } from '@/components/ui/estado-carga'
import { campoBase, Input } from '@/components/ui/input'
import { Tabla, type ColumnaTabla } from '@/components/ui/tabla'
import { formatearFecha } from '@/lib/fechas'

const CLASE_LISTA = `${campoBase} min-h-10`
const SIN_FILTRO: FiltroMovimientos = { desde: '', hasta: '', estado: 'VIGENTES' }
const MONTO_INVALIDO = 'Ingrese un monto mayor a cero, con hasta 2 decimales.'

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

/** Alta en un diálogo. Pulsar fuera no lo cierra: se perdería lo escrito. */
function DialogoAlta({
  titulo,
  ayuda,
  guardando,
  error,
  alCerrar,
  alGuardar,
  children,
}: {
  titulo: string
  ayuda: string
  guardando: boolean
  error: string
  alCerrar: () => void
  alGuardar: () => void
  children: ReactNode
}) {
  return (
    <Dialog open onOpenChange={(abierto) => !abierto && !guardando && alCerrar()}>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
        onInteractOutside={(e) => e.preventDefault()}
      >
        <DialogHeader className="pr-8">
          <DialogTitle>{titulo}</DialogTitle>
          <DialogDescription>{ayuda}</DialogDescription>
        </DialogHeader>
        <form
          aria-label={titulo}
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            alGuardar()
          }}
        >
          {children}
          {error && <Aviso tipo="error">{error}</Aviso>}
          <DialogFooter>
            <Button variant="contorno" disabled={guardando} onClick={alCerrar}>
              Cancelar
            </Button>
            <Button type="submit" cargando={guardando}>
              Guardar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Monto en dólares: si no vale, el foco va aquí y el mensaje queda junto al campo. */
function CampoMonto({
  error,
  ...props
}: { error: string } & Omit<ComponentProps<typeof Input>, 'id'>) {
  const control = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (error) control.current?.focus()
  }, [error])
  return (
    <Campo etiqueta="Monto (USD)" error={error}>
      {(c) => (
        <Input {...props} {...c} ref={control} required inputMode="decimal" autoComplete="off" />
      )}
    </Campo>
  )
}

const CONCEPTO = 'min-w-32 wrap-anywhere'

interface Datos {
  filtro: FiltroMovimientos
  categoria: string
  egresos: Egreso[]
  ingresos: IngresoExtraordinario[]
}

function estadoFila(anuladoAt: string | null, motivo: string | null) {
  return anuladoAt ? `Anulado: ${motivo ?? ''}` : 'Vigente'
}

export function EgresosPage() {
  const { perfil } = useAuth()
  const esAdmin = esAdminONegocio(perfil?.rol)
  const [filtro, setFiltro] = useState<FiltroMovimientos>(SIN_FILTRO)
  const [categoriaFiltro, setCategoriaFiltro] = useState('')
  const [datos, setDatos] = useState<Datos | null>(null)
  const [proveedores, setProveedores] = useState<{ id: number; nombre: string }[]>([])
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const [version, setVersion] = useState(0)
  const [formEgreso, setFormEgreso] = useState<DatosEgreso | null>(null)
  const [formIngreso, setFormIngreso] = useState<DatosIngreso | null>(null)
  const [errorMonto, setErrorMonto] = useState('')
  const [errorAlta, setErrorAlta] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [anulando, setAnulando] = useState<Anulando>(null)
  const [motivo, setMotivo] = useState('')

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
      .then(([egresos, ingresos]) => {
        if (!vigente) return
        setDatos({ filtro, categoria: categoriaFiltro, egresos, ingresos })
        setError('')
      })
      .catch((err: unknown) => {
        if (vigente) setError(mensajeDeError(err))
      })
    return () => {
      vigente = false
    }
  }, [perfil, esAdmin, filtro, categoriaFiltro, version])

  function cambiarEgreso(cambio: Partial<DatosEgreso>) {
    setFormEgreso((f) => (f ? { ...f, ...cambio } : f))
  }
  function cambiarIngreso(cambio: Partial<DatosIngreso>) {
    setFormIngreso((f) => (f ? { ...f, ...cambio } : f))
  }

  function cerrarAlta() {
    setFormEgreso(null)
    setFormIngreso(null)
    setErrorMonto('')
    setErrorAlta('')
  }

  function hecho(mensaje: string) {
    setAviso(mensaje)
    setVersion((v) => v + 1)
  }

  async function guardar(monto: string, registrar: () => Promise<void>, exito: string) {
    setErrorAlta('')
    if (!montoValido(monto)) {
      setErrorMonto(MONTO_INVALIDO)
      return
    }
    setGuardando(true)
    try {
      await registrar()
      cerrarAlta()
      hecho(exito)
    } catch (err) {
      setErrorAlta(mensajeDeError(err))
    } finally {
      setGuardando(false)
    }
  }

  async function anular(a: NonNullable<Anulando>) {
    await (a.tipo === 'egreso' ? anularEgreso(a.id, motivo) : anularIngreso(a.id, motivo))
    hecho('Registro anulado.')
  }

  function botonAnular(a: NonNullable<Anulando>, concepto: string) {
    return (
      <Button
        variant="contorno"
        size="sm"
        aria-label={`Anular ${a.tipo} ${concepto}`}
        onClick={() => {
          setAnulando(a)
          setMotivo('')
          setAviso('')
        }}
      >
        Anular
      </Button>
    )
  }

  const categoriasPermitidas: readonly CategoriaEgreso[] = esAdmin ? CATEGORIAS : ['CAJA_CHICA']
  const cajaChica = formEgreso?.categoria === 'CAJA_CHICA'
  const hayFiltros =
    filtro.desde !== '' ||
    filtro.hasta !== '' ||
    filtro.estado !== 'VIGENTES' ||
    categoriaFiltro !== ''
  // Lo que se exporta es lo que se ve: hasta que llega la consulta nueva, no hay qué exportar.
  const alDia = datos !== null && datos.filtro === filtro && datos.categoria === categoriaFiltro

  const columnasEgreso: ColumnaTabla<Egreso>[] = [
    {
      clave: 'fecha',
      titulo: 'Fecha',
      className: 'whitespace-nowrap tabular-nums',
      celda: (g) => formatearFecha(g.fecha_pago),
    },
    {
      clave: 'categoria',
      titulo: 'Categoría',
      celda: (g) => ETIQUETA_CATEGORIA[g.categoria] ?? g.categoria,
    },
    { clave: 'concepto', titulo: 'Concepto', className: CONCEPTO, celda: (g) => g.concepto },
    {
      clave: 'proveedor',
      titulo: 'Proveedor',
      className: 'wrap-anywhere',
      celda: (g) => g.proveedor?.nombre ?? '—',
    },
    {
      clave: 'comprobante',
      titulo: 'Comprobante',
      className: 'wrap-anywhere xl:min-w-44',
      celda: (g) => (
        <>
          {g.comprobante ?? '—'}
          {g.ruc && <span className="block text-xs text-muted-foreground">RUC {g.ruc}</span>}
        </>
      ),
    },
    {
      clave: 'pago',
      titulo: 'Pago',
      celda: (g) => ETIQUETA_FORMA_PAGO[g.forma_pago] ?? g.forma_pago,
    },
    { clave: 'monto', titulo: 'Monto', numerica: true, celda: (g) => formatearUSD(g.monto) },
    {
      clave: 'estado',
      titulo: 'Estado',
      className: 'wrap-anywhere',
      celda: (g) => estadoFila(g.anulado_at, g.motivo_anulacion),
    },
  ]
  const columnasIngreso: ColumnaTabla<IngresoExtraordinario>[] = [
    {
      clave: 'fecha',
      titulo: 'Fecha',
      className: 'whitespace-nowrap tabular-nums',
      celda: (i) => formatearFecha(i.fecha),
    },
    { clave: 'concepto', titulo: 'Concepto', className: CONCEPTO, celda: (i) => i.concepto },
    {
      clave: 'pago',
      titulo: 'Pago',
      celda: (i) => ETIQUETA_FORMA_PAGO[i.forma_pago] ?? i.forma_pago,
    },
    {
      clave: 'referencia',
      titulo: 'Referencia',
      className: 'wrap-anywhere',
      celda: (i) => i.referencia ?? '—',
    },
    { clave: 'monto', titulo: 'Monto', numerica: true, celda: (i) => formatearUSD(i.monto) },
    {
      clave: 'estado',
      titulo: 'Estado',
      className: 'wrap-anywhere',
      celda: (i) => estadoFila(i.anulado_at, i.motivo_anulacion),
    },
  ]
  const vacio = (que: string) =>
    hayFiltros ? (
      <EmptyState
        titulo={`No hay ${que} con estos filtros.`}
        descripcion="Pruebe con otro rango o pulse «Limpiar»."
      />
    ) : (
      <EmptyState
        titulo={`No hay ${que} vigentes.`}
        descripcion="Cuando registre uno, aparecerá aquí."
      />
    )

  return (
    <section className="space-y-4">
      <CabeceraPagina
        titulo={esAdmin ? 'Egresos e ingresos' : 'Caja chica'}
        ayuda={
          esAdmin
            ? undefined
            : 'Aquí registra los gastos menores pagados en efectivo desde su caja de hoy. Los demás egresos los registra el administrador.'
        }
        acciones={
          <>
            <Button
              onClick={() => {
                setAviso('')
                setFormEgreso(nuevoEgreso(esAdmin ? 'GASTOS_FIJOS' : 'CAJA_CHICA'))
              }}
            >
              {esAdmin ? 'Nuevo egreso' : 'Nuevo gasto de caja chica'}
            </Button>
            {esAdmin && (
              <Button
                variant="contorno"
                onClick={() => {
                  setAviso('')
                  setFormIngreso(nuevoIngreso())
                }}
              >
                Nuevo ingreso extraordinario
              </Button>
            )}
          </>
        }
      />

      {error && (
        <Aviso
          tipo="error"
          accion={
            <Button variant="contorno" size="sm" onClick={() => setVersion((v) => v + 1)}>
              Reintentar
            </Button>
          }
        >
          {error}
        </Aviso>
      )}
      {aviso && <Aviso tipo="exito">{aviso}</Aviso>}

      <BarraFiltros
        activos={hayFiltros}
        alLimpiar={() => {
          setFiltro(SIN_FILTRO)
          setCategoriaFiltro('')
        }}
        resultados={
          datos
            ? `${datos.egresos.length} ${datos.egresos.length === 1 ? 'egreso' : 'egresos'}`
            : undefined
        }
      >
        <Campo etiqueta="Desde">
          {(c) => (
            <Input
              {...c}
              type="date"
              value={filtro.desde}
              onChange={(e) => setFiltro({ ...filtro, desde: e.target.value })}
              className="w-auto"
            />
          )}
        </Campo>
        <Campo etiqueta="Hasta">
          {(c) => (
            <Input
              {...c}
              type="date"
              value={filtro.hasta}
              onChange={(e) => setFiltro({ ...filtro, hasta: e.target.value })}
              className="w-auto"
            />
          )}
        </Campo>
        {esAdmin && (
          <Campo etiqueta="Categoría">
            {(c) => (
              <select
                {...c}
                value={categoriaFiltro}
                onChange={(e) => setCategoriaFiltro(e.target.value)}
                className={`${CLASE_LISTA} w-auto`}
              >
                <option value="">Todas</option>
                {CATEGORIAS.map((k) => (
                  <option key={k} value={k}>
                    {ETIQUETA_CATEGORIA[k]}
                  </option>
                ))}
              </select>
            )}
          </Campo>
        )}
        <Campo etiqueta="Estado">
          {(c) => (
            <select
              {...c}
              value={filtro.estado}
              onChange={(e) =>
                setFiltro({ ...filtro, estado: e.target.value as FiltroMovimientos['estado'] })
              }
              className={`${CLASE_LISTA} w-auto`}
            >
              <option value="VIGENTES">Vigentes</option>
              <option value="ANULADOS">Anulados</option>
              <option value="TODOS">Todos</option>
            </select>
          )}
        </Campo>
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
          disabled={!alDia}
          obtenerHojas={() =>
            hojasEgresos(datos?.egresos ?? [], esAdmin ? (datos?.ingresos ?? []) : null, [
              'Ecoimagen Rocafuerte — Egresos',
              `Rango: ${filtro.desde || 'inicio'} al ${filtro.hasta || 'hoy'}; estado: ${filtro.estado}${categoriaFiltro ? `; categoría: ${ETIQUETA_CATEGORIA[categoriaFiltro] ?? categoriaFiltro}` : ''}`,
            ])
          }
        />
      </BarraFiltros>

      {datos === null ? (
        !error && <EstadoCarga />
      ) : (
        <>
          <div className="space-y-2">
            <h2 className="text-lg font-semibold">Egresos</h2>
            <Tabla
              titulo="Egresos"
              tarjetas
              columnas={columnasEgreso}
              filas={datos.egresos}
              claveFila={(g) => g.id}
              acciones={(g) =>
                !g.anulado_at &&
                (esAdmin || g.fecha_pago === hoyEcuador()) &&
                botonAnular(
                  {
                    tipo: 'egreso',
                    id: g.id,
                    resumen: `${g.concepto} (${formatearUSD(g.monto)})`,
                  },
                  g.concepto,
                )
              }
              vacio={vacio('egresos')}
            />
          </div>

          {esAdmin && (
            <div className="space-y-2">
              <h2 className="text-lg font-semibold">Ingresos extraordinarios</h2>
              <Tabla
                titulo="Ingresos extraordinarios"
                tarjetas
                columnas={columnasIngreso}
                filas={datos.ingresos}
                claveFila={(i) => i.id}
                acciones={(i) =>
                  !i.anulado_at &&
                  botonAnular(
                    {
                      tipo: 'ingreso',
                      id: i.id,
                      resumen: `${i.concepto} (${formatearUSD(i.monto)})`,
                    },
                    i.concepto,
                  )
                }
                vacio={vacio('ingresos extraordinarios')}
              />
            </div>
          )}
        </>
      )}

      {formEgreso && (
        <DialogoAlta
          titulo="Nuevo egreso"
          ayuda={
            cajaChica
              ? 'Se paga en efectivo y baja el efectivo esperado de la caja de hoy.'
              : 'Queda registrado en el Estado de resultados.'
          }
          guardando={guardando}
          error={errorAlta}
          alCerrar={cerrarAlta}
          alGuardar={() =>
            void guardar(formEgreso.monto, () => registrarEgreso(formEgreso), 'Egreso registrado.')
          }
        >
          <Campo etiqueta="Categoría">
            {(c) => (
              <select
                {...c}
                value={formEgreso.categoria}
                disabled={!esAdmin}
                onChange={(e) => {
                  const categoria = e.target.value as CategoriaEgreso
                  cambiarEgreso(
                    categoria === 'CAJA_CHICA'
                      ? { categoria, formaPago: 'EFECTIVO' }
                      : { categoria },
                  )
                }}
                className={CLASE_LISTA}
              >
                {categoriasPermitidas.map((k) => (
                  <option key={k} value={k}>
                    {ETIQUETA_CATEGORIA[k]}
                  </option>
                ))}
              </select>
            )}
          </Campo>
          <Campo etiqueta="Concepto">
            {(c) => (
              <Input
                {...c}
                required
                maxLength={200}
                value={formEgreso.concepto}
                onChange={(e) => cambiarEgreso({ concepto: e.target.value })}
              />
            )}
          </Campo>
          <CampoMonto
            error={errorMonto}
            value={formEgreso.monto}
            onChange={(e) => {
              setErrorMonto('')
              cambiarEgreso({ monto: e.target.value })
            }}
          />
          {!cajaChica && (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <Campo etiqueta="Forma de pago">
                  {(c) => (
                    <select
                      {...c}
                      value={formEgreso.formaPago}
                      onChange={(e) => cambiarEgreso({ formaPago: e.target.value as FormaPago })}
                      className={CLASE_LISTA}
                    >
                      <option value="TRANSFERENCIA">Transferencia</option>
                      <option value="EFECTIVO">Efectivo</option>
                    </select>
                  )}
                </Campo>
                <Campo etiqueta="Fecha de pago">
                  {(c) => (
                    <Input
                      {...c}
                      type="date"
                      required
                      max={hoyEcuador()}
                      value={formEgreso.fechaPago}
                      onChange={(e) => cambiarEgreso({ fechaPago: e.target.value })}
                    />
                  )}
                </Campo>
              </div>
              <Campo etiqueta="Proveedor" opcional>
                {(c) => (
                  <select
                    {...c}
                    value={formEgreso.proveedorId ?? ''}
                    onChange={(e) =>
                      cambiarEgreso({ proveedorId: e.target.value ? Number(e.target.value) : null })
                    }
                    className={CLASE_LISTA}
                  >
                    <option value="">Sin proveedor</option>
                    {proveedores.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.nombre}
                      </option>
                    ))}
                  </select>
                )}
              </Campo>
            </>
          )}
          <Campo etiqueta="N.º de comprobante" opcional>
            {(c) => (
              <Input
                {...c}
                maxLength={60}
                value={formEgreso.comprobante}
                onChange={(e) => cambiarEgreso({ comprobante: e.target.value })}
              />
            )}
          </Campo>
          <Campo etiqueta="RUC del emisor" opcional ayuda="13 dígitos.">
            {(c) => (
              <Input
                {...c}
                inputMode="numeric"
                pattern="[0-9]{13}"
                title="El RUC tiene 13 dígitos"
                maxLength={13}
                value={formEgreso.ruc}
                onChange={(e) => cambiarEgreso({ ruc: e.target.value })}
              />
            )}
          </Campo>
        </DialogoAlta>
      )}

      {formIngreso && (
        <DialogoAlta
          titulo="Nuevo ingreso extraordinario"
          ayuda={
            formIngreso.formaPago === 'EFECTIVO'
              ? 'Entra por su caja abierta de hoy y sube el efectivo esperado.'
              : 'No cambia el efectivo de la caja.'
          }
          guardando={guardando}
          error={errorAlta}
          alCerrar={cerrarAlta}
          alGuardar={() =>
            void guardar(
              formIngreso.monto,
              () => registrarIngreso(formIngreso),
              'Ingreso registrado.',
            )
          }
        >
          <Campo etiqueta="Concepto">
            {(c) => (
              <Input
                {...c}
                required
                maxLength={200}
                value={formIngreso.concepto}
                onChange={(e) => cambiarIngreso({ concepto: e.target.value })}
              />
            )}
          </Campo>
          <CampoMonto
            error={errorMonto}
            value={formIngreso.monto}
            onChange={(e) => {
              setErrorMonto('')
              cambiarIngreso({ monto: e.target.value })
            }}
          />
          <Campo etiqueta="Forma de pago">
            {(c) => (
              <select
                {...c}
                value={formIngreso.formaPago}
                onChange={(e) => cambiarIngreso({ formaPago: e.target.value as FormaPago })}
                className={CLASE_LISTA}
              >
                <option value="EFECTIVO">Efectivo</option>
                <option value="TRANSFERENCIA">Transferencia</option>
              </select>
            )}
          </Campo>
          {formIngreso.formaPago === 'TRANSFERENCIA' && (
            <>
              <Campo etiqueta="Referencia de la transferencia">
                {(c) => (
                  <Input
                    {...c}
                    required
                    maxLength={100}
                    value={formIngreso.referencia}
                    onChange={(e) => cambiarIngreso({ referencia: e.target.value })}
                  />
                )}
              </Campo>
              <Campo etiqueta="Fecha">
                {(c) => (
                  <Input
                    {...c}
                    type="date"
                    required
                    max={hoyEcuador()}
                    value={formIngreso.fecha}
                    onChange={(e) => cambiarIngreso({ fecha: e.target.value })}
                  />
                )}
              </Campo>
            </>
          )}
        </DialogoAlta>
      )}

      <DialogoConfirmar
        abierto={anulando !== null}
        alCambiar={(abierto) => !abierto && setAnulando(null)}
        titulo={`¿Anular el ${anulando?.tipo ?? 'registro'}?`}
        descripcion={
          anulando && (
            <span className="wrap-anywhere">
              {anulando.resumen}. No se borra: queda como anulado, con el motivo.
            </span>
          )
        }
        confirmar="Confirmar anulación"
        deshabilitado={!motivo.trim()}
        alConfirmar={() => (anulando ? anular(anulando) : undefined)}
      >
        <Campo etiqueta="Motivo de la anulación">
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
      </DialogoConfirmar>
    </section>
  )
}
