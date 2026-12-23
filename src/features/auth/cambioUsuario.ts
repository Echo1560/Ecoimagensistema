/**
 * Cambio rápido de usuario con PIN (TITA-246). Contrato: docs/cambio-rapido-usuario.md.
 * El PIN solo viaja al servidor por HTTPS/red local y nunca se guarda en el navegador.
 */
import { ErrorApp, aErrorApp } from '@/lib/errores'
import { clienteSupabase, llamarRpc } from '@/lib/supabase'

const CLAVE_DISPOSITIVO = 'dispositivo-usuario'

export interface UsuarioTarjeta {
  id: string
  nombre: string
  rol: string
  area: string | null
  pin_definido: boolean
  bloqueado: boolean
  expira_at: string
}

export interface EstadoPin {
  pin_definido: boolean
  bloqueado: boolean
  sesion_con_contrasena: boolean
}

export type ResultadoEntrada =
  | { estado: 'OK' }
  | { estado: 'PIN_INCORRECTO'; intentos_restantes: number }
  | { estado: 'BLOQUEADO' | 'SIN_PIN' | 'NO_DISPONIBLE' }

function aHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

/** Secreto aleatorio de este navegador (64 hex). Se crea la primera vez. */
export function secretoDispositivo(crear = true): string | null {
  try {
    const guardado = window.localStorage.getItem(CLAVE_DISPOSITIVO)
    if (guardado && /^[0-9a-f]{64}$/.test(guardado)) return guardado
    if (!crear) return null
    const nuevo = aHex(crypto.getRandomValues(new Uint8Array(32)))
    window.localStorage.setItem(CLAVE_DISPOSITIVO, nuevo)
    return nuevo
  } catch {
    return null
  }
}

/** Tras iniciar sesión con contraseña. Si falla, el inicio de sesión sigue valiendo. */
export async function registrarDispositivo(): Promise<void> {
  const secreto = secretoDispositivo()
  if (!secreto) return
  try {
    await llamarRpc('registrar_dispositivo', { p_dispositivo: secreto })
  } catch {
    // Sin registro no habrá tarjeta de PIN; el ingreso con contraseña no se afecta.
  }
}

/** Al cerrar sesión del todo (no al bloquear). */
export async function olvidarDispositivo(): Promise<void> {
  const secreto = secretoDispositivo(false)
  if (!secreto) return
  try {
    await llamarRpc('olvidar_dispositivo', { p_dispositivo: secreto })
  } catch {
    // Cerrar sesión debe funcionar aunque no haya red.
  }
}

/** Bloquear: cierra la sesión sin olvidar el navegador; el sitio muestra la pantalla de bloqueo. */
export async function bloquearSesion(): Promise<void> {
  await clienteSupabase().auth.signOut({ scope: 'local' })
}

async function llamarFuncion<T>(cuerpo: Record<string, unknown>): Promise<T> {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
  const clave = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
  if (!url || !clave) throw new ErrorApp('CONFIGURACION')
  let respuesta: Response
  try {
    respuesta = await fetch(`${url.replace(/\/$/, '')}/functions/v1/cambiar-usuario`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: clave,
        Authorization: `Bearer ${clave}`,
      },
      body: JSON.stringify(cuerpo),
    })
  } catch (e) {
    throw aErrorApp(e)
  }
  if (!respuesta.ok) throw new ErrorApp('DESCONOCIDO')
  return (await respuesta.json()) as T
}

export async function listarUsuarios(): Promise<UsuarioTarjeta[]> {
  const dispositivo = secretoDispositivo(false)
  if (!dispositivo) return []
  const r = await llamarFuncion<{ estado: string; usuarios?: UsuarioTarjeta[] }>({
    accion: 'listar',
    dispositivo,
  })
  return r.estado === 'OK' ? (r.usuarios ?? []) : []
}

/** Verifica el PIN en el servidor; con OK deja la sesión nueva iniciada. */
export async function entrarConPin(usuarioId: string, pin: string): Promise<ResultadoEntrada> {
  const dispositivo = secretoDispositivo(false)
  if (!dispositivo) return { estado: 'NO_DISPONIBLE' }
  const r = await llamarFuncion<
    ResultadoEntrada & { sesion?: { access_token: string; refresh_token: string } }
  >({ accion: 'entrar', dispositivo, usuario_id: usuarioId, pin })
  if (r.estado !== 'OK') return r
  if (!r.sesion) throw new ErrorApp('DESCONOCIDO')
  const { error } = await clienteSupabase().auth.setSession(r.sesion)
  if (error) throw aErrorApp(error)
  return { estado: 'OK' }
}

export const estadoPin = async () => (await llamarRpc('estado_pin')) as unknown as EstadoPin
export const definirPin = (pin: string) => llamarRpc('definir_pin', { p_pin: pin })
export const quitarPin = () => llamarRpc('quitar_pin')
