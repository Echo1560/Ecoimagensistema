import type { HojaExcel } from '@/lib/excel'
import { ETIQUETA_TIPO_MOVIMIENTO, type Movimiento, type StockInsumo } from './api'

/** Existencias tal como las muestra la pantalla (con su búsqueda y filtro). */
export function hojaInventario(stock: StockInsumo[], encabezado: string[]): HojaExcel<never>[] {
  const hoja: HojaExcel<StockInsumo> = {
    nombre: 'Inventario',
    encabezado,
    filas: stock,
    columnas: [
      { titulo: 'Código', tipo: 'texto', valor: (i) => i.codigo },
      { titulo: 'Insumo', tipo: 'texto', ancho: 36, valor: (i) => i.nombre },
      { titulo: 'Categoría', tipo: 'texto', valor: (i) => i.categoria },
      { titulo: 'Área', tipo: 'texto', valor: (i) => i.area },
      { titulo: 'Unidad', tipo: 'texto', valor: (i) => i.unidad },
      { titulo: 'Stock total', tipo: 'cantidad', valor: (i) => i.stock_total },
      { titulo: 'Stock utilizable', tipo: 'cantidad', valor: (i) => i.stock_utilizable },
      { titulo: 'Stock mínimo', tipo: 'cantidad', valor: (i) => i.stock_minimo },
      { titulo: 'Bajo el mínimo', tipo: 'texto', valor: (i) => (i.bajo_minimo ? 'Sí' : 'No') },
      { titulo: 'Próxima caducidad', tipo: 'fecha', valor: (i) => i.proxima_caducidad },
    ],
  }
  return [hoja as unknown as HojaExcel<never>]
}

/** Kardex de un insumo (con el filtro de lote de la pantalla). Sin fila de totales: es un saldo corrido. */
export function hojaKardex(
  movimientos: Movimiento[],
  numeroDeLote: (id: number) => string,
  encabezado: string[],
): HojaExcel<never>[] {
  const hoja: HojaExcel<Movimiento> = {
    nombre: 'Kardex',
    encabezado,
    filas: movimientos,
    columnas: [
      { titulo: 'Fecha y hora', tipo: 'fechaHora', valor: (m) => m.created_at },
      { titulo: 'Tipo', tipo: 'texto', valor: (m) => ETIQUETA_TIPO_MOVIMIENTO[m.tipo] ?? m.tipo },
      { titulo: 'Lote', tipo: 'texto', valor: (m) => numeroDeLote(m.lote_id) },
      { titulo: 'Cantidad', tipo: 'cantidad', valor: (m) => m.cantidad },
      { titulo: 'Saldo del lote', tipo: 'cantidad', valor: (m) => m.saldo_lote },
      { titulo: 'Motivo', tipo: 'texto', ancho: 36, valor: (m) => m.motivo },
    ],
  }
  return [hoja as unknown as HojaExcel<never>]
}
