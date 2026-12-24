import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { CircleCheck, Printer } from 'lucide-react'
import { toast } from 'sonner'
import { Aviso, AvisoReintentar } from '@/components/ui/aviso'
import { BadgeEstado } from '@/components/ui/badge-estado'
import { BarraFiltros } from '@/components/ui/barra-filtros'
import { Button } from '@/components/ui/button'
import { CabeceraPagina } from '@/components/ui/cabecera-pagina'
import { Campo } from '@/components/ui/campo'
import { EmptyState } from '@/components/ui/empty-state'
import { EstadoCarga } from '@/components/ui/estado-carga'
import { recuperarFoco } from '@/components/ui/foco'
import { SelectNativo } from '@/components/ui/select-nativo'
import { Tabla } from '@/components/ui/tabla'
import { mensajeDeError } from '@/lib/errores'
import { useFiltroUrl } from '@/lib/useFiltroUrl'
import { contar } from '@/lib/utils'
import { cargarAlertas, type Alertas } from './alertas'
import { marcarReposicionPedida } from './api'
import { ListaReposicionImpresa } from './ListaReposicionImpresa'
import { Semaforo } from './Semaforo'
import { formatearCantidad, formatearFecha } from './formato'

const ICONO: Record<string, string> = { AMARILLO: '🟡', ROJO: '🔴', VENCIDO: '⚫' }

