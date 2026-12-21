export type Bandera = 'BAJO' | 'ALTO' | 'ANORMAL' | null
export type Critico = 'BAJO' | 'ALTO' | null

export interface ParametroResultado {
  codigo: string
  nombre: string
  tipo: 'NUMERICO' | 'TEXTO' | 'OPCION'
  decimales: number | null
  opciones: string[] | null
  obligatorio: boolean
  unidad: string | null
  rango_minimo: number | string | null
  rango_maximo: number | string | null
  rango_texto: string | null
  valor: string | null
  fuera_rango: boolean | null
  bandera: Bandera
  /** Límites críticos aplicables (null = el parámetro no los tiene). */
  critico_bajo?: number | string | null
  critico_alto?: number | string | null
  critico?: Critico
  origen: string | null
  equipo: string | null
}

export interface VersionFirmada {
  version: number
  motivo: string | null
  validado_at: string
  validado_nombre: string
  validado_registro: string | null
}

export type MedioAviso = 'TELEFONO' | 'PRESENCIAL' | 'WHATSAPP'

export const ETIQUETA_MEDIO: Record<MedioAviso, string> = {
  TELEFONO: 'Teléfono',
  PRESENCIAL: 'Presencial',
  WHATSAPP: 'WhatsApp',
}

/** A quién se avisó de los valores críticos de una versión del informe. */
export interface NotificacionCritico {
  notificado_a: string
  medio: MedioAviso
  notificado_at: string
  registrado_nombre: string | null
}

export interface ResultadosEstudio {
  estudio_id: number
  estado: string
  version: number
  version_vigente: number | null
  version_borrador: number | null
  motivo_correccion: string | null
  validado_at: string | null
  validado_nombre: string | null
  validado_registro: string | null
  versiones: VersionFirmada[]
  notificacion_critico?: NotificacionCritico | null
  parametros: ParametroResultado[]
}

/** Texto del rango de referencia que se muestra junto al parámetro. */
export function textoRango(p: ParametroResultado): string {
  if (p.rango_texto) return p.rango_texto
  const min = p.rango_minimo
  const max = p.rango_maximo
  if (min != null && max != null) return `${min} – ${max}`
  if (min != null) return `≥ ${min}`
  if (max != null) return `≤ ${max}`
  return '—'
}

function numero(v: string): number | null {
  const n = Number(v.trim().replace(',', '.'))
  return v.trim() !== '' && Number.isFinite(n) ? n : null
}

/**
 * Vista previa de la bandera mientras se escribe. Solo vale para números simples con
 * rango; el servidor recalcula al guardar y manda. Un límite (`<0.5`) no se evalúa.
 */
export function banderaLocal(p: ParametroResultado, valor: string): Bandera {
  if (p.tipo !== 'NUMERICO') return null
  const n = numero(valor)
  if (n === null) return null
  const min = p.rango_minimo != null ? Number(p.rango_minimo) : null
  const max = p.rango_maximo != null ? Number(p.rango_maximo) : null
  if (min !== null && n < min) return 'BAJO'
  if (max !== null && n > max) return 'ALTO'
  return null
}

/**
 * Vista previa del valor crítico mientras se escribe (el servidor recalcula y manda).
 * Un valor igual al límite no es crítico; un límite (`<0.5`) no se evalúa.
 */
export function criticoLocal(p: ParametroResultado, valor: string): Critico {
  if (p.tipo !== 'NUMERICO') return null
  const n = numero(valor)
  if (n === null) return null
  const bajo = p.critico_bajo != null ? Number(p.critico_bajo) : null
  const alto = p.critico_alto != null ? Number(p.critico_alto) : null
  if (bajo !== null && n < bajo) return 'BAJO'
  if (alto !== null && n > alto) return 'ALTO'
  return null
}

/** Crítico efectivo: el del servidor si el valor no cambió; la vista previa si se está editando. */
export function criticoDe(p: ParametroResultado, valorActual: string): Critico {
  const guardado = p.valor ?? ''
  if (valorActual.trim() === guardado.trim()) return p.critico ?? null
  return criticoLocal(p, valorActual)
}

