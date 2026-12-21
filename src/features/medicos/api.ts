import { llamarRpc } from '@/lib/supabase'

export interface Medico {
  id: number
  nombres: string
  especialidad: string | null
  telefono: string | null
  institucion: string | null
  activo: boolean
  ordenes: number
}

export interface DatosMedico {
  nombres: string
  especialidad: string
  telefono: string
  institucion: string
}

export interface MedicoCreado {
  id: number
  nombres: string
  especialidad: string | null
  telefono: string | null
  institucion: string | null
  activo: boolean
  /** `false` si ya existía un médico con la misma clave (sin tildes, mayúsculas ni «Dr.»). */
  creado: boolean
}

export interface FilaReporteMedico {
  medico_id: number | null
  nombres: string
  especialidad: string | null
  institucion: string | null
  ordenes: number
  estudios: number
  estudios_lab: number
  estudios_eco: number
  estudios_rx: number
  estudios_den: number
  ingresos: number | string
  ingresos_lab: number | string
  ingresos_eco: number | string
  ingresos_rx: number | string
  ingresos_den: number | string
}

const vacioANulo = (v: string) => v.trim() || undefined

/** Autocompletar de Recepción: sin tildes ni «Dr.»; solo médicos activos. */
export async function buscarMedicos(texto: string, limite = 8): Promise<Medico[]> {
  return (await llamarRpc('buscar_medicos', {
    p_texto: texto,
    p_limite: limite,
  })) as unknown as Medico[]
}

/** Lista completa para gestión (activos e inactivos). */
export async function listarMedicos(texto = ''): Promise<Medico[]> {
  return (await llamarRpc('buscar_medicos', {
    p_texto: texto,
    p_limite: 500,
    p_incluir_inactivos: true,
  })) as unknown as Medico[]
}

export async function crearMedico(d: Partial<DatosMedico> & { nombres: string }) {
  return (await llamarRpc('crear_medico', {
    p_nombres: d.nombres.trim(),
    p_especialidad: vacioANulo(d.especialidad ?? ''),
    p_telefono: vacioANulo(d.telefono ?? ''),
    p_institucion: vacioANulo(d.institucion ?? ''),
  })) as unknown as MedicoCreado
}

export async function actualizarMedico(id: number, d: DatosMedico, activo: boolean) {
  await llamarRpc('actualizar_medico', {
    p_id: id,
    p_nombres: d.nombres.trim(),
    p_especialidad: vacioANulo(d.especialidad),
    p_telefono: vacioANulo(d.telefono),
    p_institucion: vacioANulo(d.institucion),
    p_activo: activo,
  })
}

export async function fusionarMedicos(origenId: number, destinoId: number, motivo: string) {
  return (await llamarRpc('fusionar_medicos', {
    p_origen_id: origenId,
    p_destino_id: destinoId,
    p_motivo: motivo.trim(),
  })) as unknown as { origen_id: number; destino_id: number; ordenes_reasignadas: number }
}

export async function reporteMedicos(desde: string, hasta: string): Promise<FilaReporteMedico[]> {
  return (await llamarRpc('reporte_medicos', {
    p_desde: desde,
    p_hasta: hasta,
  })) as unknown as FilaReporteMedico[]
}
