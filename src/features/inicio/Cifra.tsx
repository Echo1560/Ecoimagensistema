import { useEffect, useState } from 'react'
import { formatearUSD } from '@/lib/dinero'

const DURACION_MS = 400

function sinMovimiento(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

/** Valor que sube de 0 hasta `destino`; con reduced motion (o sin rAF) aparece de una vez. */
function useContador(destino: number): number {
  const [valor, setValor] = useState(0)
  const quieto = sinMovimiento() || typeof requestAnimationFrame !== 'function'
  useEffect(() => {
    if (quieto) return
    let marco = 0
    const inicio = performance.now()
    const paso = (t: number) => {
      const p = Math.min(1, (t - inicio) / DURACION_MS)
      setValor(destino * (1 - Math.pow(1 - p, 3)))
      if (p < 1) marco = requestAnimationFrame(paso)
    }
    marco = requestAnimationFrame(paso)
    return () => cancelAnimationFrame(marco)
  }, [destino, quieto])
  return quieto ? destino : valor
}

/**
 * Cifra grande que cuenta hasta su valor. El valor final va en un texto solo para lectores y el
 * conteo es solo visual: los lectores de pantalla leen siempre el valor final.
 */
export function Cifra({ valor, usd = false }: { valor: number | string; usd?: boolean }) {
  const destino = Number(valor)
  const actual = useContador(destino)
  const final = usd ? formatearUSD(valor) : String(Math.round(destino))
  const visible =
    actual === destino ? final : usd ? formatearUSD(actual.toFixed(2)) : String(Math.round(actual))
  return (
    <span className="tabular-nums">
      <span aria-hidden>{visible}</span>
      <span className="sr-only">{final}</span>
    </span>
  )
}
