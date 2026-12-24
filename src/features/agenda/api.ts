/**
 * Agenda de citas de Ecografía y Rayos X (TITA-254). Contrato en docs/agenda-citas.md
 * y supabase/migrations/20261221080000_agenda_citas.sql.
 */
import { clienteSupabase, llamarRpc, resolver } from '@/lib/supabase'
import type { Tables } from '@/types/db'

export type Cita = Tables<'cita'>
export type HorarioAgenda = Tables<'agenda_horario'>
export type BloqueoAgenda = Tables<'agenda_bloqueo'>

export interface Cupo {
  hora: string
  duracion_min: number
  citas: number
  bloqueado: boolean
  motivo_bloqueo: string | null
}

export interface PacienteCita {
  id: number
  nombres: string
  apellidos: string
}

/** Los argumentos sin valor por defecto en SQL deben viajar como null, no omitirse. */
const nulo = null as never

/** Citas del área entre dos fechas (AAAA-MM-DD, ambas incluidas). La RLS recorta lo que el técnico no ve. */
export function listarCitas(area: string, desde: string, hasta: string): Promise<Cita[]> {
  return resolver(
    clienteSupabase()
      .from('cita')
      .select('*')
      .eq('area', area)
      .gte('fecha', desde)
      .lte('fecha', hasta)
      .order('fecha')
      .order('hora'),
  )
}

/** Nombres de los pacientes de las citas (vista básica, sin datos de contacto). */
export async function listarPacientesCitas(ids: number[]): Promise<PacienteCita[]> {
  if (ids.length === 0) return []
  return resolver(
    clienteSupabase().from('paciente_basico').select('id, nombres, apellidos').in('id', ids),
  )
}

/** Teléfono de contacto de un paciente ya registrado (para el recordatorio por WhatsApp). */
export async function telefonoPaciente(id: number): Promise<string | null> {
  const fila = await resolver(
    clienteSupabase().from('paciente').select('telefono').eq('id', id).maybeSingle(),
  )
  return (fila as { telefono: string } | null)?.telefono ?? null
}

export async function cuposDelDia(area: string, fecha: string): Promise<Cupo[]> {
  return (await llamarRpc('cupos_agenda', { p_area: area, p_fecha: fecha })) as Cupo[]
}

export interface DatosCita {
  area: string
  fecha: string
  hora: string
  servicioId: number
  pacienteId?: number
  nombre?: string
  telefono?: string
  nota?: string
  forzar?: boolean
  motivo?: string
}

export function agendarCita(d: DatosCita): Promise<number> {
  return llamarRpc('agendar_cita', {
    p_area: d.area,
    p_fecha: d.fecha,
    p_hora: d.hora,
    p_servicio_id: d.servicioId,
    p_paciente_id: d.pacienteId,
    p_nombre: d.nombre,
    p_telefono: d.telefono,
    p_nota: d.nota,
    p_forzar: d.forzar,
    p_motivo: d.motivo,
  })
}

export function cambiarEstadoCita(citaId: number, estado: string, motivo?: string) {
  return llamarRpc('cambiar_estado_cita', {
    p_cita_id: citaId,
    p_estado: estado,
    p_motivo: motivo,
  })
}

/** Llegó → Crear orden en una transacción. `pacienteId` solo hace falta en una cita de registro rápido. */
export async function crearOrdenDeCita(citaId: number, pacienteId?: number): Promise<unknown> {
  return llamarRpc('crear_orden_de_cita', { p_cita_id: citaId, p_paciente_id: pacienteId })
}

export function listarHorarios(area: string): Promise<HorarioAgenda[]> {
  return resolver(
    clienteSupabase()
      .from('agenda_horario')
      .select('*')
      .eq('area', area)
      .order('dia_semana')
      .order('hora_inicio'),
  )
}

export interface DatosHorario {
  id?: number
  area: string
  dia: number
  inicio: string
  fin: string
  duracion: number
  activo: boolean
}

export function guardarHorario(d: DatosHorario): Promise<number> {
  return llamarRpc('guardar_horario_agenda', {
    p_id: d.id ?? nulo,
    p_area: d.area,
    p_dia_semana: d.dia,
    p_hora_inicio: d.inicio,
    p_hora_fin: d.fin,
    p_duracion_min: d.duracion,
    p_activo: d.activo,
  })
}

/** Bloqueos (feriados, días cerrados) desde `desde`, del área elegida o de todas. */
export function listarBloqueos(area: string, desde: string): Promise<BloqueoAgenda[]> {
  return resolver(
    clienteSupabase()
      .from('agenda_bloqueo')
      .select('*')
      .or(`area.eq.${area},area.is.null`)
      .gte('fecha', desde)
      .order('fecha')
      .order('hora_inicio', { nullsFirst: true }),
  )
}

export interface DatosBloqueo {
  id?: number
  area: string | null
  fecha: string
  inicio: string | null
  fin: string | null
  motivo: string
  activo: boolean
}

export function guardarBloqueo(d: DatosBloqueo): Promise<number> {
  return llamarRpc('guardar_bloqueo_agenda', {
    p_id: d.id ?? nulo,
    p_area: d.area ?? nulo,
    p_fecha: d.fecha,
    p_hora_inicio: d.inicio ?? nulo,
    p_hora_fin: d.fin ?? nulo,
    p_motivo: d.motivo,
    p_activo: d.activo,
  })
}
