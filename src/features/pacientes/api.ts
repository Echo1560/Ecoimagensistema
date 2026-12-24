import { clienteSupabase, resolver } from '@/lib/supabase'
import type { Tables } from '@/types/db'

/** Paciente con la edad calculada en SQL (`select=*,edad`): "35 años 2 meses". */
export type Paciente = Tables<'paciente'> & { edad: string }

export interface DatosPaciente {
  tipo_identificacion: string
  identificacion: string
  nombres: string
  apellidos: string
  sexo: string
  fecha_nacimiento: string
  telefono: string
  correo: string | null
  direccion: string | null
  representante: string | null
}

const COLUMNAS = '*, edad'

/** Búsqueda de ventanilla: identificación (exacta o prefijo) o apellidos/nombres. */
export async function buscarPacientes(texto: string): Promise<Paciente[]> {
  const datos = await resolver(
    clienteSupabase().rpc('buscar_pacientes', { p_texto: texto }).select(COLUMNAS),
  )
  return datos as unknown as Paciente[]
}

export async function crearPaciente(d: DatosPaciente): Promise<Paciente> {
  const datos = await resolver(
    clienteSupabase().from('paciente').insert(d).select(COLUMNAS).single(),
  )
  return datos as unknown as Paciente
}

export async function actualizarPaciente(id: number, d: DatosPaciente): Promise<Paciente> {
  const datos = await resolver(
    clienteSupabase().from('paciente').update(d).eq('id', id).select(COLUMNAS).single(),
  )
  return datos as unknown as Paciente
}

/** Ficha por id (la usan los atajos de Turnos del día para abrir al paciente). */
export async function obtenerPaciente(id: number): Promise<Paciente | null> {
  const datos = await resolver(
    clienteSupabase().from('paciente').select(COLUMNAS).eq('id', id).maybeSingle(),
  )
  return datos as unknown as Paciente | null
}
