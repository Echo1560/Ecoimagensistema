// Lógica de la Edge Function `resultados-paciente` (M6-02, TITA-174): la usa la
// página pública de resultados (`/#/r/<token>`), sin sesión.
//
// Acciones (POST JSON):
//   { accion: 'estado', token }                        → ¿el enlace sirve?
//   { accion: 'abrir', token, fecha_nacimiento }       → estudios de la orden
//   { accion: 'descargar', token, fecha_nacimiento, estudio_id, archivo_id? }
//       sin archivo_id: informe de laboratorio vigente (lo imprime la página)
//       con archivo_id: URL firmada de 60 s del archivo (bucket privado)
//
// Toda la validación (token, fecha de nacimiento, vencimiento, bloqueo tras 5
// intentos) y el registro de la descarga los hace la base de datos en las RPC
// públicas (rol anon): esta función las llama con la anon key. La service role
// se usa solo para firmar la ruta que la RPC devolvió después de validar.
//
// Respuestas: 200 con `{ estado, ... }` para todo resultado de negocio
// (OK, NO_ENCONTRADO, VENCIDO, BLOQUEADO, FECHA_INCORRECTA, NO_DISPONIBLE);
// 400 petición inválida; 405; 500 configuración / error; 502 firma fallida.
//
// Sin imports de Deno ni npm: `index.ts` inyecta los clientes y las variables.

export const BUCKET = 'estudios'
/** Segundos de validez de la URL firmada. */
export const DURACION_URL_SEGUNDOS = 60

interface Resultado<T = unknown> {
  data: T
  error: { code?: string; message?: string; hint?: string } | null
}

export type Rpc = 'estado_enlace_resultado' | 'abrir_enlace_resultado' | 'descargar_resultado'

/** Cliente con la anon key (sin sesión): solo llama a las RPC públicas. */
export interface ClientePublico {
  rpc(nombre: Rpc, args: Record<string, unknown>): PromiseLike<Resultado<unknown>>
}

/** Cliente con la service role: solo firma URLs. */
export interface ClienteServicio {
  storage: {
    from(bucket: string): {
      createSignedUrl(
        ruta: string,
        segundos: number,
      ): PromiseLike<Resultado<{ signedUrl: string } | null>>
    }
  }
}

export interface Entorno {
  variable(nombre: string): string | undefined
  crearClientePublico(url: string, anonKey: string): ClientePublico
  crearClienteServicio(url: string, serviceKey: string): ClienteServicio
}

export type Peticion =
  | { accion: 'estado'; token: string }
  | { accion: 'abrir'; token: string; fechaNacimiento: string }
  | {
      accion: 'descargar'
      token: string
      fechaNacimiento: string
      estudioId: number
      archivoId: number | null
    }

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const TOKEN = /^[0-9a-f]{64}$/

