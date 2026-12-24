import { esAdminONegocio } from '@/features/auth/permisos'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { History, Package, Pencil, Plus, Power, PowerOff } from 'lucide-react'
import { toast } from 'sonner'
import { BotonExportarExcel } from '@/components/BotonExportarExcel'
import { Aviso, AvisoReintentar } from '@/components/ui/aviso'
import { BadgeEstado } from '@/components/ui/badge-estado'
import { BarraFiltros } from '@/components/ui/barra-filtros'
import { Button } from '@/components/ui/button'
import { CabeceraPagina } from '@/components/ui/cabecera-pagina'
import { Casilla } from '@/components/ui/casilla'
import { EmptyState } from '@/components/ui/empty-state'
import { EstadoCarga } from '@/components/ui/estado-carga'
import { MenuAcciones } from '@/components/ui/menu-acciones'
import { Tabla } from '@/components/ui/tabla'
import { useAlternarActivo } from '@/lib/alternarActivo'
import { coincide } from '@/lib/busqueda'
import { mensajeDeError } from '@/lib/errores'
import { useFormularioDialogo } from '@/lib/formulario'
import { contar } from '@/lib/utils'
import { useAuth } from '@/features/auth/auth-context'
import { listarAreas, type Area } from '@/features/usuarios/api'
import {
  actualizarInsumo,
  cambiarActivoInsumo,
  crearInsumo,
  listarStock,
  type StockInsumo,
} from './api'
import { IngresoForm } from './IngresoForm'
import { InsumoForm } from './InsumoForm'
import { validarInsumo, type ErroresInsumo, type FormularioInsumo } from './insumo'
import { hojaInventario } from './exportar'
import { KardexPanel } from './KardexPanel'
import { SalidaForm } from './SalidaForm'
import { Semaforo } from './Semaforo'
import { formatearCantidad, formatearFecha } from './formato'

type Accion = {
  tipo: 'ingreso' | 'salida' | 'kardex'
  insumo: StockInsumo
  /** Ingreso ofrecido al terminar de crear el insumo. */
  primero?: boolean
  /** Cambia en cada apertura: el formulario empieza vacío. */
  vez: number
}

