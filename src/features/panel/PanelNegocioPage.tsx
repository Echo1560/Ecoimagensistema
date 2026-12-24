import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDown, ArrowUp, Minus } from 'lucide-react'
import { BotonExportarExcel } from '@/components/BotonExportarExcel'
import { AvisoReintentar } from '@/components/ui/aviso'
import { CabeceraPagina } from '@/components/ui/cabecera-pagina'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Skeleton } from '@/components/ui/skeleton'
import { Cifra } from '@/features/inicio/Cifra'
import { ETIQUETA_CATEGORIA, ETIQUETA_FORMA_PAGO } from '@/features/egresos/api'
import { formatearUSD } from '@/lib/dinero'
import { formatearFecha } from '@/lib/fechas'
import { cn } from '@/lib/utils'
import { cargarPanelNegocio, type Comparativo, type PanelNegocio } from './api'
import { hojasPanel } from './exportar'
import { FiltroPeriodo } from './FiltroPeriodo'
import {
  BarrasHorizontales,
  Bloque,
  Columnas,
  EsqueletoBarras,
  EsqueletoBloque,
  EsqueletoColumnas,
  TablaAlternativa,
} from './graficos'
import { rutaConPeriodo, useDatosDePeriodo, usePeriodo } from './periodo'

const pct = (n: number) =>
  `${new Intl.NumberFormat('es-EC', { maximumFractionDigits: 1 }).format(n)} %`
const num = (n: number) => new Intl.NumberFormat('es-EC').format(n)
const usd = (n: string | number) => formatearUSD(n)
/** `24/12` en los ejes; `12/2026` si los puntos son meses. */
const fechaEje = (f: string, mensual: boolean) => {
  const [a, m, d] = f.split('-')
  return mensual ? `${m}/${a}` : `${d}/${m}`
}

function Delta({
  c,
  usdValor,
  masEsMalo,
}: {
  c: Comparativo
  usdValor: boolean
  masEsMalo?: boolean
}) {
  const dif = Number(c.diferencia)
  const signo = dif > 0 ? '+' : ''
  const textoDif = usdValor ? `${signo}${usd(c.diferencia)}` : `${signo}${num(dif)}`
  const Icono = dif > 0 ? ArrowUp : dif < 0 ? ArrowDown : Minus
  const bueno = dif === 0 ? null : dif > 0 !== Boolean(masEsMalo)
  const color =
    bueno === null
      ? 'text-muted-foreground'
      : bueno
        ? 'text-estado-completado-fg'
        : 'text-estado-anulado-fg'
  return (
    <p className={`flex items-center gap-1 text-sm ${color}`}>
      <Icono aria-hidden className="size-4" />
      <span>
        {textoDif}
        {c.porcentaje !== null && ` (${signo}${pct(c.porcentaje)})`}
        <span className="text-muted-foreground"> vs. periodo anterior</span>
      </span>
    </p>
  )
}

function CifraClave({
  titulo,
  c,
  usdValor,
  masEsMalo,
}: {
  titulo: string
  /** Sin dato: esqueleto. */
  c?: Comparativo
  usdValor: boolean
  masEsMalo?: boolean
}) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">{titulo}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-1">
        {!c ? (
          <>
            <Skeleton data-testid="esqueleto" className="h-8 w-28 max-w-full" />
            <Skeleton className="h-4 w-40 max-w-full" />
          </>
        ) : (
          <>
            <div className="text-2xl font-semibold break-words">
              <Cifra valor={c.actual} usd={usdValor} />
            </div>
            <Delta c={c} usdValor={usdValor} masEsMalo={masEsMalo} />
          </>
        )}
      </CardContent>
    </Card>
  )
}

function Vacio({ texto }: { texto: string }) {
  return <p className="py-4 text-sm text-muted-foreground">{texto}</p>
}

function Dato({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b py-2 text-sm last:border-b-0">
      <dt className="text-muted-foreground">{etiqueta}</dt>
      <dd className="text-right font-medium tabular-nums">{children}</dd>
    </div>
  )
}