export const ETIQUETA_BANDERA: Record<string, string> = {
  BAJO: 'Bajo',
  ALTO: 'Alto',
  ANORMAL: 'Anormal',
}

/** Bandera efectiva: la del servidor si el valor no cambió; la vista previa si se está editando. */
export function banderaDe(p: ParametroResultado, valorActual: string): Bandera {
  const guardado = p.valor ?? ''
  if (valorActual.trim() === guardado.trim()) return p.bandera ?? null
  return banderaLocal(p, valorActual)
}

/** Parámetros que se envían a `guardar_resultados`. `todos`: reenviar también los que no cambiaron. */
export function cambiosAGuardar(
  parametros: ParametroResultado[],
  valores: Record<string, string>,
  todos = false,
): { codigo: string; valor: string }[] {
  const salida: { codigo: string; valor: string }[] = []
  for (const p of parametros) {
    const nuevo = (valores[p.codigo] ?? '').trim()
    const previo = (p.valor ?? '').trim()
    if (nuevo === previo && !(todos && nuevo !== '')) continue
    salida.push({ codigo: p.codigo, valor: nuevo })
  }
  return salida
}

export function valoresIniciales(parametros: ParametroResultado[]): Record<string, string> {
  return Object.fromEntries(parametros.map((p) => [p.codigo, p.valor ?? '']))
}

/** Faltan obligatorios sin valor (para avisar antes de enviar a validar). */
export function faltantes(
  parametros: ParametroResultado[],
  valores: Record<string, string>,
): ParametroResultado[] {
  return parametros.filter((p) => p.obligatorio && (valores[p.codigo] ?? '').trim() === '')
}

/** Parámetros con valor crítico (para pedir el aviso antes de validar). */
export function criticosDe(
  parametros: ParametroResultado[],
  valores: Record<string, string>,
): ParametroResultado[] {
  return parametros.filter((p) => criticoDe(p, valores[p.codigo] ?? '') !== null)
}

export function fechaHora(iso: string): string {
  return new Date(iso).toLocaleString('es-EC', {
    timeZone: 'America/Guayaquil',
    dateStyle: 'short',
    timeStyle: 'short',
  })
}

/** Un valor validado anterior del mismo paciente y parámetro (RPC `resultados_previos`). */
export interface PuntoPrevio {
  estudio_id: number
  validado_at: string
  valor: string
  valor_numerico: number | string | null
  fuera_rango: boolean | null
  bandera: Bandera
}

/** Valores anteriores por código de parámetro, el más reciente primero. */
export type ResultadosPrevios = Record<string, PuntoPrevio[]>

export type Tendencia = 'sube' | 'baja' | 'igual'

export const SIMBOLO_TENDENCIA: Record<Tendencia, string> = { sube: '↑', baja: '↓', igual: '=' }
export const TEXTO_TENDENCIA: Record<Tendencia, string> = {
  sube: 'subió',
  baja: 'bajó',
  igual: 'sin cambio',
}

function numeroDe(v: string | number | null | undefined): number | null {
  if (v === null || v === undefined) return null
  const n = Number(
    String(v)
      .trim()
      .replace(/^[<>]\s*/, '')
      .replace(',', '.'),
  )
  return String(v).trim() !== '' && Number.isFinite(n) ? n : null
}

/** Compara el valor actual con el anterior. Sin los dos números no hay flecha. */
export function tendenciaEntre(actual: string, previo: PuntoPrevio): Tendencia | null {
  const a = numeroDe(actual)
  const b = numeroDe(previo.valor_numerico ?? previo.valor)
  if (a === null || b === null) return null
  if (a > b) return 'sube'
  if (a < b) return 'baja'
  return 'igual'
}

export function fechaCorta(iso: string): string {
  return new Date(iso).toLocaleDateString('es-EC', {
    timeZone: 'America/Guayaquil',
    dateStyle: 'short',
  })
}
