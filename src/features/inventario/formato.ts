export function formatearFecha(iso: string | null): string {
  if (!iso) return '—'
  const [a, m, d] = iso.slice(0, 10).split('-')
  return `${d}/${m}/${a}`
}

export function formatearCantidad(n: number | null): string {
  return new Intl.NumberFormat('es-EC', { maximumFractionDigits: 3 }).format(n ?? 0)
}
