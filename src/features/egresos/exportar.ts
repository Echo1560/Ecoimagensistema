import type { HojaExcel } from '@/lib/excel'
import {
  ETIQUETA_CATEGORIA,
  ETIQUETA_FORMA_PAGO,
  type Egreso,
  type IngresoExtraordinario,
} from './api'

const estado = (anulado: string | null) => (anulado ? 'Anulado' : 'Vigente')

/** Hojas del Excel de egresos: lo que la pantalla muestra; el total suma solo los vigentes. */
export function hojasEgresos(
  egresos: Egreso[],
  ingresos: IngresoExtraordinario[] | null,
  encabezado: string[],
): HojaExcel<never>[] {
  const hojaEgresos: HojaExcel<Egreso> = {
    nombre: 'Egresos',
    encabezado,
    etiquetaTotales: 'Total vigentes',
    filas: egresos,
    columnas: [
      { titulo: 'Fecha de pago', tipo: 'fecha', valor: (g) => g.fecha_pago },
      {
        titulo: 'Categoría',
        tipo: 'texto',
        valor: (g) => ETIQUETA_CATEGORIA[g.categoria] ?? g.categoria,
      },
      { titulo: 'Concepto', tipo: 'texto', ancho: 36, valor: (g) => g.concepto },
      { titulo: 'Proveedor', tipo: 'texto', valor: (g) => g.proveedor?.nombre },
      { titulo: 'Comprobante', tipo: 'texto', valor: (g) => g.comprobante },
      { titulo: 'RUC', tipo: 'texto', valor: (g) => g.ruc },
      {
        titulo: 'Forma de pago',
        tipo: 'texto',
        valor: (g) => ETIQUETA_FORMA_PAGO[g.forma_pago] ?? g.forma_pago,
      },
      {
        titulo: 'Monto (USD)',
        tipo: 'moneda',
        valor: (g) => g.monto,
        total: true,
        sumaEn: (g) => !g.anulado_at,
      },
      { titulo: 'Estado', tipo: 'texto', valor: (g) => estado(g.anulado_at) },
      { titulo: 'Motivo de anulación', tipo: 'texto', ancho: 36, valor: (g) => g.motivo_anulacion },
    ],
  }
  const hojas: HojaExcel<never>[] = [hojaEgresos as unknown as HojaExcel<never>]
  if (ingresos) {
    const hojaIngresos: HojaExcel<IngresoExtraordinario> = {
      nombre: 'Ingresos extraordinarios',
      encabezado,
      etiquetaTotales: 'Total vigentes',
      filas: ingresos,
      columnas: [
        { titulo: 'Fecha', tipo: 'fecha', valor: (i) => i.fecha },
        { titulo: 'Concepto', tipo: 'texto', ancho: 36, valor: (i) => i.concepto },
        {
          titulo: 'Forma de pago',
          tipo: 'texto',
          valor: (i) => ETIQUETA_FORMA_PAGO[i.forma_pago] ?? i.forma_pago,
        },
        { titulo: 'Referencia', tipo: 'texto', valor: (i) => i.referencia },
        {
          titulo: 'Monto (USD)',
          tipo: 'moneda',
          valor: (i) => i.monto,
          total: true,
          sumaEn: (i) => !i.anulado_at,
        },
        { titulo: 'Estado', tipo: 'texto', valor: (i) => estado(i.anulado_at) },
        {
          titulo: 'Motivo de anulación',
          tipo: 'texto',
          ancho: 36,
          valor: (i) => i.motivo_anulacion,
        },
      ],
    }
    hojas.push(hojaIngresos as unknown as HojaExcel<never>)
  }
  return hojas
}
