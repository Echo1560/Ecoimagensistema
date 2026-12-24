export { formatearFecha } from '@/lib/fechas'

export function formatearCantidad(n: number | null): string {
  return new Intl.NumberFormat('es-EC', { maximumFractionDigits: 3 }).format(n ?? 0)
}
