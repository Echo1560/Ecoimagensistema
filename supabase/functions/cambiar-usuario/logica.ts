// Lógica de la Edge Function `cambiar-usuario` (TITA-246): cambio rápido de
// usuario con PIN. La llama la pantalla de bloqueo, sin sesión (el bloqueo
// cierra la sesión anterior).
//
// Acciones (POST JSON):
//   { accion: 'listar', dispositivo }                    → usuarios que iniciaron
//        sesión con contraseña en ese navegador en las últimas 12 h
//   { accion: 'entrar', dispositivo, usuario_id, pin }   → sesión nueva del usuario
//
// El PIN lo verifica la base (bcrypt, 5 intentos, ver la migración
// 20261221150000_cambio_rapido_usuario.sql) con la service role. Solo con el PIN
// correcto se emite la sesión: se genera un enlace mágico con la Admin API (sin
// enviar correo) y se canjea de inmediato. Sin internet funciona igual.
//
// Respuestas: 200 `{ estado: 'OK', sesion: {access_token, refresh_token} }` o
// `{ estado: PIN_INCORRECTO | BLOQUEADO | SIN_PIN | NO_DISPONIBLE, ... }`;
// 400 petición inválida; 405; 500 configuración o error; 502 sesión no emitida.
//
// Sin imports de Deno ni npm: `index.ts` inyecta los clientes y las variables.

interface Resultado<T = unknown> {
  data: T
  error: { code?: string; message?: string } | null
}

/** Cliente con la service role: RPC del PIN y generación del enlace. */
export interface ClienteServicio {
  rpc(nombre: Rpc, args: Record<string, unknown>): PromiseLike<Resultado<unknown>>
  auth: {
    admin: {
      generateLink(datos: {
        type: 'magiclink'
        email: string
      }): PromiseLike<Resultado<{ properties: { hashed_token: string } } | null>>
    }
  }
}

/** Cliente con la anon key: canjea el enlace por una sesión. */
export interface ClienteAuth {
  auth: {
    verifyOtp(datos: {
      type: 'magiclink'
      token_hash: string
    }): PromiseLike<
      Resultado<{ session: { access_token: string; refresh_token: string } | null } | null>
    >
  }
}

export type Rpc = 'usuarios_cambio_rapido' | 'verificar_pin_cambio'

export interface Entorno {
  variable(nombre: string): string | undefined
  crearClienteServicio(url: string, serviceKey: string): ClienteServicio
  crearClienteAuth(url: string, anonKey: string): ClienteAuth
}

export type Peticion =
  | { accion: 'listar'; dispositivo: string }
  | { accion: 'entrar'; dispositivo: string; usuarioId: string; pin: string }

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const DISPOSITIVO = /^[0-9a-f]{64}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const PIN = /^[0-9]{4,6}$/

function responder(cuerpo: unknown, estado = 200): Response {
  return new Response(JSON.stringify(cuerpo), {
    status: estado,
    headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}

function error(mensaje: string, hint: string, estado: number): Response {
  return responder({ message: mensaje, hint }, estado)
}

/** Petición validada, o `null` si el body no sirve. */
export function leerPeticion(cuerpo: unknown): Peticion | null {
  if (typeof cuerpo !== 'object' || cuerpo === null || Array.isArray(cuerpo)) return null
  const c = cuerpo as Record<string, unknown>
  if (typeof c.dispositivo !== 'string' || !DISPOSITIVO.test(c.dispositivo)) return null
  if (c.accion === 'listar') return { accion: 'listar', dispositivo: c.dispositivo }
  if (c.accion !== 'entrar') return null
  if (typeof c.usuario_id !== 'string' || !UUID.test(c.usuario_id)) return null
  // Un PIN con formato inválido es un PIN incorrecto: la base cuenta el fallo.
  const pin = typeof c.pin === 'string' ? c.pin.slice(0, 32) : ''
  return { accion: 'entrar', dispositivo: c.dispositivo, usuarioId: c.usuario_id, pin }
}

export async function manejar(req: Request, entorno: Entorno): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return error('Método no permitido.', 'DATO_INVALIDO', 405)

  const url = entorno.variable('SUPABASE_URL')
  const anon = entorno.variable('SUPABASE_ANON_KEY')
  const service = entorno.variable('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !anon || !service) {
    return error(
      'El servicio no está disponible. Inicie sesión con su contraseña.',
      'CONFIGURACION',
      500,
    )
  }

  const peticion = leerPeticion(await req.json().catch(() => undefined))
  if (!peticion) {
    return error(
      'La solicitud no es válida. Recargue la página e intente de nuevo.',
      'DATO_INVALIDO',
      400,
    )
  }

  try {
    const servicio = entorno.crearClienteServicio(url, service)

    if (peticion.accion === 'listar') {
      const { data, error: e } = await servicio.rpc('usuarios_cambio_rapido', {
        p_dispositivo: peticion.dispositivo,
      })
      if (e || !Array.isArray(data)) {
        return error('No se pudo cargar la lista de usuarios.', 'DESCONOCIDO', 500)
      }
      return responder({ estado: 'OK', usuarios: data })
    }

    const { data, error: e } = await servicio.rpc('verificar_pin_cambio', {
      p_usuario_id: peticion.usuarioId,
      p_dispositivo: peticion.dispositivo,
      p_pin: peticion.pin,
    })
    if (e || typeof data !== 'object' || data === null) {
      return error('No se pudo verificar el PIN. Intente de nuevo.', 'DESCONOCIDO', 500)
    }
    const veredicto = data as { estado?: string; correo?: string; intentos_restantes?: number }
    if (veredicto.estado !== 'OK') {
      // Nada de `correo` ni de datos del usuario fuera del caso OK.
      return responder({
        estado: veredicto.estado,
        ...(veredicto.intentos_restantes !== undefined
          ? { intentos_restantes: veredicto.intentos_restantes }
          : {}),
      })
    }
    if (typeof veredicto.correo !== 'string') {
      return error('No se pudo iniciar la sesión. Use su contraseña.', 'DESCONOCIDO', 502)
    }

    const { data: enlace, error: eEnlace } = await servicio.auth.admin.generateLink({
      type: 'magiclink',
      email: veredicto.correo,
    })
    const hash = enlace?.properties?.hashed_token
    if (eEnlace || !hash) {
      return error('No se pudo iniciar la sesión. Use su contraseña.', 'SESION_NO_EMITIDA', 502)
    }
    const { data: canje, error: eCanje } = await entorno
      .crearClienteAuth(url, anon)
      .auth.verifyOtp({ type: 'magiclink', token_hash: hash })
    const sesion = canje?.session
    if (eCanje || !sesion) {
      return error('No se pudo iniciar la sesión. Use su contraseña.', 'SESION_NO_EMITIDA', 502)
    }
    return responder({
      estado: 'OK',
      sesion: { access_token: sesion.access_token, refresh_token: sesion.refresh_token },
    })
  } catch {
    return error('Ocurrió un error inesperado. Intente de nuevo.', 'DESCONOCIDO', 500)
  }
}
