import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'

/** Tarjeta de un bloque del panel: título, enlace a su pantalla y contenido. */
export function Bloque({
  titulo,
  enlace,
  textoEnlace,
  children,
  className,
}: {
  titulo: string
  enlace?: string
  textoEnlace?: string
  children: ReactNode
  className?: string
}) {
  return (
    <Card className={className}>
      <CardHeader className="flex-row items-center justify-between gap-2 pb-2">
        <CardTitle className="text-base">{titulo}</CardTitle>
        {enlace && (
          <Link
            to={enlace}
            className="inline-flex items-center gap-1 rounded text-sm text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
          >
            {textoEnlace ?? 'Ver detalle'}
            <ArrowRight aria-hidden className="size-3.5" />
            <span className="sr-only">de {titulo}</span>
          </Link>
        )}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  )
}

export interface FilaGrafico {
  etiqueta: string
  /** Valor que dimensiona la barra (solo escala visual). */
  valor: number
  /** Texto ya formateado que se muestra junto a la barra. */
  texto: string
  detalle?: string
}

/** Tabla solo para lectores de pantalla: misma información que el gráfico. */
export function TablaAlternativa({
  titulo,
  columnas,
  filas,
}: {
  titulo: string
  columnas: string[]
  filas: string[][]
}) {
  return (
    <table className="sr-only">
      <caption>{titulo}</caption>
      <thead>
        <tr>
          {columnas.map((c) => (
            <th key={c} scope="col">
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {filas.map((f, i) => (
          <tr key={i}>
            {f.map((c, j) => (
              <td key={j}>{c}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** Barras horizontales con valor visible y tabla alternativa. */
export function BarrasHorizontales({
  titulo,
  filas,
  columnas,
}: {
  titulo: string
  filas: FilaGrafico[]
  columnas: [string, string]
}) {
  const maximo = Math.max(...filas.map((f) => f.valor), 0)
  return (
    <figure aria-label={titulo} className="space-y-3">
      <ul className="space-y-3" aria-hidden>
        {filas.map((f) => (
          <li key={f.etiqueta} className="space-y-1">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="truncate font-medium">{f.etiqueta}</span>
              <span className="shrink-0 tabular-nums text-muted-foreground">
                {f.texto}
                {f.detalle ? ` · ${f.detalle}` : ''}
              </span>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary transition-[width] duration-500 motion-reduce:transition-none"
                style={{
                  width: `${maximo > 0 ? Math.max((f.valor / maximo) * 100, f.valor > 0 ? 2 : 0) : 0}%`,
                }}
              />
            </div>
          </li>
        ))}
      </ul>
      <TablaAlternativa
        titulo={titulo}
        columnas={[columnas[0], columnas[1], 'Detalle']}
        filas={filas.map((f) => [f.etiqueta, f.texto, f.detalle ?? ''])}
      />
    </figure>
  )
}

export interface PuntoColumna {
  etiqueta: string
  valor: number
  texto: string
}

const ALTO = 120

/** Columnas SVG (sin librerías). Cada columna lleva un `<title>` como tooltip nativo. */
export function Columnas({
  titulo,
  puntos,
  columnas,
}: {
  titulo: string
  puntos: PuntoColumna[]
  columnas: [string, string]
}) {
  const maximo = Math.max(...puntos.map((p) => p.valor), 0)
  const ancho = Math.max(puntos.length, 1) * 12
  const primero = puntos[0]
  const ultimo = puntos[puntos.length - 1]
  return (
    <figure aria-label={titulo} className="space-y-1">
      <svg
        role="img"
        aria-label={`${titulo}: ${puntos.length} puntos`}
        viewBox={`0 0 ${ancho} ${ALTO}`}
        preserveAspectRatio="none"
        className="h-32 w-full text-primary"
      >
        <line x1="0" x2={ancho} y1={ALTO - 0.5} y2={ALTO - 0.5} stroke="var(--border)" />
        {puntos.map((p, i) => {
          const alto =
            maximo > 0 ? Math.max((p.valor / maximo) * (ALTO - 4), p.valor > 0 ? 2 : 0) : 0
          return (
            <rect
              key={p.etiqueta}
              x={i * 12 + 2}
              y={ALTO - alto}
              width={8}
              height={alto}
              rx={1.5}
              fill="currentColor"
            >
              <title>{`${p.etiqueta}: ${p.texto}`}</title>
            </rect>
          )
        })}
      </svg>
      {primero && ultimo && (
        <div aria-hidden className="flex justify-between text-xs text-muted-foreground">
          <span>{primero.etiqueta}</span>
          <span>{ultimo.etiqueta}</span>
        </div>
      )}
      <TablaAlternativa
        titulo={titulo}
        columnas={columnas}
        filas={puntos.map((p) => [p.etiqueta, p.texto])}
      />
    </figure>
  )
}
