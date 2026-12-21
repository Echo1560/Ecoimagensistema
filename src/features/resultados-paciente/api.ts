/**
 * Enlace seguro de resultados (M6-02). Ver docs/enlace-resultados.md.
 *
 * - Personal (Recepción/admin): `crearEnlaceResultado` + `urlEnlaceResultado`
 *   arman el enlace que se envía al paciente (botón de WhatsApp, M6-03).
 * - Página pública (sin sesión): `consultarEnlace`, `abrirEnlace` y
 *   `descargarResultado` llaman a la Edge Function `resultados-paciente`.
 */
import { FunctionsHttpError } from '@supabase/supabase-js'
import { ErrorApp, aErrorApp } from '@/lib/errores'
import { clienteTemporal, llamarRpc } from '@/lib/supabase'
import type { ParametroResultado } from '@/features/estudios/resultados'

export interface EnlaceCreado {
  token: string
  expira_at: string
}

/** Crea un enlace (7 días) a los resultados de una orden. El token solo se ve esta vez. */
export async function crearEnlaceResultado(ordenId: number): Promise<EnlaceCreado> {
  const r = await llamarRpc('crear_enlace_resultado', { p_orden_id: ordenId })
  return r as unknown as EnlaceCreado
}

/**
 * URL pública del enlace en esta misma instalación: `<app>/#/r/<token>`. El
 * token va en el fragmento: el navegador no lo manda al servidor web.
 */
export function urlEnlaceResultado(token: string, ubicacion: Location = window.location): string {
  return `${ubicacion.origin}${ubicacion.pathname}#/r/${token}`
}

export type EstadoEnlace =
  'OK' | 'NO_ENCONTRADO' | 'VENCIDO' | 'BLOQUEADO' | 'FECHA_INCORRECTA' | 'NO_DISPONIBLE'

export interface RespuestaNoValida {
  estado: Exclude<EstadoEnlace, 'OK'>
  bloqueado_hasta?: string
  intentos_restantes?: number
}

export interface ArchivoPublico {
  id: number
  nombre: string
  tipo_mime: string
  tamano_bytes: number
}

export interface EstudioPublico {
  id: number
  servicio: string
  area: string
  listo: boolean
  informe: boolean
  archivos: ArchivoPublico[]
}

export interface OrdenPublica {
  estado: 'OK'
  paciente: string
  orden: string
  fecha: string
  expira_at: string
  estudios: EstudioPublico[]
}

export interface InformePublicoLab {
  estudio_id: number
  version: number
  motivo_correccion: string | null
  validado_at: string
  validado_nombre: string
  validado_registro: string | null
  servicio: string
  orden: string
  paciente: { nombre: string; identificacion: string; sexo: string; edad: string }
  parametros: Pick<
    ParametroResultado,
    | 'codigo'
    | 'nombre'
    | 'tipo'
    | 'unidad'
    | 'rango_minimo'
    | 'rango_maximo'
    | 'rango_texto'
    | 'valor'
    | 'fuera_rango'
    | 'bandera'
  >[]
}

/** Informe redactado de un estudio de imagen (Eco, RX, Dental). `tipo` lo distingue del de laboratorio. */
export interface InformePublicoImagen {
  tipo: 'IMAGEN'
  estudio_id: number
  version: number
  motivo_correccion: string | null
  validado_at: string
  validado_nombre: string
  validado_registro: string | null
  servicio: string
  orden: string
  paciente: { nombre: string; identificacion: string; sexo: string; edad: string }
  titulo: string
  secciones: { titulo: string; texto: string }[]
  conclusion: string
}

export type InformePublico = InformePublicoLab | InformePublicoImagen

export type Descarga =
  | { estado: 'OK'; tipo: 'INFORME'; informe: InformePublico }
  | { estado: 'OK'; tipo: 'ARCHIVO'; url: string; nombre: string; tipo_mime: string | null }

const TOKEN = /^[0-9a-f]{64}$/

export function tokenValido(token: string | undefined): token is string {
  return typeof token === 'string' && TOKEN.test(token)
}

async function llamar<T>(cuerpo: Record<string, unknown>): Promise<T | RespuestaNoValida> {
  let resultado
  try {
    resultado = await clienteTemporal().functions.invoke<T | RespuestaNoValida>(
      'resultados-paciente',
      { body: cuerpo },
    )
  } catch (e) {
    throw aErrorApp(e)
  }
  if (resultado.error) {
    const error: unknown = resultado.error
    if (error instanceof FunctionsHttpError) {
      const json: unknown = await error.context.json().catch(() => null)
      throw aErrorApp(json ?? error)
    }
    throw new ErrorApp('SIN_CONEXION', undefined, error)
  }
  const datos = resultado.data as { estado?: unknown } | null
  if (!datos || typeof datos.estado !== 'string') throw new ErrorApp('DESCONOCIDO')
  return datos as T | RespuestaNoValida
}

export function consultarEnlace(token: string): Promise<{ estado: 'OK' } | RespuestaNoValida> {
  return llamar({ accion: 'estado', token })
}

export function abrirEnlace(
  token: string,
  fechaNacimiento: string,
): Promise<OrdenPublica | RespuestaNoValida> {
  return llamar({ accion: 'abrir', token, fecha_nacimiento: fechaNacimiento })
}

export async function descargarResultado(
  token: string,
  fechaNacimiento: string,
  estudioId: number,
  archivoId?: number,
): Promise<Descarga | RespuestaNoValida> {
  const r = await llamar<Descarga>({
    accion: 'descargar',
    token,
    fecha_nacimiento: fechaNacimiento,
    estudio_id: estudioId,
    archivo_id: archivoId ?? null,
  })
  if (r.estado === 'OK' && r.tipo === 'ARCHIVO') {
    const base = import.meta.env.VITE_SUPABASE_URL as string | undefined
    if (!base) throw new ErrorApp('CONFIGURACION')
    if (!r.url.startsWith('/storage/v1/object/sign/')) throw new ErrorApp('DESCONOCIDO')
    return { ...r, url: new URL(r.url, base).toString() }
  }
  return r
}

/** Mensaje en español para el paciente según el estado del enlace. */
export function mensajeEstado(r: RespuestaNoValida): string {
  switch (r.estado) {
    case 'VENCIDO':
      return 'Enlace vencido, acérquese al centro.'
    case 'BLOQUEADO':
      return r.bloqueado_hasta
        ? `Por seguridad, el enlace está bloqueado temporalmente por varios intentos con una fecha incorrecta. Intente de nuevo después de las ${new Date(
            r.bloqueado_hasta,
          ).toLocaleTimeString('es-EC', {
            timeZone: 'America/Guayaquil',
            hour: '2-digit',
            minute: '2-digit',
          })}.`
        : 'Por seguridad, el enlace quedó bloqueado. Acérquese al centro para retirar sus resultados.'
    case 'FECHA_INCORRECTA':
      return r.intentos_restantes
        ? `La fecha de nacimiento no coincide. Le ${
            r.intentos_restantes === 1
              ? 'queda 1 intento'
              : `quedan ${r.intentos_restantes} intentos`
          } antes de que el enlace se bloquee temporalmente.`
        : 'La fecha de nacimiento no coincide.'
    case 'NO_DISPONIBLE':
      return 'Ese resultado ya no está disponible. Actualice la página.'
    default:
      return 'El enlace no es válido. Revise que lo copió completo o acérquese al centro.'
  }
}
