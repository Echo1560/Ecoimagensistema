import { fechaCorta, type PuntoPrevio } from '@/features/estudios/resultados'

const ANCHO = 160
const ALTO = 40
const MARGEN = 4

/**
 * Mini-gráfica de los últimos valores de un parámetro (el más antiguo a la izquierda).
 * Es un SVG con texto alternativo que lista los valores; usa `currentColor` y los
 * colores del tema, así se lee en claro y en noche.
 */
export function MiniGrafica({
  nombre,
  unidad,
  puntos,
}: {
  nombre: string
  unidad: string | null
  puntos: PuntoPrevio[]
}) {
  const orden = [...puntos]
    .filter((p) => p.valor_numerico !== null && Number.isFinite(Number(p.valor_numerico)))
    .sort((a, b) => a.validado_at.localeCompare(b.validado_at))
  if (orden.length < 2) return null
  const valores = orden.map((p) => Number(p.valor_numerico))
  const min = Math.min(...valores)
  const max = Math.max(...valores)
  const rango = max - min || 1
  const x = (i: number) => MARGEN + (i * (ANCHO - 2 * MARGEN)) / (orden.length - 1)
  const y = (v: number) => ALTO - MARGEN - ((v - min) * (ALTO - 2 * MARGEN)) / rango
  const linea = valores.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')
  const resumen = orden.map((p) => `${p.valor} el ${fechaCorta(p.validado_at)}`).join('; ')
  return (
    <svg
      role="img"
      aria-label={`Tendencia de ${nombre}: ${resumen}`}
      viewBox={`0 0 ${ANCHO} ${ALTO}`}
      width={ANCHO}
      height={ALTO}
      className="text-primary"
    >
      <polyline points={linea} fill="none" stroke="currentColor" strokeWidth="2" />
      {orden.map((pt, i) => (
        <circle
          key={pt.estudio_id}
          cx={x(i)}
          cy={y(valores[i] ?? 0)}
          r={i === valores.length - 1 ? 3.5 : 2.5}
          fill="currentColor"
        >
          <title>{`${pt.valor}${unidad ? ` ${unidad}` : ''} · ${fechaCorta(pt.validado_at)}`}</title>
        </circle>
      ))}
    </svg>
  )
}
