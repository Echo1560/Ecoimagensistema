import { useEffect, useState } from 'react'
import { BotonExportarExcel } from '@/components/BotonExportarExcel'
import { formatearUSD } from '@/lib/dinero'
import { mensajeDeError } from '@/lib/errores'
import { ETIQUETA_CATEGORIA } from '@/features/egresos/api'
import {
  cargarCostoConsumo,
  cargarEstadoResultados,
  hoyEcuador,
  rangoDePeriodo,
  type CostoConsumo,
  type EstadoResultados,
  type Periodo,
} from './api'
import { hojasEstadoResultados } from './exportar'

const PERIODOS: { valor: Periodo; etiqueta: string }[] = [
  { valor: 'DIA', etiqueta: 'Día' },
  { valor: 'SEMANA', etiqueta: 'Semana' },
  { valor: 'MES', etiqueta: 'Mes' },
  { valor: 'RANGO', etiqueta: 'Personalizado' },
]
const CATEGORIAS_EGRESO = [
  'GASTOS_FIJOS',
  'INSUMOS_REACTIVOS',
  'MANTENIMIENTO',
  'CAJA_CHICA',
] as const
const CLASE_CAMPO = 'rounded border px-3 py-2'

function Fila({
  etiqueta,
  monto,
  fuerte,
}: {
  etiqueta: string
  monto: string | number
  fuerte?: boolean
}) {
  return (
    <tr className={fuerte ? 'border-t font-semibold' : ''}>
      <td className="p-2">{etiqueta}</td>
      <td className="p-2 text-right tabular-nums">{formatearUSD(monto)}</td>
    </tr>
  )
}

