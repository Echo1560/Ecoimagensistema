import type { HojaExcel } from '@/lib/excel'
import { ETIQUETA_CATEGORIA, ETIQUETA_FORMA_PAGO } from '@/features/egresos/api'
import type { PanelNegocio } from './api'

const hoja = <T>(h: HojaExcel<T>) => h as unknown as HojaExcel<never>

/**
 * Hojas del Excel del panel del negocio: las mismas cifras que devuelve la RPC y
 * muestra la pantalla (no se recalculan). Los totales de cada tabla suman sus filas.
 */
export function hojasPanel(p: PanelNegocio, encabezado: string[]): HojaExcel<never>[] {
  const c = p.cifras
  const cifras: {
    cifra: string
    actual: string | number
    anterior: string | number
    dinero: boolean
  }[] = [
    { cifra: 'Ingresos cobrados', ...c.ingresos, dinero: true },
    { cifra: 'Egresos', ...c.egresos, dinero: true },
    { cifra: 'Utilidad', ...c.utilidad, dinero: true },
    { cifra: 'Ticket promedio', ...c.ticket_promedio, dinero: true },
    { cifra: 'Estudios atendidos', ...c.estudios, dinero: false },
    { cifra: 'Órdenes', ...c.ordenes, dinero: false },
  ]
  const enc = [...encabezado, `Comparado con ${p.anterior.desde} al ${p.anterior.hasta}`]
  const sinTotal = { encabezado: enc }
  return [
    hoja({
      nombre: 'Cifras clave',
      ...sinTotal,
      filas: cifras,
      columnas: [
        { titulo: 'Cifra', tipo: 'texto', ancho: 28, valor: (f) => f.cifra },
        { titulo: 'Periodo actual', tipo: 'texto', valor: (f) => String(f.actual) },
        { titulo: 'Periodo anterior', tipo: 'texto', valor: (f) => String(f.anterior) },
      ],
    }),
    hoja({
      nombre: 'Ingresos por área',
      ...sinTotal,
      etiquetaTotales: 'Total',
      filas: p.ingresos_por_area,
      columnas: [
        { titulo: 'Área', tipo: 'texto', ancho: 28, valor: (a) => a.nombre },
        { titulo: 'Monto (USD)', tipo: 'moneda', valor: (a) => a.monto, total: true },
        { titulo: 'Porcentaje', tipo: 'cantidad', valor: (a) => a.porcentaje },
      ],
    }),
    hoja({
      nombre: 'Tendencia',
      ...sinTotal,
      etiquetaTotales: 'Total',
      filas: p.tendencia.puntos,
      columnas: [
        { titulo: 'Desde', tipo: 'fecha', valor: (t) => t.fecha },
        { titulo: 'Hasta', tipo: 'fecha', valor: (t) => t.hasta },
        { titulo: 'Ingresos (USD)', tipo: 'moneda', valor: (t) => t.ingresos, total: true },
        { titulo: 'Estudios', tipo: 'cantidad', valor: (t) => t.estudios, total: true },
      ],
    }),
    hoja({
      nombre: 'Servicios más vendidos',
      ...sinTotal,
      etiquetaTotales: 'Total',
      filas: p.top_servicios.por_monto,
      columnas: [
        { titulo: 'Código', tipo: 'texto', valor: (s) => s.codigo },
        { titulo: 'Servicio', tipo: 'texto', ancho: 36, valor: (s) => s.nombre },
        { titulo: 'Área', tipo: 'texto', valor: (s) => s.area },
        { titulo: 'Cantidad', tipo: 'cantidad', valor: (s) => s.cantidad, total: true },
        { titulo: 'Monto (USD)', tipo: 'moneda', valor: (s) => s.monto, total: true },
      ],
    }),
    hoja({
      nombre: 'Formas de pago',
      ...sinTotal,
      etiquetaTotales: 'Total',
      filas: p.formas_pago,
      columnas: [
        {
          titulo: 'Forma de pago',
          tipo: 'texto',
          ancho: 24,
          valor: (f) => ETIQUETA_FORMA_PAGO[f.metodo] ?? f.metodo,
        },
        { titulo: 'Cobros (USD)', tipo: 'moneda', valor: (f) => f.cobros, total: true },
        { titulo: 'Devoluciones (USD)', tipo: 'moneda', valor: (f) => f.devoluciones, total: true },
        {
          titulo: 'Extraordinarios (USD)',
          tipo: 'moneda',
          valor: (f) => f.extraordinarios,
          total: true,
        },
        { titulo: 'Neto (USD)', tipo: 'moneda', valor: (f) => f.neto, total: true },
      ],
    }),
    hoja({
      nombre: 'Egresos por categoría',
      ...sinTotal,
      etiquetaTotales: 'Total',
      filas: p.egresos_por_categoria,
      columnas: [
        {
          titulo: 'Categoría',
          tipo: 'texto',
          ancho: 28,
          valor: (e) => ETIQUETA_CATEGORIA[e.categoria] ?? e.categoria,
        },
        { titulo: 'Cantidad', tipo: 'cantidad', valor: (e) => e.cantidad, total: true },
        { titulo: 'Monto (USD)', tipo: 'moneda', valor: (e) => e.monto, total: true },
      ],
    }),
    hoja({
      nombre: 'Control',
      ...sinTotal,
      filas: [
        { concepto: 'Descuentos', ...p.control.descuentos },
        { concepto: 'Anulaciones', ...p.control.anulaciones },
        { concepto: 'Devoluciones', ...p.control.devoluciones },
        { concepto: 'Pagos anulados', ...p.control.pagos_anulados },
      ],
      columnas: [
        { titulo: 'Concepto', tipo: 'texto', ancho: 24, valor: (f) => f.concepto },
        { titulo: 'Cantidad', tipo: 'cantidad', valor: (f) => f.cantidad },
        { titulo: 'Monto (USD)', tipo: 'moneda', valor: (f) => f.monto },
      ],
    }),
  ]
}