/** Panel de alertas de inventario (Admin): lotes, insumos bajo mínimo y faltantes de consumo. */
export function AlertasPage() {
  const [alertas, setAlertas] = useState<Alertas | null>(null)
  const [errorCarga, setErrorCarga] = useState('')
  const [error, setError] = useState('')
  const [busqueda, setBusqueda] = useState('')
  const [tipo, setTipo] = useFiltroUrl('tipo', ['stock', 'faltantes'])
  const [ocupado, setOcupado] = useState<number | null>(null)

  const cargar = useCallback(async () => {
    try {
      setAlertas(await cargarAlertas(true))
      setErrorCarga('')
    } catch (e) {
      setErrorCarga(mensajeDeError(e))
    }
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial de datos remotos
    void cargar()
  }, [cargar])

  // «Marcar pedido» desaparece de la fila al terminar.
  useEffect(recuperarFoco, [alertas])

  async function pedir(id: number, nombre: string) {
    setOcupado(id)
    setError('')
    try {
      await marcarReposicionPedida(id)
      toast.success(`${nombre} marcado como pedido.`)
    } catch (e) {
      setError(mensajeDeError(e))
    }
    await cargar()
    setOcupado(null)
  }

  const q = busqueda.trim().toLowerCase()
  const coincide = (...textos: (string | null)[]) =>
    !q || textos.some((t) => t?.toLowerCase().includes(q))
  const lotes = alertas?.lotes.filter((l) => coincide(l.insumo_nombre, l.numero_lote)) ?? []
  const faltantes =
    alertas?.faltantes.filter((f) =>
      coincide(f.insumo_nombre, f.orden_codigo, f.servicio_nombre),
    ) ?? []
  const reposicion = alertas?.reposicion.filter((r) => coincide(r.nombre, r.codigo)) ?? []

  const verStock = tipo !== 'faltantes'
  const verFaltantes = tipo !== 'stock'
  const sinAlertas = (texto: string) =>
    q ? (
      <EmptyState titulo="Nada coincide con la búsqueda" className="py-6" />
    ) : (
      <EmptyState icono={<CircleCheck aria-hidden />} titulo={texto} className="py-6" />
    )

  return (
    <section className="space-y-6">
      <CabeceraPagina
        titulo="Alertas de inventario"
        ayuda="Lo que está por vencer, lo que faltó al hacer un estudio y lo que hay que comprar."
      />
      {errorCarga && (
        <AvisoReintentar alReintentar={() => void cargar()}>{errorCarga}</AvisoReintentar>
      )}
      {error && <Aviso tipo="error">{error}</Aviso>}
      {!alertas ? (
        !errorCarga && <EstadoCarga />
      ) : (
        <>
          <BarraFiltros
            etiqueta="Filtrar alertas"
            busqueda={{
              etiqueta: 'Buscar en las alertas',
              valor: busqueda,
              alCambiar: setBusqueda,
              placeholder: 'Insumo, lote u orden',
            }}
            activos={busqueda !== '' || tipo !== ''}
            alLimpiar={() => {
              setBusqueda('')
              setTipo('')
            }}
            resultados={contar(
              (verStock ? lotes.length + reposicion.length : 0) +
                (verFaltantes ? faltantes.length : 0),
              'alerta',
              'alertas',
            )}
          >
            <Campo etiqueta="Tipo">
              {(c) => (
                <SelectNativo
                  {...c}
                  className="w-auto"
                  value={tipo}
                  onChange={(e) => setTipo(e.target.value)}
                >
                  <option value="">Todas las alertas</option>
                  <option value="stock">Lotes y reposición</option>
                  <option value="faltantes">Faltantes de consumo</option>
                </SelectNativo>
              )}
            </Campo>
          </BarraFiltros>

          {verStock && (
            <Seccion id="alerta-lotes" titulo="Lotes por vencer y vencidos">
              <Tabla
                titulo="Lotes por vencer y vencidos"
                tarjetas
                columnas={[
                  {
                    clave: 'insumo',
                    titulo: 'Insumo',
                    className: 'font-medium',
                    celda: (l) => l.insumo_nombre,
                  },
                  { clave: 'lote', titulo: 'Lote', celda: (l) => l.numero_lote },
                  {
                    clave: 'caducidad',
                    titulo: 'Caducidad',
                    className: 'tabular-nums whitespace-nowrap',
                    celda: (l) => formatearFecha(l.fecha_caducidad),
                  },
                  {
                    clave: 'estado',
                    titulo: 'Estado',
                    celda: (l) => (
                      <Semaforo
                        valor={l.semaforo}
                        icono={l.icono ?? ICONO[l.semaforo ?? ''] ?? null}
                      />
                    ),
                  },
                  {
                    clave: 'disponible',
                    titulo: 'Disponible',
                    numerica: true,
                    celda: (l) => `${formatearCantidad(l.cantidad_disponible)} ${l.unidad}`,
                  },
                ]}
                filas={lotes}
                claveFila={(l) => l.lote_id}
                vacio={sinAlertas('Sin lotes en alerta')}
              />
            </Seccion>
          )}

          {verFaltantes && (
            <Seccion id="alerta-faltantes" titulo="Faltantes de consumo">
              <Tabla
                titulo="Faltantes de consumo"
                tarjetas
                columnas={[
                  {
                    clave: 'insumo',
                    titulo: 'Insumo',
                    className: 'font-medium',
                    celda: (f) => f.insumo_nombre,
                  },
                  {
                    clave: 'orden',
                    titulo: 'Orden',
                    className: 'tabular-nums whitespace-nowrap',
                    celda: (f) => f.orden_codigo,
                  },
                  { clave: 'servicio', titulo: 'Servicio', celda: (f) => f.servicio_nombre },
                  {
                    clave: 'falto',
                    titulo: 'Faltó',
                    numerica: true,
                    celda: (f) => `${formatearCantidad(f.cantidad)} ${f.unidad}`,
                  },
                ]}
                filas={faltantes}
                claveFila={(f) => f.faltante_id}
                vacio={sinAlertas('Sin faltantes pendientes')}
              />
            </Seccion>
          )}

          {verStock && (
            <Seccion
              id="alerta-reposicion"
              titulo="Lista de reposición"
              accion={
                <Button
                  variant="contorno"
                  disabled={alertas.reposicion.length === 0}
                  onClick={() => window.print()}
                >
                  <Printer aria-hidden />
                  Imprimir lista
                </Button>
              }
            >
              <Tabla
                titulo="Lista de reposición"
                tarjetas
                columnas={[
                  {
                    clave: 'insumo',
                    titulo: 'Insumo',
                    celda: (r) => (
                      <>
                        <span className="font-medium">{r.nombre}</span>{' '}
                        <span className="text-muted-foreground">({r.codigo})</span>
                      </>
                    ),
                  },
                  {
                    clave: 'stock',
                    titulo: 'Stock',
                    numerica: true,
                    celda: (r) => `${formatearCantidad(r.stock_actual)} ${r.unidad}`,
                  },
                  {
                    clave: 'minimo',
                    titulo: 'Mínimo',
                    numerica: true,
                    celda: (r) => formatearCantidad(r.stock_minimo_actual),
                  },
                  {
                    clave: 'faltante',
                    titulo: 'A reponer',
                    numerica: true,
                    className: 'font-medium',
                    celda: (r) => formatearCantidad(r.faltante),
                  },
                  {
                    clave: 'estado',
                    titulo: 'Estado',
                    celda: (r) =>
                      r.estado === 'PEDIDO' ? (
                        <BadgeEstado estado="en_proceso" etiqueta="Pedido" />
                      ) : (
                        <BadgeEstado estado="pendiente" etiqueta="Por pedir" />
                      ),
                  },
                ]}
                filas={reposicion}
                claveFila={(r) => r.id}
                acciones={(r) =>
                  r.estado === 'PENDIENTE' && (
                    <Button
                      variant="contorno"
                      size="sm"
                      disabled={ocupado === r.id}
                      aria-label={`Marcar ${r.nombre} como pedido`}
                      onClick={() => void pedir(r.id, r.nombre)}
                    >
                      Marcar pedido
                    </Button>
                  )
                }
                vacio={sinAlertas('No hay insumos por reponer')}
              />
              {/* El papel lleva siempre la lista completa, sin la búsqueda de la pantalla. */}
              {alertas.reposicion.length > 0 && (
                <ListaReposicionImpresa filas={alertas.reposicion} />
              )}
            </Seccion>
          )}
        </>
      )}
    </section>
  )
}

function Seccion({
  id,
  titulo,
  accion,
  children,
}: {
  id: string
  titulo: string
  accion?: ReactNode
  children: ReactNode
}) {
  return (
    <section aria-labelledby={id} className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={id} className="text-lg font-semibold">
          {titulo}
        </h2>
        {accion}
      </div>
      {children}
    </section>
  )
}
