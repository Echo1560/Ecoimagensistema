import { clienteSupabase, llamarRpc, resolver } from '@/lib/supabase'
import type { Tables } from '@/types/db'

export type Servicio = Tables<'servicio'>

export interface DatosServicio {
  codigo: string
  nombre: string
  area: string
  /** Monto decimal en texto, ya validado con `esMontoValido`. */
  precio: string
  tiempo_entrega: string
  horas_estimadas: number
  activo: boolean
}

export function listarServicios(): Promise<Servicio[]> {
  return resolver(clienteSupabase().from('servicio').select('*').order('area').order('nombre'))
}

// PostgREST acepta `numeric` como número JSON; con NUMERIC(12,2) y texto validado es exacto.
export async function crearServicio(d: DatosServicio): Promise<void> {
  await resolver(
    clienteSupabase()
      .from('servicio')
      .insert({ ...d, precio: Number(d.precio) }),
  )
}

export async function actualizarServicio(id: number, d: DatosServicio): Promise<void> {
  await resolver(
    clienteSupabase()
      .from('servicio')
      .update({ ...d, precio: Number(d.precio) })
      .eq('id', id),
  )
}

export async function cambiarActivoServicio(id: number, activo: boolean): Promise<void> {
  await resolver(clienteSupabase().from('servicio').update({ activo }).eq('id', id))
}

// ---- Perfiles de exámenes (TITA-245) ----

export interface ServicioPerfil {
  id: number
  codigo: string
  nombre: string
  area: string
  precio: number
  activo: boolean
}

export interface PerfilExamen {
  id: number
  nombre: string
  activo: boolean
  /** Solo los vínculos vigentes (los que salieron del perfil no se incluyen). */
  servicios: ServicioPerfil[]
}

interface FilaPerfil {
  id: number
  nombre: string
  activo: boolean
  perfil_examen_servicio: { activo: boolean; servicio: ServicioPerfil | null }[]
}

/** Perfiles con sus servicios vigentes, por nombre. */
export async function listarPerfiles(): Promise<PerfilExamen[]> {
  const filas = (await resolver(
    clienteSupabase()
      .from('perfil_examen')
      .select(
        'id, nombre, activo, perfil_examen_servicio(activo, servicio(id, codigo, nombre, area, precio, activo))',
      )
      .order('nombre'),
  )) as unknown as FilaPerfil[]
  return filas.map((f) => ({
    id: f.id,
    nombre: f.nombre,
    activo: f.activo,
    servicios: f.perfil_examen_servicio
      .filter((v) => v.activo && v.servicio !== null)
      .map((v) => v.servicio as ServicioPerfil)
      .sort((a, b) => a.nombre.localeCompare(b.nombre)),
  }))
}

export interface DatosPerfil {
  /** `null` crea un perfil nuevo. */
  id: number | null
  nombre: string
  activo: boolean
  servicios: number[]
}

export async function guardarPerfil(d: DatosPerfil): Promise<void> {
  await llamarRpc('guardar_perfil_examen', {
    p_id: d.id as unknown as number,
    p_nombre: d.nombre,
    p_servicios: d.servicios,
    p_activo: d.activo,
  })
}

export interface ServicioExpandido {
  id: number
  codigo: string
  nombre: string
  area: string
  precio: number
  tiempo_entrega: string
}

export interface PerfilExpandido {
  perfil_id: number
  nombre: string
  servicios: ServicioExpandido[]
  omitidos: { id: number; codigo: string; nombre: string }[]
}

/** Servicios activos del perfil con el precio vigente, y los omitidos por estar desactivados. */
export async function expandirPerfil(perfilId: number): Promise<PerfilExpandido> {
  return (await llamarRpc('expandir_perfil_examen', {
    p_perfil_id: perfilId,
  })) as unknown as PerfilExpandido
}
