/**
 * Importar desde Excel (TITA-249). Columnas de cada tipo de archivo; las
 * claves coinciden con las que lee la RPC `importar_excel`
 * (supabase/migrations/20261221000000_importar_excel.sql).
 */
export type TipoImportacion = 'SERVICIOS' | 'INSUMOS' | 'STOCK_INICIAL'

export interface ColumnaImportacion {
  clave: string
  titulo: string
  obligatoria: boolean
  ayuda: string
}

export interface DefinicionImportacion {
  tipo: TipoImportacion
  nombre: string
  descripcion: string
  archivoPlantilla: string
  columnas: ColumnaImportacion[]
  ejemplo: string[]
}

export const DEFINICIONES: DefinicionImportacion[] = [
  {
    tipo: 'SERVICIOS',
    nombre: 'Servicios y precios',
    descripcion:
      'Catálogo de servicios. Si el área y el nombre ya existen, se actualiza el precio y lo demás; no se duplica.',
    archivoPlantilla: 'plantilla-servicios.xlsx',
    columnas: [
      { clave: 'area', titulo: 'Área', obligatoria: true, ayuda: 'LAB, ECO, RX o DEN' },
      { clave: 'nombre', titulo: 'Nombre', obligatoria: true, ayuda: 'Nombre del servicio' },
      { clave: 'precio', titulo: 'Precio', obligatoria: true, ayuda: 'Número, p. ej. 12.50' },
      {
        clave: 'tiempo_entrega',
        titulo: 'Tiempo de entrega',
        obligatoria: false,
        ayuda: 'RUTINA o ESPECIAL',
      },
      { clave: 'activo', titulo: 'Activo', obligatoria: false, ayuda: 'SÍ o NO' },
    ],
    ejemplo: ['LAB', 'Hemograma completo', '6.50', 'RUTINA', 'SÍ'],
  },
  {
    tipo: 'INSUMOS',
    nombre: 'Insumos',
    descripcion:
      'Insumos de inventario. Si el nombre y el área ya existen, se actualizan; no se duplican.',
    archivoPlantilla: 'plantilla-insumos.xlsx',
    columnas: [
      { clave: 'nombre', titulo: 'Nombre', obligatoria: true, ayuda: 'Nombre del insumo' },
      { clave: 'unidad', titulo: 'Unidad', obligatoria: true, ayuda: 'prueba, mL, caja…' },
      { clave: 'area', titulo: 'Área', obligatoria: false, ayuda: 'LAB, ECO, RX o DEN' },
      {
        clave: 'stock_minimo',
        titulo: 'Stock mínimo',
        obligatoria: false,
        ayuda: 'Cantidad que dispara la alerta',
      },
      { clave: 'caduca', titulo: 'Caduca', obligatoria: false, ayuda: 'SÍ o NO' },
      { clave: 'activo', titulo: 'Activo', obligatoria: false, ayuda: 'SÍ o NO' },
    ],
    ejemplo: ['Reactivo glucosa', 'prueba', 'LAB', '50', 'SÍ', 'SÍ'],
  },
  {
    tipo: 'STOCK_INICIAL',
    nombre: 'Stock inicial por lote',
    descripcion:
      'Existencias con las que arranca el sistema. Cada lote entra al kardex como «Inventario inicial». El insumo debe existir.',
    archivoPlantilla: 'plantilla-stock-inicial.xlsx',
    columnas: [
      { clave: 'insumo', titulo: 'Insumo', obligatoria: true, ayuda: 'Nombre exacto del insumo' },
      { clave: 'lote', titulo: 'Lote', obligatoria: true, ayuda: 'Código del lote' },
      {
        clave: 'caducidad',
        titulo: 'Caducidad',
        obligatoria: false,
        ayuda: 'AAAA-MM-DD (obligatoria si el insumo caduca)',
      },
      { clave: 'cantidad', titulo: 'Cantidad', obligatoria: true, ayuda: 'Mayor que 0' },
      { clave: 'costo_unitario', titulo: 'Costo', obligatoria: true, ayuda: 'Costo por unidad' },
    ],
    ejemplo: ['Reactivo glucosa', 'L-2026-001', '2027-06-30', '200', '0.35'],
  },
]

export function definicionDe(tipo: TipoImportacion): DefinicionImportacion {
  return DEFINICIONES.find((d) => d.tipo === tipo) ?? DEFINICIONES[0]!
}

/** «Tiempo de entrega» → «tiempo_entrega»; «Stock mínimo» → «stock_minimo». */
export function claveDeEncabezado(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
}

const ALIAS: Record<string, string> = {
  costo: 'costo_unitario',
  precio_unitario: 'costo_unitario',
  vence: 'caducidad',
  vencimiento: 'caducidad',
  fecha_de_caducidad: 'caducidad',
  fecha_caducidad: 'caducidad',
  tiempo: 'tiempo_entrega',
  minimo: 'stock_minimo',
}

export function clavePorEncabezado(texto: string): string {
  const k = claveDeEncabezado(texto)
  return ALIAS[k] ?? k
}

/** Texto que verá la RPC para una celda de Excel. */
export function celdaATexto(valor: unknown): string {
  if (valor === null || valor === undefined) return ''
  if (valor instanceof Date) return valor.toISOString().slice(0, 10)
  if (typeof valor === 'boolean') return valor ? 'SÍ' : 'NO'
  if (typeof valor === 'number') return String(valor)
  if (typeof valor === 'string') return valor.trim()
  if (typeof valor === 'object') {
    const o = valor as Record<string, unknown>
    if ('result' in o) return celdaATexto(o.result)
    if (typeof o.text === 'string') return o.text.trim()
    if (Array.isArray(o.richText)) {
      return o.richText
        .map((t) => (t as { text?: string }).text ?? '')
        .join('')
        .trim()
    }
  }
  return String(valor).trim()
}