const VACIO: FormularioInsumo = {
  id: null,
  codigo: '',
  nombre: '',
  categoria: '',
  unidad: '',
  area: '',
  stockMinimo: '',
  controlaCaducidad: true,
}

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
  const [abierto, setAbierto] = useState(false)
  const [version, setVersion] = useState(0)
  const recargar = useCallback(() => setVersion((v) => v + 1), [])
  const [verDesactivados, setVerDesactivados] = useState(false)
  const form = useFormularioDialogo(VACIO)
  const [errores, setErrores] = useState<ErroresInsumo>({})
  const [errorGuardar, setErrorGuardar] = useState('')
  const [guardando, setGuardando] = useState(false)
  const { alternar, errorAlternar, limpiarError } = useAlternarActivo(recargar)

  useEffect(() => {
    let vigente = true
    Promise.all([listarStock(), listarAreas()])
      .then(([s, a]) => {
        if (!vigente) return
        setStock(s)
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
    return stock.filter(
      (i) =>
        (verDesactivados || i.activo) &&
        (!soloBajoMinimo || i.bajo_minimo) &&
        coincide(busqueda, i.nombre, i.codigo),
    )
  }, [stock, busqueda, soloBajoMinimo, verDesactivados])

  const puedeSalida = (i: StockInsumo) => esAdmin || (i.area !== null && i.area === perfil?.area)
  const hayFiltros = busqueda !== '' || soloBajoMinimo || verDesactivados

  function limpiarFiltros() {
    setBusqueda('')
    setSoloBajoMinimo(false)
    setVerDesactivados(false)
  }

  function abrir(tipo: Accion['tipo'], insumo: StockInsumo, primero = false) {
    setAccion((a) => ({ tipo, insumo, primero, vez: (a?.vez ?? 0) + 1 }))
    setAbierto(true)
  }

  const cerrar = () => setAbierto(false)

  function terminar(mensaje: string) {
    cerrar()
    toast.success(mensaje)
    recargar()
  }

  function abrirFormulario(datos: FormularioInsumo) {
    limpiarError()
    setErrores({})
    setErrorGuardar('')
    form.abrir(datos)
  }

  async function guardarInsumo() {
    const { datos, errores } = validarInsumo(form.valores, stock)
    setErrores(errores)
    setErrorGuardar('')
    if (Object.keys(errores).length > 0) return
    const id = form.valores.id
    setGuardando(true)
    try {
      if (id === null) {
        const nuevoId = await crearInsumo(datos)
        form.cerrar()
        toast.success(`Insumo ${datos.codigo} creado.`)
        const nuevo = { ...datos, insumo_id: nuevoId, activo: true } as StockInsumo
        abrir('ingreso', nuevo, true)
      } else {
        await actualizarInsumo(id, datos)
        form.cerrar()
        toast.success('Insumo guardado.')
      }
      recargar()
    } catch (err) {
      setErrorGuardar(mensajeDeError(err))
      // Otro usuario pudo tomar el código: se vuelve a leer la lista.
      recargar()
    } finally {
      setGuardando(false)
    }
  }

  return (
    <section className="space-y-4">
      <CabeceraPagina
        titulo="Inventario"
        ayuda="Existencias por insumo. El consumo se descuenta solo al iniciar cada estudio."
        acciones={
          <>
            <BotonExportarExcel
              reporte="KARDEX"
              archivo="inventario"
              detalle="Existencias de inventario"
              disabled={cargando}
              obtenerHojas={() =>
                hojaInventario(visibles, [
                  'Ecoimagen Rocafuerte — Inventario',
                  busqueda.trim()
                    ? `Búsqueda: ${busqueda.trim()}`
                    : verDesactivados
                      ? 'Todos los insumos, incluidos los desactivados'
                      : 'Todos los insumos activos',
                  ...(soloBajoMinimo ? ['Solo insumos bajo el mínimo'] : []),
                ])
              }
            />
            {esAdmin && (
              <Button disabled={cargando} onClick={() => abrirFormulario(VACIO)}>
                <Plus aria-hidden />
                Nuevo insumo
              </Button>
            )}
          </>
        }
      />

      {error && <AvisoReintentar alReintentar={recargar}>{error}</AvisoReintentar>}
      {errorAlternar && <Aviso tipo="error">{errorAlternar}</Aviso>}

      <BarraFiltros
        etiqueta="Filtrar insumos"
        busqueda={{
          etiqueta: 'Buscar insumo',
          valor: busqueda,
          alCambiar: setBusqueda,
          placeholder: 'Nombre o código',
        }}
        activos={hayFiltros}
        alLimpiar={limpiarFiltros}
        resultados={cargando ? undefined : contar(visibles.length, 'insumo', 'insumos')}
      >
        <Casilla checked={soloBajoMinimo} onChange={(e) => setSoloBajoMinimo(e.target.checked)}>
          Solo bajo el mínimo
        </Casilla>
        {esAdmin && (
          <Casilla checked={verDesactivados} onChange={(e) => setVerDesactivados(e.target.checked)}>
            Ver desactivados
          </Casilla>
        )}
      </BarraFiltros>

      {cargando ? (
        <EstadoCarga filas={8} />
      ) : error && stock.length === 0 ? null : (
        <Tabla
          titulo="Existencias"
          tarjetas
          columnas={[
            {
              clave: 'codigo',
              titulo: 'Código',
              className: 'font-mono text-xs whitespace-nowrap',
              celda: (i) => i.codigo,
            },
            {
              clave: 'nombre',
              titulo: 'Insumo',
              className: 'font-medium',
              celda: (i) => (
                <>
                  {i.nombre}
                  {!i.activo && (
                    <span className="ml-2 font-normal text-muted-foreground">(desactivado)</span>
                  )}
                </>
              ),
            },
            {
              clave: 'area',
              titulo: 'Área',
              celda: (i) =>
                i.area ? (areas.find((a) => a.codigo === i.area)?.nombre ?? i.area) : 'General',
            },
            {
              clave: 'stock',
              titulo: 'Stock total',
              numerica: true,
              celda: (i) => (
                <>
                  {i.bajo_minimo && (
                    <BadgeEstado estado="por_validar" etiqueta="Bajo mínimo" className="mr-2" />
                  )}
                  {formatearCantidad(i.stock_total)} {i.unidad}
                </>
              ),
            },
            {
              clave: 'minimo',
              titulo: 'Mínimo',
              numerica: true,
              celda: (i) => formatearCantidad(i.stock_minimo),
            },
            {
              clave: 'caducidad',
              titulo: 'Próxima caducidad',
              className: 'sm:whitespace-nowrap',
              celda: (i) =>
                i.controla_caducidad ? (
                  <span className="inline-flex flex-wrap items-center gap-2 max-sm:justify-end">
                    <Semaforo valor={i.semaforo_proximo} icono={i.icono_proximo} />
                    <span className="tabular-nums">{formatearFecha(i.proxima_caducidad)}</span>
                  </span>
                ) : (
                  <span className="text-muted-foreground">No aplica</span>
                ),
            },
          ]}
          filas={visibles}
          claveFila={(i) => i.insumo_id}
          acciones={(i) => (
            <>
              {esAdmin && i.activo && (
                <Button
                  variant="contorno"
                  size="sm"
                  aria-label={`Ingresar mercadería de ${i.nombre}`}
                  onClick={() => abrir('ingreso', i)}
                >
                  Ingresar
                </Button>
              )}
              {i.activo && puedeSalida(i) && (
                <Button
                  variant="contorno"
                  size="sm"
                  aria-label={`Registrar salida de ${i.nombre}`}
                  onClick={() => abrir('salida', i)}
                >
                  Salida
                </Button>
              )}
              {esAdmin ? (
                <MenuAcciones
                  registro={i.nombre}
                  acciones={[
                    {
                      etiqueta: 'Editar',
                      icono: <Pencil aria-hidden />,
                      alElegir: () =>
                        abrirFormulario({
                          id: i.insumo_id,
                          codigo: i.codigo,
                          nombre: i.nombre,
                          categoria: i.categoria,
                          unidad: i.unidad,
                          area: i.area ?? '',
                          stockMinimo: String(i.stock_minimo),
                          controlaCaducidad: i.controla_caducidad,
                        }),
                    },
                    {
                      etiqueta: 'Ver kardex',
                      icono: <History aria-hidden />,
                      alElegir: () => abrir('kardex', i),
                    },
                    {
                      etiqueta: i.activo ? 'Desactivar' : 'Activar',
                      icono: i.activo ? <PowerOff aria-hidden /> : <Power aria-hidden />,
                      alElegir: () =>
                        void alternar({
                          clave: i.insumo_id,
                          activar: !i.activo,
                          ejecutar: (activo) => cambiarActivoInsumo(i.insumo_id, activo),
                          activado: `${i.nombre} activado.`,
                          desactivado: `${i.nombre} desactivado.`,
                        }),
                    },
                  ]}
                />
              ) : (
                <Button
                  variant="fantasma"
                  size="sm"
                  aria-label={`Ver kardex de ${i.nombre}`}
                  onClick={() => abrir('kardex', i)}
                >
                  <History aria-hidden />
                  Kardex
                </Button>
              )}
            </>
          )}
          vacio={
            hayFiltros ? (
              <EmptyState
                titulo="Ningún insumo coincide"
                descripcion="Pruebe con otro nombre o código, o quite el filtro de bajo mínimo."
                accion={
                  <Button variant="contorno" onClick={limpiarFiltros}>
                    Limpiar filtros
                  </Button>
                }
              />
            ) : (
              <EmptyState
                icono={<Package aria-hidden />}
                titulo="No hay insumos que mostrar"
                descripcion={
                  esAdmin
                    ? 'Cree el primero con «Nuevo insumo» o cárguelos desde Configuración → Importar desde Excel.'
                    : 'Pida al administrador que cargue los insumos.'
                }
              />
            )
          }
        />
      )}

      {accion?.tipo === 'ingreso' && (
        <IngresoForm
          key={accion.vez}
          abierto={abierto}
          insumo={accion.insumo}
          primero={accion.primero}
          onListo={() => terminar('Ingreso registrado.')}
          onCancelar={cerrar}
        />
      )}
      {accion?.tipo === 'salida' && (
        <SalidaForm
          key={accion.vez}
          abierto={abierto}
          insumo={accion.insumo}
          onListo={() => terminar('Salida registrada.')}
          onCancelar={cerrar}
        />
      )}
      {accion?.tipo === 'kardex' && (
        <KardexPanel key={accion.vez} abierto={abierto} insumo={accion.insumo} onCerrar={cerrar} />
      )}

      {esAdmin && (
        <InsumoForm
          abierto={form.abierto}
          valores={form.valores}
          areas={areas}
          errores={errores}
          error={errorGuardar}
          guardando={guardando}
          conCambios={form.conCambios}
          alCambiar={form.cambiar}
          alEnviar={() => void guardarInsumo()}
          alCerrar={form.cerrar}
        />
      )}
    </section>
  )
}
