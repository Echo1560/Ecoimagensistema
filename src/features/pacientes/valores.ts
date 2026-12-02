import type { Paciente } from './api'
import type { TipoIdentificacion } from './validaciones'

export interface ValoresPaciente {
  tipo_identificacion: TipoIdentificacion
  identificacion: string
  nombres: string
  apellidos: string
  sexo: string
  fecha_nacimiento: string
  telefono: string
  correo: string
  direccion: string
  representante: string
}

/** Fecha de hoy en Ecuador (AAAA-MM-DD). */
export function hoyEcuador(): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Guayaquil' }).format(new Date())
}

export function valoresDe(p: Paciente): ValoresPaciente {
  return {
    tipo_identificacion: p.tipo_identificacion as TipoIdentificacion,
    identificacion: p.identificacion,
    nombres: p.nombres,
    apellidos: p.apellidos,
    sexo: p.sexo,
    fecha_nacimiento: p.fecha_nacimiento,
    telefono: p.telefono,
    correo: p.correo ?? '',
    direccion: p.direccion ?? '',
    representante: p.representante ?? '',
  }
}

export function valoresVacios(
  tipo: TipoIdentificacion = 'CEDULA',
  identificacion = '',
): ValoresPaciente {
  return {
    tipo_identificacion: tipo,
    identificacion,
    nombres: '',
    apellidos: '',
    sexo: '',
    fecha_nacimiento: '',
    telefono: '',
    correo: '',
    direccion: '',
    representante: '',
  }
}
