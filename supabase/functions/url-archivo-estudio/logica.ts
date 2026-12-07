// Lógica de la Edge Function `url-archivo-estudio` (M3-02): entrega una URL
// firmada de corta duración para ver o descargar un archivo de un estudio
// (bucket privado `estudios`).
//
// 1) Con el JWT del usuario (cliente con la anon key y su Authorization) llama a
//    la RPC `acceder_archivo_estudio`: la BD valida rol y área y deja la fila en
//    `acceso_expediente`. Si falla, se devuelve su error en español tal cual.
// 2) Solo entonces firma la URL con la service role, que es la única que puede
//    leer el bucket (no hay política SELECT para los usuarios).
//
// La URL se devuelve sin dominio (`/storage/v1/object/sign/...`): dentro del
// servidor autoalojado SUPABASE_URL es una dirección interna (p. ej.
// http://kong:8000); el frontend le antepone su VITE_SUPABASE_URL.
//
// Sin imports de Deno ni npm: `index.ts` inyecta los clientes y las variables de
// entorno, y los tests (Vitest) inyectan dobles.

export const BUCKET = 'estudios'
/** Segundos de validez de la URL firmada. */
export const DURACION_URL_SEGUNDOS = 60

interface Resultado<T = unknown> {
  data: T
  error: { code?: string; message?: string; hint?: string; details?: string } | null
}

export interface ArchivoAcceso {
  id: number
  ruta: string
  nombre_original: string
  tipo_mime: string
}

/** Cliente con el JWT del usuario: solo llama a la RPC. */
export interface ClienteUsuario {
  rpc(
    nombre: 'acceder_archivo_estudio',
    args: { p_archivo_id: number },
  ): PromiseLike<Resultado<ArchivoAcceso | null>>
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
  crearClienteUsuario(url: string, anonKey: string, authorization: string): ClienteUsuario
  crearClienteServicio(url: string, serviceKey: string): ClienteServicio
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const CODIGO = /^[A-Z][A-Z0-9_]+$/

function responder(cuerpo: unknown, estado = 200): Response {
  return new Response(JSON.stringify(cuerpo), {
    status: estado,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  })
}

function error(mensaje: string, hint: string, estado: number): Response {
  return responder({ message: mensaje, hint }, estado)
}

/** Estado HTTP para un error de la RPC según su SQLSTATE. */
export function estadoPorSqlstate(codigo: string | undefined): number {
  if (codigo === '42501') return 403
  if (codigo === 'P0002') return 404
  if (codigo === 'PGRST301' || codigo === 'PGRST302') return 401
  return 400
}

/** `{ archivo_id, descargar }` validados, o `null` si el body no sirve. */
export function leerPeticion(cuerpo: unknown): { archivoId: number; descargar: boolean } | null {
  if (typeof cuerpo !== 'object' || cuerpo === null || Array.isArray(cuerpo)) return null
  const c = cuerpo as Record<string, unknown>
  const id = c.archivo_id
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) return null
  if (c.descargar !== undefined && typeof c.descargar !== 'boolean') return null
  return { archivoId: id, descargar: c.descargar === true }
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

export async function manejar(req: Request, entorno: Entorno): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return error('Método no permitido.', 'DATO_INVALIDO', 405)

  const url = entorno.variable('SUPABASE_URL')
  const anon = entorno.variable('SUPABASE_ANON_KEY')
  const service = entorno.variable('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !anon || !service) {
    return error(
      'El sistema no está configurado correctamente. Avise al administrador.',
      'CONFIGURACION',
      500,
    )
  }

  const authorization = req.headers.get('Authorization') ?? ''
  if (!/^Bearer\s+\S+$/i.test(authorization)) {
    return error('Su sesión expiró. Vuelva a iniciar sesión.', 'SESION_EXPIRADA', 401)
  }

  const peticion = leerPeticion(await req.json().catch(() => undefined))
  if (!peticion) {
    return error('La solicitud no tiene un formato válido.', 'DATO_INVALIDO', 400)
  }

  try {
    // 1) Autorizar y registrar el acceso, con el JWT del usuario.
    const usuario = entorno.crearClienteUsuario(url, anon, authorization)
    const { data: archivo, error: errorRpc } = await usuario.rpc('acceder_archivo_estudio', {
      p_archivo_id: peticion.archivoId,
    })
    if (errorRpc) {
      const hint = errorRpc.hint && CODIGO.test(errorRpc.hint) ? errorRpc.hint : null
      const estado = estadoPorSqlstate(errorRpc.code)
      if (estado === 401) {
        return error('Su sesión expiró. Vuelva a iniciar sesión.', 'SESION_EXPIRADA', 401)
      }
      // Con hint de negocio el mensaje está redactado para el usuario (contratos.md §4).
      return hint
        ? error(errorRpc.message ?? '', hint, estado)
        : error('No se pudo obtener el archivo.', 'DESCONOCIDO', estado)
    }
    if (!archivo) return error('No se encontró el archivo.', 'NO_ENCONTRADO', 404)

    // 2) Firmar con la service role.
    const servicio = entorno.crearClienteServicio(url, service)
    const { data: firmada, error: errorFirma } = await servicio.storage
      .from(BUCKET)
      .createSignedUrl(archivo.ruta, DURACION_URL_SEGUNDOS)
    const relativa = firmada ? rutaRelativa(firmada.signedUrl) : null
    if (errorFirma || !relativa) {
      return error(
        'No se pudo abrir el archivo. Intente de nuevo; si persiste, avise al administrador.',
        'ARCHIVO_NO_DISPONIBLE',
        502,
      )
    }

    // `download` se añade aquí y no en createSignedUrl: storage-js codifica el
    // nombre dos veces y estropea tildes, ñ, # y &. No forma parte de la firma.
    return responder({
      url: peticion.descargar
        ? `${relativa}&download=${encodeURIComponent(archivo.nombre_original)}`
        : relativa,
      expira_en: DURACION_URL_SEGUNDOS,
      nombre: archivo.nombre_original,
      tipo_mime: archivo.tipo_mime,
    })
  } catch {
    return error(
      'Ocurrió un error inesperado. Intente de nuevo; si persiste, avise al administrador.',
      'DESCONOCIDO',
      500,
    )
  }
}
