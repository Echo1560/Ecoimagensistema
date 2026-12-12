import { clienteSupabase, llamarRpc, resolver } from '@/lib/supabase'

export interface EstudioTrabajo {
  id: number
  estado: string
  area: string
  fecha_compromiso: string
  servicio: { nombre: string } | null
  orden: {
    codigo: string
    paciente: { nombres: string; apellidos: string; identificacion: string } | null
  } | null
}

/** Estados que aún admiten cargar archivos (la BD rechaza los anulados y entregados). */
export const ESTADOS_ABIERTOS = ['PENDIENTE', 'EN_PROCESO', 'POR_VALIDAR', 'COMPLETADO'] as const

export const ETIQUETA_ESTADO_ESTUDIO: Record<string, string> = {
  PENDIENTE: 'Pendiente',
  EN_PROCESO: 'En proceso',
  POR_VALIDAR: 'Por validar',
  COMPLETADO: 'Completado',
  ENTREGADO: 'Entregado',
  ANULADO: 'Anulado',
}

/** Lista de trabajo: estudios por atender o por validar (la RLS limita al área del técnico). */
export function listarEstudiosTrabajo(): Promise<EstudioTrabajo[]> {
  return resolver(
    clienteSupabase()
      .from('estudio')
      .select(
        'id, estado, area, fecha_compromiso, servicio(nombre), orden(codigo, paciente(nombres, apellidos, identificacion))',
      )
      .in('estado', ['PENDIENTE', 'EN_PROCESO', 'POR_VALIDAR'])
      .order('fecha_compromiso')
      .order('id')
      .limit(100),
  ) as unknown as Promise<EstudioTrabajo[]>
}

/** Pasa el estudio a EN_PROCESO o POR_VALIDAR. */
export async function cambiarEstadoEstudio(
  estudioId: number,
  estado: 'EN_PROCESO' | 'POR_VALIDAR',
): Promise<void> {
  await llamarRpc('cambiar_estado', { p_estudio_id: estudioId, p_estado: estado })
}

/** Firma el estudio (Técnico con registro profesional) y lo pasa a COMPLETADO. */
export async function validarEstudio(estudioId: number): Promise<void> {
  await llamarRpc('validar_estudio', { p_estudio_id: estudioId })
}
