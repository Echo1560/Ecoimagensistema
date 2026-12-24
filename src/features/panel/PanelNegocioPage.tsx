import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDown, ArrowUp, Minus } from 'lucide-react'
import { BotonExportarExcel } from '@/components/BotonExportarExcel'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Skeleton } from '@/components/ui/skeleton'
import { Cifra } from '@/features/inicio/Cifra'
import { ETIQUETA_CATEGORIA, ETIQUETA_FORMA_PAGO } from '@/features/egresos/api'
import { formatearUSD } from '@/lib/dinero'
import { mensajeDeError } from '@/lib/errores'
import {
  cargarPanelNegocio,
  hoyEcuador,
  rangoPanel,
  type Comparativo,
  type PanelNegocio,
  type PeriodoPanel,
} from './api'
import { hojasPanel } from './exportar'
import { BarrasHorizontales, Bloque, Columnas, TablaAlternativa } from './graficos'

const PERIODOS: { valor: PeriodoPanel; etiqueta: string }[] = [
  { valor: 'HOY', etiqueta: 'Hoy' },
  { valor: 'SEMANA', etiqueta: 'Semana' },
  { valor: 'MES', etiqueta: 'Mes' },
  { valor: 'ANIO', etiqueta: 'Año' },
  { valor: 'RANGO', etiqueta: 'Rango libre' },
]
const CLASE_CAMPO = 'rounded border px-3 py-2'

const pct = (n: number) =>
  `${new Intl.NumberFormat('es-EC', { maximumFractionDigits: 1 }).format(n)} %`