/** Estado de resultados en base a caja y costo de consumo (Admin, RF-25). */
export function EstadoResultadosPage() {
  const [periodo, setPeriodo] = useState<Periodo>('MES')
  const [desdeLibre, setDesdeLibre] = useState(hoyEcuador())
  const [hastaLibre, setHastaLibre] = useState(hoyEcuador())
  const [estado, setEstado] = useState<EstadoResultados | null>(null)
  const [costo, setCosto] = useState<CostoConsumo | null>(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')

  const [desde, hasta] =
    periodo === 'RANGO' ? [desdeLibre, hastaLibre] : rangoDePeriodo(periodo, hoyEcuador())
  const rangoValido = desde !== '' && hasta !== '' && desde <= hasta

  useEffect(() => {
    if (!rangoValido) return
    let vigente = true
    // eslint-disable-next-line react-hooks/set-state-in-effect -- indicador de carga
    setCargando(true)
    setEstado(null)
    setCosto(null)
    Promise.all([cargarEstadoResultados(desde, hasta), cargarCostoConsumo(desde, hasta)])
      .then(([e, c]) => {
        if (!vigente) return
        setEstado(e)
        setCosto(c)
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
  }, [desde, hasta, rangoValido])

  const titulo = `Ecoimagen Rocafuerte — Estado de resultados del ${desde} al ${hasta}`

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold print:hidden">Estado de resultados</h1>

      <div className="flex flex-wrap items-end gap-3 print:hidden">
        <label className="space-y-1 text-sm font-medium">
          Período
          <select
            className={`${CLASE_CAMPO} block`}
            value={periodo}
            onChange={(e) => setPeriodo(e.target.value as Periodo)}
          >
            {PERIODOS.map((p) => (
              <option key={p.valor} value={p.valor}>
                {p.etiqueta}
              </option>
            ))}
          </select>
        </label>
        {periodo === 'RANGO' ? (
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
        ) : (
          <p className="text-sm text-muted-foreground">
            {desde === hasta ? desde : `${desde} al ${hasta}`}
          </p>
        )}
        <button
          type="button"
          onClick={() => window.print()}
          disabled={cargando || !estado || !rangoValido}
          className="rounded border px-3 py-2 text-sm font-medium disabled:opacity-50"
        >
          Imprimir / exportar PDF
        </button>
        <BotonExportarExcel
          reporte="ESTADO_RESULTADOS"
          archivo="estado_de_resultados"
          desde={desde}
          hasta={hasta}
          disabled={cargando || !estado || !costo || !rangoValido}
          obtenerHojas={() =>
            estado && costo ? hojasEstadoResultados(estado, costo, [titulo]) : []
          }
        />
      </div>

      {!rangoValido && (
        <p role="alert" className="text-sm text-destructive print:hidden">
          La fecha «Desde» no puede ser posterior a «Hasta».
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive print:hidden">
          {error}
        </p>
      )}
      {cargando && rangoValido && <p className="text-sm text-muted-foreground">Cargando…</p>}

      {estado && costo && rangoValido && (
        <div
          role="region"
          aria-label="Estado de resultados imprimible"
          className="informe-a4 a-imprimir space-y-6"
        >
          <p className="hidden text-lg font-semibold print:block">{titulo}</p>

          <section aria-labelledby="er-pyg" className="space-y-2">
            <h2 id="er-pyg" className="text-lg font-semibold">
              Pérdidas y ganancias (base caja)
            </h2>
            <div className="overflow-x-auto rounded-lg border bg-surface print:overflow-visible">
              <table className="w-full text-left text-sm">
                <tbody>
                  <tr className="bg-muted font-semibold">
                    <td className="p-2" colSpan={2}>
                      Ingresos
                    </td>
                  </tr>
                  <Fila etiqueta="Cobros" monto={estado.ingresos.cobros} />
                  <Fila etiqueta="Devoluciones (−)" monto={estado.ingresos.devoluciones} />
                  <Fila
                    etiqueta="Ingresos extraordinarios"
                    monto={estado.ingresos.extraordinarios}
                  />
                  <Fila etiqueta="Total ingresos" monto={estado.ingresos.total} fuerte />
                  <tr className="bg-muted font-semibold">
                    <td className="p-2" colSpan={2}>
                      Egresos por categoría
                    </td>
                  </tr>
                  {CATEGORIAS_EGRESO.map((c) => (
                    <Fila key={c} etiqueta={ETIQUETA_CATEGORIA[c] ?? c} monto={estado.egresos[c]} />
                  ))}
                  <Fila etiqueta="Total egresos" monto={estado.egresos.total} fuerte />
                  <Fila etiqueta="Utilidad neta" monto={estado.utilidad_neta} fuerte />
                </tbody>
              </table>
            </div>
          </section>

          <section aria-labelledby="er-costo" className="space-y-2 print:break-before-page">
            <h2 id="er-costo" className="text-lg font-semibold">
              Costo de consumo de insumos (informativo)
            </h2>
            <p className="text-sm text-muted-foreground">
              No forma parte de la utilidad neta: el inventario se registra como egreso al
              comprarlo.
            </p>
            {costo.lineas.length === 0 ? (
              <p className="text-sm text-muted-foreground">Sin consumo de insumos en el período.</p>
            ) : (
              <div className="overflow-x-auto rounded-lg border bg-surface print:overflow-visible">
                <table className="w-full text-left text-sm">
                  <thead className="border-b bg-muted">
                    <tr>
                      <th className="p-2">Insumo</th>
                      <th className="p-2 text-right">Consumo</th>
                      <th className="p-2 text-right">Merma</th>
                      <th className="p-2 text-right">Salida manual</th>
                      <th className="p-2 text-right">Costo total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {costo.lineas.map((l) => (
                      <tr key={l.insumo_id} className="border-b">
                        <td className="p-2">
                          {l.nombre} ({l.unidad})
                          {l.sin_costo && (
                            <span className="ml-1 text-estado-validar-fg">· sin costo</span>
                          )}
                        </td>
                        <td className="p-2 text-right tabular-nums">{l.cantidad_consumo}</td>
                        <td className="p-2 text-right tabular-nums">{l.cantidad_merma}</td>
                        <td className="p-2 text-right tabular-nums">{l.cantidad_salida_manual}</td>
                        <td className="p-2 text-right tabular-nums">
                          {formatearUSD(l.costo_total)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="font-semibold">
                      <td className="p-2" colSpan={4}>
                        Total costo de consumo
                      </td>
                      <td className="p-2 text-right tabular-nums">
                        {formatearUSD(costo.costo_total)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
            {costo.insumos_sin_costo > 0 && (
              <p className="text-sm text-estado-validar-fg">
                {costo.insumos_sin_costo} insumo(s) sin costo registrado: se cuentan en 0.
              </p>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
