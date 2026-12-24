// Reglas del insumo dado de alta a mano: las mismas de la importación desde Excel
// (app.importar_insumos). La base vuelve a validar formato, largos y código único.

export const CATEGORIAS_INSUMO = {
  REACTIVO: 'Reactivo',
  RADIOLOGIA: 'Radiología',
  ASEO_GENERAL: 'Aseo y general',
} as const

export interface DatosInsumo {
  codigo: string
  nombre: string
  categoria: string
  unidad: string
  area: string | null
  stock_minimo: number
  controla_caducidad: boolean
}

export interface FormularioInsumo {
  id: number | null
  codigo: string
  nombre: string
  categoria: string
  unidad: string
  /** Vacío = insumo general. */
  area: string
  stockMinimo: string
  controlaCaducidad: boolean
}

export type ErroresInsumo = Partial<Record<'codigo' | 'nombre' | 'unidad' | 'stockMinimo', string>>

type InsumoExistente = {
  insumo_id: number
  codigo: string
  nombre: string
  area: string | null
  activo: boolean
}

const CODIGO = /^[A-Z0-9]+(-[A-Z0-9]+)*$/
const STOCK = /^\d{1,9}([.,]\d{1,3})?$/

const sinEspaciosDeMas = (texto: string) => texto.trim().replace(/\s+/g, ' ')

/** Siguiente código INS-0001 libre. */
function siguienteCodigo(existentes: InsumoExistente[]): string {
  const mayor = existentes.reduce((n, i) => {
    const m = /^INS-(\d{1,6})$/.exec(i.codigo)
    return m ? Math.max(n, Number(m[1])) : n
  }, 0)
  return `INS-${String(mayor + 1).padStart(4, '0')}`
}

export function validarInsumo(
  f: FormularioInsumo,
  existentes: InsumoExistente[],
): { datos: DatosInsumo; errores: ErroresInsumo } {
  const errores: ErroresInsumo = {}
  const otros = existentes.filter((i) => i.insumo_id !== f.id)
  const nombre = sinEspaciosDeMas(f.nombre)
  const unidad = sinEspaciosDeMas(f.unidad)
  const area = f.area || null
  const codigo = f.codigo.trim().toUpperCase()
  const minimo = f.stockMinimo.trim()

  if (!nombre) errores.nombre = 'Falta el nombre del insumo.'
  else if (nombre.length > 120) errores.nombre = 'El nombre tiene más de 120 caracteres.'
  else {
    const repetido = otros.find(
      (i) => i.nombre.toLowerCase() === nombre.toLowerCase() && i.area === area,
    )
    if (repetido) {
      errores.nombre = repetido.activo
        ? `Ya existe un insumo con ese nombre y área (${repetido.codigo}).`
        : `Ya existe un insumo desactivado con ese nombre y área (${repetido.codigo}). Actívelo.`
    }
  }

  if (!unidad) errores.unidad = 'Falta la unidad (p. ej. prueba, mL, caja).'
  else if (unidad.length > 20) errores.unidad = 'La unidad tiene más de 20 caracteres.'

  if (codigo && (!CODIGO.test(codigo) || codigo.length > 30)) {
    errores.codigo = 'Use letras, números y guiones; hasta 30 caracteres.'
  } else if (codigo && otros.some((i) => i.codigo === codigo)) {
    errores.codigo = `El código ${codigo} ya es de otro insumo.`
  }

  if (minimo && !STOCK.test(minimo)) {
    errores.stockMinimo = 'Escriba un número de 0 en adelante, con hasta 3 decimales.'
  }

  return {
    errores,
    datos: {
      codigo: codigo || siguienteCodigo(existentes),
      nombre,
      categoria: f.categoria,
      unidad,
      area,
      stock_minimo: Number(minimo.replace(',', '.') || 0),
      controla_caducidad: f.controlaCaducidad,
    },
  }
}
