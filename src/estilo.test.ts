import { describe, expect, it } from 'vitest'
import css from './index.css?raw'

// TITA-270: el color sale siempre de los tokens de `src/index.css` (docs/diseno-ui.md, sección 4).
const codigo: Record<string, string> = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>(['./**/*.{ts,tsx}', '!./**/*.test.{ts,tsx}', '!./types/db.ts'], {
      query: '?raw',
      import: 'default',
      eager: true,
    }),
  ).map(([ruta, texto]) => [ruta.slice(2), texto]),
)

/** Impresos y Excel: única excepción. No se amplía: una vista previa usa la clase `papel`. */
const IMPRESOS = [
  'features/ordenes/Tickets.tsx',
  'features/ordenes/ImprimirOrden.tsx',
  'features/estudios/InformeLab.tsx',
  'features/informes/InformeImagenImpreso.tsx',
  'features/caja/ReporteCierre.tsx',
  'features/centro/Membrete.tsx',
  'lib/LeyendaConfidencial.tsx',
  'lib/excel.ts',
]

const tokens = new Set(Array.from(css.matchAll(/--color-([a-z-]+):/g), (m) => m[1]!))

const PALETA =
  /^(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|mauve|olive|mist|taupe)-\d{2,3})$/

/** Valores de cada prefijo que no son un color. */
const LADO = '(?:[xytrblse]|bs|be)'
const NO_COLOR: Record<string, RegExp> = {
  bg: /^(?:transparent|current|inherit|none|cover|contain|auto|fixed|local|scroll|center|top|bottom|left|right|repeat.*|no-repeat|clip-.*|origin-.*|blend-.*|linear.*|gradient.*|radial.*|conic.*)$/,
  text: /^(?:transparent|current|inherit|xs|sm|base|lg|\d?xl|left|right|center|justify|start|end|wrap|nowrap|balance|pretty|ellipsis|clip|shadow.*)$/,
  border: new RegExp(
    `^(?:(?:${LADO}-)?(?:\\d+|transparent|current|inherit)|${LADO}|solid|dashed|dotted|double|hidden|none|collapse|separate|spacing.*)$`,
  ),
  ring: /^(?:\d+|inset|transparent|current|inherit|offset-\d+)$/,
  outline:
    /^(?:\d+|none|hidden|solid|dashed|dotted|double|offset-\d+|transparent|current|inherit)$/,
  divide: /^(?:[xy](?:-\d+|-reverse)?|solid|dashed|dotted|double|none|transparent|current)$/,
  fill: /^(?:none|transparent|current|inherit|mode.*)$/,
  stroke: /^(?:none|\d+|transparent|current|inherit)$/,
  decoration:
    /^(?:\d+|solid|dashed|dotted|double|wavy|auto|from-font|transparent|current|inherit)$/,
  accent: /^(?:auto|transparent|current|inherit)$/,
  caret: /^(?:transparent|current|inherit)$/,
  placeholder: /^(?:shown|transparent|current|inherit)$/,
  shadow: /^(?:2?xs|sm|md|lg|xl|2xl|none|inner|current|inherit|transparent)$/,
  from: /^(?:\d+%?|transparent|current|inherit)$/,
  via: /^(?:\d+%?|none|transparent|current|inherit)$/,
  to: /^(?:\d+%?|transparent|current|inherit)$/,
}

const CLASE = new RegExp(
  `(?<![\\w-])(?:[^\\s'"\`]*:)?!?-?(${Object.keys(NO_COLOR).join('|')})-([a-z0-9][a-z0-9-]*)(?:/[\\w.[\\]%()-]+)?!?(?=[\\s'"\`]|$)`,
  'g',
)
const SUELTO =
  /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])|\b(?:rgb|hsl|hwb|lab|lch|oklab|oklch)a?\(/gi

/** Textos entre comillas: ahí viven las clases (los comentarios y el código no cuentan). */
function cadenas(texto: string): string[] {
  const sinComentarios = texto.replace(/\/\*[\s\S]*?\*\/|(?<![:\w])\/\/.*$/gm, '')
  return sinComentarios.match(/'[^'\n]*'|"[^"]*"|`[^`]*`/g) ?? []
}

function coloresSueltos(texto: string): string[] {
  const fallos: string[] = []
  for (const cadena of cadenas(texto)) {
    fallos.push(...(cadena.match(SUELTO) ?? []))
    for (const [entera, prefijo, valor] of cadena.matchAll(CLASE)) {
      const color = valor!.replace(new RegExp(`^${LADO}-`), '')
      const lado = prefijo === 'border' || prefijo === 'divide'
      const nombre = lado ? color : valor!.replace(/^offset-(?=[a-z])/, '')
      if (PALETA.test(nombre)) fallos.push(entera)
      else if (!NO_COLOR[prefijo!]!.test(valor!) && !tokens.has(nombre)) fallos.push(entera)
    }
  }
  return fallos
}

const archivos = Object.keys(codigo)

describe('colores: solo tokens', () => {
  it('ninguna pantalla usa un color suelto ni una clase de color sin token', () => {
    const fallos = archivos
      .filter((a) => !IMPRESOS.includes(a))
      .flatMap((a) => coloresSueltos(codigo[a]!).map((f) => `${a}: ${f}`))
    expect(fallos).toEqual([])
  })

  it('recorre todo `src/`', () => {
    expect(archivos.length).toBeGreaterThan(100)
  })

  it('la lista de impresos no tiene archivos que ya no existen', () => {
    expect(IMPRESOS.filter((a) => !archivos.includes(a))).toEqual([])
  })

  it.each([
    `className="bg-white"`,
    `className="p-2 text-red-700"`,
    `className="hover:bg-slate-100/50"`,
    `className={cn('border-t-black')}`,
    `className="data-[state=open]:bg-black/50"`,
    `className="bg-popover"`,
    `className="border-l-tarjeta"`,
    `className="bg-[#fff]"`,
    `style={{ color: '#1e3a8a' }}`,
    `fill="rgb(0 0 0 / 50%)"`,
  ])('detecta %s', (texto) => {
    expect(coloresSueltos(texto)).toHaveLength(1)
  })

  it.each([
    `className="bg-card text-sm border-b-2 border-t-marca bg-primary/10 text-estado-validar-fg"`,
    `className="ring-2 ring-ring/50 border-dashed divide-y shadow-sm hover:bg-muted/50"`,
    `const t = 'orden #12345'`,
    `// antes: bg-white`,
  ])('acepta %s', (texto) => {
    expect(coloresSueltos(texto)).toEqual([])
  })
})

describe('tarjetas (H7)', () => {
  it('`card` es un alias de `surface`, así que tiene fondo en los dos temas', () => {
    expect(css).toMatch(/--color-card: var\(--surface\);/)
    expect(css.match(/^\s+--surface: #/gm)?.length).toBeGreaterThanOrEqual(2)
  })
})
