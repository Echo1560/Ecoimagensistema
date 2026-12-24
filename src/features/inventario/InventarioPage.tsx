import { esAdminONegocio } from '@/features/auth/permisos'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { History, Package } from 'lucide-react'
import { toast } from 'sonner'
import { BotonExportarExcel } from '@/components/BotonExportarExcel'
import { AvisoReintentar } from '@/components/ui/aviso'
import { BadgeEstado } from '@/components/ui/badge-estado'
import { BarraFiltros } from '@/components/ui/barra-filtros'
import { Button } from '@/components/ui/button'
import { CabeceraPagina } from '@/components/ui/cabecera-pagina'
import { Casilla } from '@/components/ui/casilla'
import { EmptyState } from '@/components/ui/empty-state'
import { EstadoCarga } from '@/components/ui/estado-carga'
import { MenuAcciones } from '@/components/ui/menu-acciones'
import { Tabla } from '@/components/ui/tabla'
import { mensajeDeError } from '@/lib/errores'
import { contar } from '@/lib/utils'
import { useAuth } from '@/features/auth/auth-context'
import { listarAreas, type Area } from '@/features/usuarios/api'
import { listarStock, type StockInsumo } from './api'
import { IngresoForm } from './IngresoForm'
import { hojaInventario } from './exportar'
import { KardexPanel } from './KardexPanel'
import { SalidaForm } from './SalidaForm'
import { Semaforo } from './Semaforo'
import { formatearCantidad, formatearFecha } from './formato'

type Accion = {
  tipo: 'ingreso' | 'salida' | 'kardex'
  insumo: StockInsumo
  /** Cambia en cada apertura: el formulario empieza vacío. */
  vez: number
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
  const hayFiltros = busqueda !== '' || soloBajoMinimo

  function limpiarFiltros() {
    setBusqueda('')
    setSoloBajoMinimo(false)
  }

  function abrir(tipo: Accion['tipo'], insumo: StockInsumo) {
    setAccion((a) => ({ tipo, insumo, vez: (a?.vez ?? 0) + 1 }))
    setAbierto(true)
  }

  const cerrar = () => setAbierto(false)

  function terminar(mensaje: string) {
    cerrar()
    toast.success(mensaje)
    recargar()
  }

  return (
    <section className="space-y-4">
      <CabeceraPagina
        titulo="Inventario"
        ayuda="Existencias por insumo. El consumo se descuenta solo al iniciar cada estudio."
        acciones={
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
        }
      />

      {error && <AvisoReintentar alReintentar={recargar}>{error}</AvisoReintentar>}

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
              celda: (i) => i.nombre,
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
              {esAdmin && (
                <Button
                  variant="contorno"
                  size="sm"
                  aria-label={`Ingresar mercadería de ${i.nombre}`}
                  onClick={() => abrir('ingreso', i)}
                >
                  Ingresar
                </Button>
              )}
              {puedeSalida(i) && (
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
                      etiqueta: 'Ver kardex',
                      icono: <History aria-hidden />,
                      alElegir: () => abrir('kardex', i),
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
                    ? 'Cárguelos desde Configuración → Importar desde Excel.'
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
    </section>
  )
}