function Cuerpo({ p, verResultados }: { p: PanelNegocio; verResultados: string }) {
  const sinVentas = Number(p.cifras.ingresos.actual) === 0 && p.cifras.estudios.actual === 0
  const mensual = p.tendencia.granularidad === 'mes'
  const etiquetaPunto = (f: string) => fechaEje(f, mensual)
  const puntos = p.tendencia.puntos
  const ctl = p.control
  const inv = p.operacion.inventario
  const alertasInv =
    inv.lotes_vencidos + inv.lotes_por_vencer + inv.reposicion_pendiente + inv.faltantes
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {sinVentas && (
        <div className="lg:col-span-2">
          <EmptyState
            titulo="Sin ventas en este periodo"
            descripcion="Cuando se cobren órdenes en estas fechas, aquí verá los ingresos, las áreas y los servicios."
          />
        </div>
      )}

      <Bloque titulo="Ingresos por área" enlace={verResultados}>
        <BarrasHorizontales
          titulo="Ingresos por área"
          columnas={['Área', 'Monto']}
          filas={p.ingresos_por_area.map((a) => ({
            etiqueta: a.nombre,
            valor: Math.max(Number(a.monto), 0),
            texto: usd(a.monto),
            detalle: pct(a.porcentaje),
          }))}
        />
      </Bloque>

      <Bloque titulo={mensual ? 'Tendencia mensual' : 'Tendencia diaria'} enlace={verResultados}>
        {puntos.length === 0 ? (
          <Vacio texto="Sin datos en el periodo." />
        ) : (
          <div className="space-y-4">
            <div>
              <h3 className="text-sm font-medium text-muted-foreground">Ingresos</h3>
              <Columnas
                titulo="Ingresos en el periodo"
                columnas={['Fecha', 'Ingresos']}
                puntos={puntos.map((t) => ({
                  etiqueta: etiquetaPunto(t.fecha),
                  valor: Math.max(Number(t.ingresos), 0),
                  texto: usd(t.ingresos),
                }))}
              />
            </div>
            <div>
              <h3 className="text-sm font-medium text-muted-foreground">Estudios</h3>
              <Columnas
                titulo="Estudios en el periodo"
                columnas={['Fecha', 'Estudios']}
                puntos={puntos.map((t) => ({
                  etiqueta: etiquetaPunto(t.fecha),
                  valor: t.estudios,
                  texto: num(t.estudios),
                }))}
              />
            </div>
          </div>
        )}
      </Bloque>

      <Bloque titulo="Servicios más vendidos" enlace="/catalogo">
        {p.top_servicios.por_monto.length === 0 ? (
          <Vacio texto="Sin servicios vendidos en el periodo." />
        ) : (
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
            <div className="space-y-2">
              <h3 className="text-sm font-medium text-muted-foreground">Por monto</h3>
              <BarrasHorizontales
                titulo="Los 10 servicios con más ingresos"
                columnas={['Servicio', 'Monto']}
                filas={p.top_servicios.por_monto.map((s) => ({
                  etiqueta: s.nombre,
                  valor: Number(s.monto),
                  texto: usd(s.monto),
                  detalle: `${num(s.cantidad)} u.`,
                }))}
              />
            </div>
            <div className="space-y-2">
              <h3 className="text-sm font-medium text-muted-foreground">Por cantidad</h3>
              <BarrasHorizontales
                titulo="Los 10 servicios más pedidos"
                columnas={['Servicio', 'Cantidad']}
                filas={p.top_servicios.por_cantidad.map((s) => ({
                  etiqueta: s.nombre,
                  valor: s.cantidad,
                  texto: `${num(s.cantidad)} u.`,
                  detalle: usd(s.monto),
                }))}
              />
            </div>
          </div>
        )}
      </Bloque>

      <div className="space-y-4">
        <Bloque titulo="Formas de pago" enlace="/caja">
          {p.formas_pago.length === 0 ? (
            <Vacio texto="Sin cobros en el periodo." />
          ) : (
            <BarrasHorizontales
              titulo="Ingresos netos por forma de pago"
              columnas={['Forma de pago', 'Neto']}
              filas={p.formas_pago.map((f) => ({
                etiqueta: ETIQUETA_FORMA_PAGO[f.metodo] ?? f.metodo,
                valor: Math.max(Number(f.neto), 0),
                texto: usd(f.neto),
                detalle: pct(f.porcentaje),
              }))}
            />
          )}
        </Bloque>
        <Bloque titulo="Egresos por categoría" enlace="/egresos">
          {p.egresos_por_categoria.length === 0 ? (
            <Vacio texto="Sin egresos en el periodo." />
          ) : (
            <BarrasHorizontales
              titulo="Egresos por categoría"
              columnas={['Categoría', 'Monto']}
              filas={p.egresos_por_categoria.map((c) => ({
                etiqueta: ETIQUETA_CATEGORIA[c.categoria] ?? c.categoria,
                valor: Number(c.monto),
                texto: usd(c.monto),
                detalle: pct(c.porcentaje),
              }))}
            />
          )}
        </Bloque>
      </div>

      <Bloque titulo="Control" enlace="/caja">
        <dl>
          <Dato etiqueta="Descuentos dados">
            {usd(ctl.descuentos.monto)} · {num(ctl.descuentos.cantidad)}
          </Dato>
          <Dato etiqueta="Órdenes anuladas">
            {usd(ctl.anulaciones.monto)} · {num(ctl.anulaciones.cantidad)}
          </Dato>
          <Dato etiqueta="Devoluciones">
            {usd(ctl.devoluciones.monto)} · {num(ctl.devoluciones.cantidad)}
          </Dato>
          <Dato etiqueta="Pagos anulados">
            {usd(ctl.pagos_anulados.monto)} · {num(ctl.pagos_anulados.cantidad)}
          </Dato>
          <Dato etiqueta="Diferencia de arqueo">
            {usd(ctl.arqueos.neto)} · {num(ctl.arqueos.con_diferencia)} de{' '}
            {num(ctl.arqueos.cierres)} cierres
          </Dato>
          <Dato etiqueta="Cajas abiertas ahora">{num(ctl.cajas_abiertas.length)}</Dato>
        </dl>
        {ctl.arqueos.detalle.length > 0 && (
          <table className="mt-3 w-full text-sm">
            <caption className="pb-1 text-left font-medium">Cierres con diferencia</caption>
            <thead className="text-left text-muted-foreground">
              <tr>
                <th scope="col" className="py-1 font-normal">
                  Jornada
                </th>
                <th scope="col" className="py-1 font-normal">
                  Cajero
                </th>
                <th scope="col" className="py-1 text-right font-normal">
                  Diferencia
                </th>
              </tr>
            </thead>
            <tbody>
              {ctl.arqueos.detalle.map((d) => (
                <tr key={d.sesion_id} className="border-t">
                  <td className="py-1 whitespace-nowrap tabular-nums">
                    {formatearFecha(d.jornada)}
                  </td>
                  <td className="py-1">{d.cajero}</td>
                  <td className="py-1 text-right tabular-nums">{usd(d.diferencia)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {ctl.cajas_abiertas.length > 0 && (
          <ul className="mt-3 space-y-1 text-sm">
            {ctl.cajas_abiertas.map((c) => (
              <li key={c.sesion_id}>
                Caja de {c.cajero} ({formatearFecha(c.jornada)})
                {c.de_dias_anteriores && ' — de un día anterior'}
              </li>
            ))}
          </ul>
        )}
      </Bloque>

      <Bloque titulo="Pacientes" enlace="/recepcion" textoEnlace="Ir a recepción">
        {p.pacientes.atendidos === 0 ? (
          <Vacio texto="Sin pacientes atendidos en el periodo." />
        ) : (
          <>
            <BarrasHorizontales
              titulo="Pacientes nuevos y recurrentes"
              columnas={['Tipo', 'Pacientes']}
              filas={[
                {
                  etiqueta: 'Nuevos',
                  valor: p.pacientes.nuevos,
                  texto: num(p.pacientes.nuevos),
                },
                {
                  etiqueta: 'Recurrentes',
                  valor: p.pacientes.recurrentes,
                  texto: num(p.pacientes.recurrentes),
                },
              ]}
            />
            <p className="mt-2 text-sm text-muted-foreground">
              {num(p.pacientes.atendidos)} pacientes atendidos
            </p>
          </>
        )}
      </Bloque>

      <Bloque titulo="Operación: estudios por área" enlace="/bandeja">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground">
              <tr>
                <th scope="col" className="py-1 font-normal">
                  Área
                </th>
                <th scope="col" className="py-1 text-right font-normal">
                  Pendientes
                </th>
                <th scope="col" className="py-1 text-right font-normal">
                  Por validar
                </th>
                <th scope="col" className="py-1 text-right font-normal">
                  Listos
                </th>
                <th scope="col" className="py-1 text-right font-normal">
                  Atrasados
                </th>
              </tr>
            </thead>
            <tbody>
              {p.operacion.estudios_por_area.map((a) => (
                <tr key={a.area} className="border-t">
                  <th scope="row" className="py-1 text-left font-medium">
                    {a.nombre}
                  </th>
                  <td className="py-1 text-right tabular-nums">
                    {num(a.pendientes + a.en_proceso)}
                  </td>
                  <td className="py-1 text-right tabular-nums">{num(a.por_validar)}</td>
                  <td className="py-1 text-right tabular-nums">{num(a.listos_entrega)}</td>
                  <td
                    className={`py-1 text-right tabular-nums ${a.atrasados > 0 ? 'font-semibold text-estado-anulado-fg' : ''}`}
                  >
                    {num(a.atrasados)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Bloque>

      <Bloque titulo="Operación: alertas de inventario" enlace="/alertas">
        {alertasInv === 0 ? (
          <Vacio texto="Sin alertas de inventario." />
        ) : (
          <dl>
            <Dato etiqueta="Lotes vencidos">{num(inv.lotes_vencidos)}</Dato>
            <Dato etiqueta="Lotes por vencer">{num(inv.lotes_por_vencer)}</Dato>
            <Dato etiqueta="Reposición pendiente">{num(inv.reposicion_pendiente)}</Dato>
            <Dato etiqueta="Insumos bajo mínimo">{num(inv.bajo_minimo)}</Dato>
            <Dato etiqueta="Faltantes de consumo">{num(inv.faltantes)}</Dato>
          </dl>
        )}
      </Bloque>

      <TablaAlternativa
        titulo="Cifras clave y periodo anterior"
        columnas={['Cifra', 'Actual', 'Anterior', 'Diferencia']}
        filas={[
          [
            'Ingresos',
            usd(p.cifras.ingresos.actual),
            usd(p.cifras.ingresos.anterior),
            usd(p.cifras.ingresos.diferencia),
          ],
          [
            'Egresos',
            usd(p.cifras.egresos.actual),
            usd(p.cifras.egresos.anterior),
            usd(p.cifras.egresos.diferencia),
          ],
          [
            'Utilidad',
            usd(p.cifras.utilidad.actual),
            usd(p.cifras.utilidad.anterior),
            usd(p.cifras.utilidad.diferencia),
          ],
        ]}
      />
    </div>
  )
}

/** Con la forma de lo que va a salir: barras, columnas y tabla. */
function EsqueletoCuerpo() {
  return (
    <div role="status" className="grid animate-aparecer-tarde gap-4 lg:grid-cols-2">
      <span className="sr-only">Cargando el panel…</span>
      <EsqueletoBloque>
        <EsqueletoBarras />
      </EsqueletoBloque>
      <EsqueletoBloque>
        <EsqueletoColumnas />
        <EsqueletoColumnas />
      </EsqueletoBloque>
      <EsqueletoBloque>
        <EsqueletoBarras />
      </EsqueletoBloque>
      <EsqueletoBloque>
        <EsqueletoBarras filas={3} />
      </EsqueletoBloque>
    </div>
  )
}

/**
 * Contenido del panel: cabecera, período, cifras y bloques. En Inicio del Dueño es una sección;
 * en /panel es la página (`titulo` de nivel 1).
 */
export function PanelNegocioContenido({ enInicio = false }: { enInicio?: boolean }) {
  const periodo = usePeriodo()
  const { desde, hasta } = periodo
  const {
    datos: panel,
    alDia,
    cargando,
    error,
    reintentar,
  } = useDatosDePeriodo(cargarPanelNegocio, periodo)
  const c = panel?.cifras
  const verResultados = rutaConPeriodo('/estado-resultados', periodo)
  const exportar = (
    <BotonExportarExcel
      reporte="PANEL"
      archivo="panel_del_negocio"
      desde={desde}
      hasta={hasta}
      disabled={!alDia}
      obtenerHojas={() =>
        panel
          ? hojasPanel(panel, [
              'Ecoimagen Rocafuerte — Panel del negocio',
              `Del ${desde} al ${hasta}`,
            ])
          : []
      }
    />
  )
  return (
    <section aria-labelledby={enInicio ? 'panel-inicio' : undefined} className="space-y-4">
      {enInicio ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="panel-inicio" className="text-lg font-semibold">
            Panel del negocio
          </h2>
          {exportar}
        </div>
      ) : (
        <CabeceraPagina titulo="Panel del negocio" acciones={exportar} />
      )}
      <FiltroPeriodo periodo={periodo} anterior={alDia ? panel?.anterior : undefined} />
      {error && (
        <AvisoReintentar alReintentar={reintentar}>
          No se pudo cargar el panel: {error}
        </AvisoReintentar>
      )}

      {periodo.valido && !error && (
        // Mientras llega el nuevo período, las cifras anteriores siguen a la vista, atenuadas.
        <div
          className={cn(
            'space-y-4 transition-opacity duration-rapido ease-estandar',
            panel && cargando && 'opacity-60',
          )}
          aria-busy={cargando}
        >
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5" aria-live="polite">
            <CifraClave titulo="Ingresos cobrados" c={c?.ingresos} usdValor />
            <CifraClave titulo="Egresos" c={c?.egresos} usdValor masEsMalo />
            <CifraClave titulo="Utilidad" c={c?.utilidad} usdValor />
            <CifraClave titulo="Estudios atendidos" c={c?.estudios} usdValor={false} />
            <CifraClave titulo="Ticket promedio por orden" c={c?.ticket_promedio} usdValor />
          </div>
          {panel ? <Cuerpo p={panel} verResultados={verResultados} /> : <EsqueletoCuerpo />}
        </div>
      )}
      {panel && (
        <p className="text-xs text-muted-foreground">
          Las cifras de ingresos, egresos y utilidad coinciden con el{' '}
          <Link to={verResultados} className="underline">
            estado de resultados
          </Link>{' '}
          del mismo periodo.
        </p>
      )}
    </section>
  )
}

export function PanelNegocioPage() {
  return <PanelNegocioContenido />
}
