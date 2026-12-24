import { useSearchParams } from 'react-router-dom'
import { Printer } from 'lucide-react'
import { BotonExportarExcel } from '@/components/BotonExportarExcel'
import { AvisoReintentar } from '@/components/ui/aviso'
import { Button } from '@/components/ui/button'
import { CabeceraPagina } from '@/components/ui/cabecera-pagina'
import { EstadoCarga } from '@/components/ui/estado-carga'
import { FiltroPeriodo } from '@/features/panel/FiltroPeriodo'
import { useDatosDePeriodo, usePeriodo } from '@/features/panel/periodo'
import { formatearUSD } from '@/lib/dinero'
import { ETIQUETA_CATEGORIA } from '@/features/egresos/api'
import { cargarCostoConsumo, cargarEstadoResultados } from './api'
import { hojasEstadoResultados } from './exportar'

const CATEGORIAS_EGRESO = [
  'GASTOS_FIJOS',
  'INSUMOS_REACTIVOS',
  'MANTENIMIENTO',
  'CAJA_CHICA',
] as const

const cargarReporte = async (desde: string, hasta: string) => {
  const [estado, costo] = await Promise.all([
    cargarEstadoResultados(desde, hasta),
    cargarCostoConsumo(desde, hasta),
  ])
  return { estado, costo }
}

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
  const [enlace] = useSearchParams()
  const periodo = usePeriodo(enlace)
  const { desde, hasta } = periodo
  const { datos, alDia, cargando, error, reintentar } = useDatosDePeriodo(cargarReporte, periodo)
  // Se imprime lo que se ve: nunca quedan cifras de un período con el título de otro.
  const reporte = alDia ? datos : null
  const estado = reporte?.estado
  const costo = reporte?.costo

  const titulo = `Ecoimagen Rocafuerte — Estado de resultados del ${desde} al ${hasta}`

  return (
    <div className="space-y-4">
      <CabeceraPagina
        titulo="Estado de resultados"
        className="print:hidden"
        acciones={
          <>
            <Button variant="contorno" disabled={!reporte} onClick={() => window.print()}>
              <Printer aria-hidden />
              Imprimir / exportar PDF
            </Button>
            <BotonExportarExcel
              reporte="ESTADO_RESULTADOS"
              archivo="estado_de_resultados"
              desde={desde}
              hasta={hasta}
              disabled={!reporte}
              obtenerHojas={() =>
                estado && costo ? hojasEstadoResultados(estado, costo, [titulo]) : []
              }
            />
          </>
        }
      />
      <FiltroPeriodo periodo={periodo} className="print:hidden" />
      {error && (
        <div className="print:hidden">
          <AvisoReintentar alReintentar={reintentar}>{error}</AvisoReintentar>
        </div>
      )}
      {cargando && <EstadoCarga filas={10} className="print:hidden" />}

      {estado && costo && (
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
            <div
              role="region"
              aria-label="Tabla de pérdidas y ganancias"
              tabIndex={0}
              className="overflow-x-auto rounded-lg border bg-surface print:overflow-visible"
            >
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
              <div
                role="region"
                aria-label="Tabla de costo de consumo"
                tabIndex={0}
                className="overflow-x-auto rounded-lg border bg-surface print:overflow-visible"
              >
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
