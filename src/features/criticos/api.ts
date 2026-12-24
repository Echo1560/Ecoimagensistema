import { clienteSupabase, llamarRpc, resolver } from '@/lib/supabase'

export interface ResumenCriticos {
  valores: number
  estudios: number
  estudios_sin_aviso: number
}

/** Contadores del aviso de Inicio (sin datos del paciente). Admin y dueño. */
export async function resumenCriticosHoy(): Promise<ResumenCriticos> {
  const r = (await llamarRpc('resumen_valores_criticos_hoy')) as unknown as Partial<ResumenCriticos>
  return {
    valores: Number(r.valores ?? 0),
    estudios: Number(r.estudios ?? 0),
    estudios_sin_aviso: Number(r.estudios_sin_aviso ?? 0),
  }
}

export interface CriticoHoy {
  estudio_id: number
  orden_codigo: string
  paciente_nombre: string
  servicio: string
  estado: string
  parametro: string
  valor: string
  unidad: string | null
  critico: 'BAJO' | 'ALTO'
  critico_bajo: number | null
  critico_alto: number | null
  ingresado_at: string
  validado_at: string | null
  notificado_a: string | null
  medio: string | null
  notificado_at: string | null
}

/** Valores críticos de hoy: primero los no avisados. Registra el acceso por paciente. */
export async function listarCriticosHoy(): Promise<CriticoHoy[]> {
  return (await llamarRpc('valores_criticos_hoy')) as unknown as CriticoHoy[]
}

export interface ParametroNumerico {
  id: number
  codigo: string
  nombre: string
  unidad: string | null
  servicio: string
}

export interface LimiteCritico {
  id: number
  parametro_id: number
  sexo: string | null
  edad_min_meses: number | null
  edad_max_meses: number | null
  critico_bajo: number | null
  critico_alto: number | null
}

export async function listarParametrosNumericos(): Promise<ParametroNumerico[]> {
  const filas = (await resolver(
    clienteSupabase()
      .from('parametro_lab')
      .select('id, codigo, nombre, unidad, servicio(nombre)')
      .eq('tipo', 'NUMERICO')
      .eq('activo', true)
      .order('servicio_id')
      .order('posicion'),
  )) as unknown as {
    id: number
    codigo: string
    nombre: string
    unidad: string | null
    servicio: { nombre: string } | null
  }[]
  return filas.map((f) => ({
    id: f.id,
    codigo: f.codigo,
    nombre: f.nombre,
    unidad: f.unidad,
    servicio: f.servicio?.nombre ?? '',
  }))
}

export async function listarLimitesCriticos(): Promise<LimiteCritico[]> {
  return (await resolver(
    clienteSupabase()
      .from('limite_critico')
      .select('id, parametro_id, sexo, edad_min_meses, edad_max_meses, critico_bajo, critico_alto')
      .eq('activo', true)
      .order('parametro_id')
      .order('id'),
  )) as LimiteCritico[]
}

export type NuevoLimite = Omit<LimiteCritico, 'id'>

export async function crearLimiteCritico(l: NuevoLimite): Promise<void> {
  await resolver(clienteSupabase().from('limite_critico').insert(l))
}

/** No se borran: se desactivan (los resultados ya firmados conservan los límites usados). */
export async function desactivarLimiteCritico(id: number): Promise<void> {
  await resolver(clienteSupabase().from('limite_critico').update({ activo: false }).eq('id', id))
}

/** Número del campo de texto (coma o punto); null si está vacío o no es un número. */
export function numeroOpcional(texto: string): number | null {
  const t = texto.trim().replace(',', '.')
  if (t === '') return null
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}

export function textoLimite(l: LimiteCritico, unidad: string | null): string {
  const u = unidad ? ` ${unidad}` : ''
  const partes: string[] = []
  if (l.critico_bajo !== null) partes.push(`menor que ${l.critico_bajo}${u}`)
  if (l.critico_alto !== null) partes.push(`mayor que ${l.critico_alto}${u}`)
  const quien: string[] = []
  quien.push(l.sexo === 'F' ? 'Mujeres' : l.sexo === 'M' ? 'Hombres' : 'Ambos sexos')
  if (l.edad_min_meses !== null && l.edad_max_meses !== null)
    quien.push(`${l.edad_min_meses} a ${l.edad_max_meses} meses`)
  else if (l.edad_min_meses !== null) quien.push(`desde ${l.edad_min_meses} meses`)
  else if (l.edad_max_meses !== null) quien.push(`hasta ${l.edad_max_meses} meses`)
  return `${quien.join(', ')}: crítico si es ${partes.join(' o ')}`
}