function responder(cuerpo: unknown, estado = 200): Response {
  return new Response(JSON.stringify(cuerpo), {
    status: estado,
    headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}

function error(mensaje: string, hint: string, estado: number): Response {
  return responder({ message: mensaje, hint }, estado)
}

/** AAAA-MM-DD de una fecha que existe en el calendario. */
export function fechaValida(valor: unknown): valor is string {
  if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false
  const d = new Date(`${valor}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === valor
}

function idValido(valor: unknown): valor is number {
  return typeof valor === 'number' && Number.isSafeInteger(valor) && valor > 0
}

/** Petición validada, o `null` si el body no sirve. */
export function leerPeticion(cuerpo: unknown): Peticion | null {
  if (typeof cuerpo !== 'object' || cuerpo === null || Array.isArray(cuerpo)) return null
  const c = cuerpo as Record<string, unknown>
  if (typeof c.token !== 'string' || !TOKEN.test(c.token)) return null
  const token = c.token
  if (c.accion === 'estado') return { accion: 'estado', token }
  if (!fechaValida(c.fecha_nacimiento)) return null
  const fechaNacimiento = c.fecha_nacimiento
  if (c.accion === 'abrir') return { accion: 'abrir', token, fechaNacimiento }
  if (c.accion === 'descargar') {
    if (!idValido(c.estudio_id)) return null
    if (c.archivo_id !== undefined && c.archivo_id !== null && !idValido(c.archivo_id)) return null
    return {
      accion: 'descargar',
      token,
      fechaNacimiento,
      estudioId: c.estudio_id,
      archivoId: idValido(c.archivo_id) ? c.archivo_id : null,
    }
  }
  return null
}

/** Ruta relativa `/storage/v1/object/sign/...?token=...` de una URL firmada. */
export function rutaRelativa(urlFirmada: string): string | null {
  let u: URL
  try {
    u = new URL(urlFirmada)
  } catch {
    return null
  }
  if (!u.pathname.startsWith(`/storage/v1/object/sign/${BUCKET}/`)) return null
  if (!u.searchParams.get('token')) return null
  return u.pathname + u.search
}

function llamada(p: Peticion): { rpc: Rpc; args: Record<string, unknown> } {
  switch (p.accion) {
    case 'estado':
      return { rpc: 'estado_enlace_resultado', args: { p_token: p.token } }
    case 'abrir':
      return {
        rpc: 'abrir_enlace_resultado',
        args: { p_token: p.token, p_fecha_nacimiento: p.fechaNacimiento },
      }
    default:
      return {
        rpc: 'descargar_resultado',
        args: {
          p_token: p.token,
          p_fecha_nacimiento: p.fechaNacimiento,
          p_estudio_id: p.estudioId,
          p_archivo_id: p.archivoId,
        },
      }
  }
}

export async function manejar(req: Request, entorno: Entorno): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return error('Método no permitido.', 'DATO_INVALIDO', 405)

  const url = entorno.variable('SUPABASE_URL')
  const anon = entorno.variable('SUPABASE_ANON_KEY')
  const service = entorno.variable('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !anon || !service) {
    return error(
      'El servicio no está disponible en este momento. Intente más tarde o acérquese al centro.',
      'CONFIGURACION',
      500,
    )
  }

  const peticion = leerPeticion(await req.json().catch(() => undefined))
  if (!peticion) {
    return error(
      'El enlace o los datos no son válidos. Revise que copió el enlace completo.',
      'DATO_INVALIDO',
      400,
    )
  }

  try {
    const { rpc, args } = llamada(peticion)
    const { data, error: errorRpc } = await entorno.crearClientePublico(url, anon).rpc(rpc, args)
    if (errorRpc || typeof data !== 'object' || data === null) {
      return error(
        'No se pudo consultar sus resultados. Intente de nuevo en unos minutos.',
        'DESCONOCIDO',
        500,
      )
    }
    const respuesta = data as Record<string, unknown>
    if (respuesta.estado !== 'OK' || respuesta.tipo !== 'ARCHIVO') return responder(respuesta)

    // Archivo: firmar la ruta (la RPC ya validó y registró la descarga).
    const ruta = respuesta.ruta
    const nombre = typeof respuesta.nombre === 'string' ? respuesta.nombre : 'resultado'
    const { data: firmada, error: errorFirma } =
      typeof ruta === 'string'
        ? await entorno
            .crearClienteServicio(url, service)
            .storage.from(BUCKET)
            .createSignedUrl(ruta, DURACION_URL_SEGUNDOS)
        : { data: null, error: { message: 'sin ruta' } }
    const relativa = firmada ? rutaRelativa(firmada.signedUrl) : null
    if (errorFirma || !relativa) {
      return error(
        'No se pudo preparar el archivo. Intente de nuevo; si persiste, acérquese al centro.',
        'ARCHIVO_NO_DISPONIBLE',
        502,
      )
    }
    // `download` se añade aquí (storage-js codificaría el nombre dos veces).
    return responder({
      estado: 'OK',
      tipo: 'ARCHIVO',
      url: `${relativa}&download=${encodeURIComponent(nombre)}`,
      expira_en: DURACION_URL_SEGUNDOS,
      nombre,
      tipo_mime: respuesta.tipo_mime ?? null,
    })
  } catch {
    return error(
      'Ocurrió un error inesperado. Intente de nuevo en unos minutos.',
      'DESCONOCIDO',
      500,
    )
  }
}
