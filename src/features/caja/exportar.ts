import type { HojaExcel } from '@/lib/excel'
import type { Cuadre, DatosCajaRango, MovimientoCaja } from './api'

const ETIQUETA_ESTADO = { ABIERTA: 'Abierta', CERRADA: 'Cerrada', REABIERTA: 'Reabierta' } as const
const ETIQUETA_MEDIO: Record<string, string> = {
  EFECTIVO: 'Efectivo',
  TRANSFERENCIA: 'Transferencia',
}

/** Hojas del Excel de caja: una fila por sesión (con su cuadre) y una por movimiento. */
export function hojasCaja(d: DatosCajaRango, encabezado: string[]): HojaExcel<never>[] {
  const sesiones: HojaExcel<Cuadre> = {
    nombre: 'Sesiones de caja',
    encabezado,
    etiquetaTotales: 'Totales',
    filas: d.cuadres,
    columnas: [
      { titulo: 'Jornada', tipo: 'fecha', valor: (c) => c.jornada },
      { titulo: 'Cajero', tipo: 'texto', ancho: 28, valor: (c) => c.cajero },
      { titulo: 'Estado', tipo: 'texto', valor: (c) => ETIQUETA_ESTADO[c.estado] },
      { titulo: 'Abierta', tipo: 'fechaHora', valor: (c) => c.abierta_at },
      { titulo: 'Cerrada', tipo: 'fechaHora', valor: (c) => c.cerrada_at },
      { titulo: 'Fondo inicial', tipo: 'moneda', valor: (c) => c.fondo_inicial, total: true },
      { titulo: 'Cobros en efectivo', tipo: 'moneda', valor: (c) => c.pagos_efectivo, total: true },
      {
        titulo: 'Cobros por transferencia',
        tipo: 'moneda',
        valor: (c) => c.pagos_transferencia,
        total: true,
      },
      {
        titulo: 'Devoluciones en efectivo',
        tipo: 'moneda',
        valor: (c) => c.devoluciones_efectivo,
        total: true,
      },
      {
        titulo: 'Devoluciones por transferencia',
        tipo: 'moneda',
        valor: (c) => c.devoluciones_transferencia,
        total: true,
      },
      {
        titulo: 'Egresos en efectivo',
        tipo: 'moneda',
        valor: (c) => c.egresos_efectivo,
        total: true,
      },
      {
        titulo: 'Ingresos en efectivo',
        tipo: 'moneda',
        valor: (c) => c.ingresos_efectivo,
        total: true,
      },
      {
        titulo: 'Efectivo esperado',
        tipo: 'moneda',
        valor: (c) => c.efectivo_esperado,
        total: true,
      },
    ],
  }
  const movimientos: HojaExcel<MovimientoCaja> = {
    nombre: 'Movimientos',
    encabezado: [
      ...encabezado,
      'Las devoluciones y los egresos restan. El total no incluye los anulados.',
    ],
    etiquetaTotales: 'Total vigentes',
    filas: d.movimientos,
    columnas: [
      { titulo: 'Fecha y hora', tipo: 'fechaHora', valor: (m) => m.fecha },
      { titulo: 'Jornada', tipo: 'fecha', valor: (m) => m.jornada },
      { titulo: 'Cajero', tipo: 'texto', ancho: 28, valor: (m) => m.cajero },
      { titulo: 'Tipo', tipo: 'texto', ancho: 22, valor: (m) => m.tipo },
      { titulo: 'Medio', tipo: 'texto', valor: (m) => ETIQUETA_MEDIO[m.medio] ?? m.medio },
      { titulo: 'Detalle', tipo: 'texto', ancho: 40, valor: (m) => m.detalle },
      {
        titulo: 'Monto (USD)',
        tipo: 'moneda',
        valor: (m) => m.monto,
        total: true,
        sumaEn: (m) => !m.anulado,
      },
      { titulo: 'Estado', tipo: 'texto', valor: (m) => (m.anulado ? 'Anulado' : 'Vigente') },
    ],
  }
  return [sesiones as unknown as HojaExcel<never>, movimientos as unknown as HojaExcel<never>]
}
