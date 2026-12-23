import { clienteSupabase, llamarRpc, resolver } from '@/lib/supabase'
import { argsAviso, type AvisoCritico } from './api'
import type { ResultadosEstudio, ResultadosPrevios } from './resultados'

export async function obtenerResultados(
  estudioId: number,
  version?: number,
): Promise<ResultadosEstudio> {
  const r = await llamarRpc('resultados_estudio', {
    p_estudio_id: estudioId,
    ...(version !== undefined ? { p_version: version } : {}),
  })
  return r as unknown as ResultadosEstudio
}

export async function guardarResultados(
  estudioId: number,
  resultados: { codigo: string; valor: string }[],
): Promise<void> {
  await llamarRpc('guardar_resultados', { p_estudio_id: estudioId, p_resultados: resultados })
}

export async function iniciarCorreccion(estudioId: number, motivo: string): Promise<void> {
  await llamarRpc('iniciar_correccion', { p_estudio_id: estudioId, p_motivo: motivo })
}

export async function firmarCorreccion(estudioId: number, aviso?: AvisoCritico): Promise<void> {
  await llamarRpc('firmar_correccion', { p_estudio_id: estudioId, ...argsAviso(aviso) })
}

export async function descartarCorreccion(estudioId: number): Promise<void> {
  await llamarRpc('descartar_correccion', { p_estudio_id: estudioId })
}

export interface CabeceraEstudio {
  id: number
  estado: string
  area: string
  servicio: string
  ordenCodigo: string
  paciente: { nombre: string; identificacion: string; sexo: string; edad: string }
}

/** Datos del estudio y del paciente para la pantalla y el informe (paciente_basico: sin contacto). */
export async function cabeceraEstudio(estudioId: number): Promise<CabeceraEstudio> {
  const consulta = clienteSupabase()
    .from('estudio')
    .select(
      'id, estado, area, servicio(nombre), orden(codigo, paciente_basico(nombres, apellidos, identificacion, sexo, edad))',
    )
    .eq('id', estudioId)
    .single()
  const e = (await resolver(consulta)) as unknown as {
    id: number
    estado: string
    area: string
    servicio: { nombre: string } | null
    orden: {
      codigo: string
      paciente_basico: {
        nombres: string
        apellidos: string
        identificacion: string
        sexo: string
        edad: string | null
      } | null
    } | null
  }
  const p = e.orden?.paciente_basico
  return {
    id: e.id,
    estado: e.estado,
    area: e.area,
    servicio: e.servicio?.nombre ?? 'Estudio',
    ordenCodigo: e.orden?.codigo ?? '',
    paciente: {
      nombre: `${p?.apellidos ?? ''} ${p?.nombres ?? ''}`.trim(),
      identificacion: p?.identificacion ?? '',
      sexo: p?.sexo === 'F' ? 'Femenino' : p?.sexo === 'M' ? 'Masculino' : (p?.sexo ?? ''),
      edad: p?.edad ?? '',
    },
  }
}

/** Valores validados anteriores del mismo paciente, por parámetro (registra el acceso). */
export async function obtenerPrevios(estudioId: number): Promise<ResultadosPrevios> {
  const r = (await llamarRpc('resultados_previos', { p_estudio_id: estudioId })) as unknown as {
    parametros: ResultadosPrevios
  }
  return r.parametros ?? {}
}
