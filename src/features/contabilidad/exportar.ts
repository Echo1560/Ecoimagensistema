import type { HojaExcel } from '@/lib/excel'
import { ETIQUETA_CATEGORIA } from '@/features/egresos/api'
import type { CostoConsumo, EstadoResultados } from './api'

const CATEGORIAS = ['GASTOS_FIJOS', 'INSUMOS_REACTIVOS', 'MANTENIMIENTO', 'CAJA_CHICA'] as const

interface Linea {
  concepto: string
  monto: string | number | null
}

/**
 * Hojas del Excel del estado de resultados. Los totales y la utilidad son los
 * mismos valores que calcula la base de datos y muestra la pantalla (no se recalculan).
 */
export function hojasEstadoResultados(
  e: EstadoResultados,
  c: CostoConsumo,
  encabezado: string[],
): HojaExcel<never>[] {
  const lineas: Linea[] = [
    { concepto: 'INGRESOS', monto: null },
    { concepto: 'Cobros', monto: e.ingresos.cobros },
    { concepto: 'Devoluciones (−)', monto: e.ingresos.devoluciones },
    { concepto: 'Ingresos extraordinarios', monto: e.ingresos.extraordinarios },
    { concepto: 'Total ingresos', monto: e.ingresos.total },
    { concepto: 'EGRESOS POR CATEGORÍA', monto: null },
    ...CATEGORIAS.map((k) => ({ concepto: ETIQUETA_CATEGORIA[k] ?? k, monto: e.egresos[k] })),
    { concepto: 'Total egresos', monto: e.egresos.total },
    { concepto: 'Utilidad neta', monto: e.utilidad_neta },
  ]
  const pyg: HojaExcel<Linea> = {
    nombre: 'Pérdidas y ganancias',
    encabezado,
    filas: lineas,
    columnas: [
      { titulo: 'Concepto', tipo: 'texto', ancho: 36, valor: (l) => l.concepto },
      { titulo: 'Monto (USD)', tipo: 'moneda', valor: (l) => l.monto },
    ],
  }
  const consumo: HojaExcel<CostoConsumo['lineas'][number]> = {
    nombre: 'Costo de consumo',
    encabezado: [...encabezado, 'Informativo: no forma parte de la utilidad neta.'],
    filas: c.lineas,
    etiquetaTotales: 'Total',
    columnas: [
      { titulo: 'Código', tipo: 'texto', valor: (l) => l.codigo },
      { titulo: 'Insumo', tipo: 'texto', ancho: 36, valor: (l) => l.nombre },
      { titulo: 'Unidad', tipo: 'texto', valor: (l) => l.unidad },
      { titulo: 'Consumo', tipo: 'cantidad', valor: (l) => l.cantidad_consumo },
      { titulo: 'Merma', tipo: 'cantidad', valor: (l) => l.cantidad_merma },
      { titulo: 'Salida manual', tipo: 'cantidad', valor: (l) => l.cantidad_salida_manual },
      {
        titulo: 'Costo de consumo (USD)',
        tipo: 'moneda',
        valor: (l) => l.costo_consumo,
        total: true,
      },
      { titulo: 'Costo de merma (USD)', tipo: 'moneda', valor: (l) => l.costo_merma, total: true },
      {
        titulo: 'Costo de salida manual (USD)',
        tipo: 'moneda',
        valor: (l) => l.costo_salida_manual,
        total: true,
      },
      { titulo: 'Costo total (USD)', tipo: 'moneda', valor: (l) => l.costo_total, total: true },
      { titulo: 'Sin costo', tipo: 'texto', valor: (l) => (l.sin_costo ? 'Sí' : 'No') },
    ],
  }
  return [pyg as unknown as HojaExcel<never>, consumo as unknown as HojaExcel<never>]
}