const num = (n: number) => new Intl.NumberFormat('es-EC').format(n)
const usd = (n: string | number) => formatearUSD(n)
const fechaCorta = (f: string) => f.split('-').reverse().slice(0, 2).join('/')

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
  cargando,
}: {
  titulo: string
  c?: Comparativo
  usdValor: boolean
  masEsMalo?: boolean
  cargando: boolean
}) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">{titulo}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-1">
        {cargando || !c ? (
          <>
            <Skeleton data-testid="esqueleto" className="h-9 w-28" />
            <Skeleton className="h-4 w-40" />
          </>
        ) : (
          <>
            <div className="break-words text-3xl font-semibold">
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

function Cuerpo({ p }: { p: PanelNegocio }) {
  const sinVentas = Number(p.cifras.ingresos.actual) === 0 && p.cifras.estudios.actual === 0
  const mensual = p.tendencia.granularidad === 'mes'
  const etiquetaPunto = (f: string) => (mensual ? f.slice(0, 7) : fechaCorta(f))
  const puntos = p.tendencia.puntos
  const ctl = p.control
  const inv = p.operacion.inventario
  const alertasInv =
    inv.lotes_vencidos + inv.lotes_por_vencer + inv.reposicion_pendiente + inv.faltantes
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {sinVentas && (
        <div className="lg:col-span-2">
          <EmptyState
            titulo="Sin ventas en este periodo"
            descripcion="Cuando se cobren órdenes en estas fechas, aquí verá los ingresos, las áreas y los servicios."
          />
        </div>
      )}

      <Bloque titulo="Ingresos por área" enlace="/estado-resultados">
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

      <Bloque
        titulo={mensual ? 'Tendencia mensual' : 'Tendencia diaria'}
        enlace="/estado-resultados"
      >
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
          <div className="grid gap-6 sm:grid-cols-2">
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
                  <td className="py-1">{d.jornada}</td>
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
                Caja de {c.cajero} ({c.jornada}){c.de_dias_anteriores && ' — de un día anterior'}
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

function EsqueletoCuerpo() {
  return (
    <div className="grid gap-4 lg:grid-cols-2" aria-hidden>
      {[0, 1, 2, 3].map((i) => (
        <Skeleton key={i} className="h-56 w-full" />
      ))}
    </div>
  )
}

/** Contenido del panel (selector de periodo, cifras y bloques). Lo usan Inicio del dueño y /panel. */
export function PanelNegocioContenido() {
  const [periodo, setPeriodo] = useState<PeriodoPanel>('MES')
  const [desdeLibre, setDesdeLibre] = useState(hoyEcuador())
  const [hastaLibre, setHastaLibre] = useState(hoyEcuador())
  const [panel, setPanel] = useState<PanelNegocio | null>(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')

  const [desde, hasta] =
    periodo === 'RANGO' ? [desdeLibre, hastaLibre] : rangoPanel(periodo, hoyEcuador())
  const rangoValido = desde !== '' && hasta !== '' && desde <= hasta

  useEffect(() => {
    if (!rangoValido) return
    let vigente = true
    // eslint-disable-next-line react-hooks/set-state-in-effect -- indicador de carga
    setCargando(true)
    cargarPanelNegocio(desde, hasta)
      .then((d) => {
        if (!vigente) return
        setPanel(d)
        setError('')
      })
      .catch((e: unknown) => {
        if (vigente) {
          setPanel(null)
          setError(mensajeDeError(e))
        }
      })
      .finally(() => {
        if (vigente) setCargando(false)
      })
    return () => {
      vigente = false
    }
  }, [desde, hasta, rangoValido])

  const c = panel?.cifras
  const esperando = cargando && !panel
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <div role="group" aria-label="Periodo" className="flex flex-wrap gap-1">
          {PERIODOS.map((p) => (
            <button
              key={p.valor}
              type="button"
              aria-pressed={periodo === p.valor}
              onClick={() => setPeriodo(p.valor)}
              className="rounded-md border px-3 py-2 text-sm font-medium transition-colors duration-150 hover:bg-accent aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground"
            >
              {p.etiqueta}
            </button>
          ))}
        </div>
        {periodo === 'RANGO' && (
          <>
            <label className="space-y-1 text-sm font-medium">
              Desde
              <input
                type="date"
                className={`${CLASE_CAMPO} block`}
                value={desdeLibre}
                onChange={(e) => setDesdeLibre(e.target.value)}
              />
            </label>
            <label className="space-y-1 text-sm font-medium">
              Hasta
              <input
                type="date"
                className={`${CLASE_CAMPO} block`}
                value={hastaLibre}
                onChange={(e) => setHastaLibre(e.target.value)}
              />
            </label>
          </>
        )}
        <p className="text-sm text-muted-foreground">
          {desde} al {hasta}
          {panel && ` · comparado con ${panel.anterior.desde} al ${panel.anterior.hasta}`}
        </p>
        <BotonExportarExcel
          reporte="PANEL"
          archivo="panel_del_negocio"
          desde={desde}
          hasta={hasta}
          disabled={!panel || cargando || !rangoValido}
          obtenerHojas={() =>
            panel
              ? hojasPanel(panel, [
                  'Ecoimagen Rocafuerte — Panel del negocio',
                  `Del ${desde} al ${hasta}`,
                ])
              : []
          }
        />
      </div>

      {!rangoValido && (
        <p role="alert" className="text-sm text-error-fg">
          La fecha final debe ser igual o posterior a la inicial.
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="rounded-md border border-error-fg/40 bg-error p-3 text-sm text-error-fg"
        >
          No se pudo cargar el panel: {error}
        </p>
      )}

      <div
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3"
        aria-busy={cargando}
        aria-live="polite"
      >
        <CifraClave titulo="Ingresos cobrados" c={c?.ingresos} usdValor cargando={esperando} />
        <CifraClave titulo="Egresos" c={c?.egresos} usdValor masEsMalo cargando={esperando} />
        <CifraClave titulo="Utilidad" c={c?.utilidad} usdValor cargando={esperando} />
        <CifraClave
          titulo="Estudios atendidos"
          c={c?.estudios}
          usdValor={false}
          cargando={esperando}
        />
        <CifraClave
          titulo="Ticket promedio por orden"
          c={c?.ticket_promedio}
          usdValor
          cargando={esperando}
        />
      </div>

      {esperando ? <EsqueletoCuerpo /> : panel && <Cuerpo p={panel} />}
      {panel && (
        <p className="text-xs text-muted-foreground">
          Las cifras de ingresos, egresos y utilidad coinciden con el{' '}
          <Link to="/estado-resultados" className="underline">
            estado de resultados
          </Link>{' '}
          del mismo periodo.
        </p>
      )}
    </div>
  )
}

export function PanelNegocioPage() {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">Panel del negocio</h1>
      <PanelNegocioContenido />
    </div>
  )
}
