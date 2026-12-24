import type { HojaExcel } from '@/lib/excel'
import type { FilaReporteMedico } from './api'

/**
 * Hoja del Excel del reporte por médico: mismas columnas y filas que la pantalla.
 * Los ingresos se suman en centavos (igual que el total en pantalla).
 */
export function hojasReporteMedicos(
  filas: FilaReporteMedico[],
  encabezado: string[],
): HojaExcel<never>[] {
  const hoja: HojaExcel<FilaReporteMedico> = {
    nombre: 'Reporte por médico',
    encabezado,
    filas,
    etiquetaTotales: 'Total',
    columnas: [
      {
        titulo: 'Médico',
        tipo: 'texto',
        ancho: 32,
        valor: (f) => (f.medico_id === null ? 'Sin médico' : f.nombres),
      },
      { titulo: 'Institución', tipo: 'texto', ancho: 24, valor: (f) => f.institucion ?? '' },
      { titulo: 'Órdenes', tipo: 'cantidad', valor: (f) => f.ordenes, total: true },
      { titulo: 'Estudios', tipo: 'cantidad', valor: (f) => f.estudios, total: true },
      { titulo: 'Lab. (estudios)', tipo: 'cantidad', valor: (f) => f.estudios_lab },
      { titulo: 'Lab. (USD)', tipo: 'moneda', valor: (f) => f.ingresos_lab },
      { titulo: 'Eco. (estudios)', tipo: 'cantidad', valor: (f) => f.estudios_eco },
      { titulo: 'Eco. (USD)', tipo: 'moneda', valor: (f) => f.ingresos_eco },
      { titulo: 'Rx (estudios)', tipo: 'cantidad', valor: (f) => f.estudios_rx },
      { titulo: 'Rx (USD)', tipo: 'moneda', valor: (f) => f.ingresos_rx },
      { titulo: 'Dental (estudios)', tipo: 'cantidad', valor: (f) => f.estudios_den },
      { titulo: 'Dental (USD)', tipo: 'moneda', valor: (f) => f.ingresos_den },
      {
        titulo: 'Ingresos cobrados (USD)',
        tipo: 'moneda',
        valor: (f) => f.ingresos,
        total: true,
      },
    ],
  }
  return [hoja as unknown as HojaExcel<never>]
}
