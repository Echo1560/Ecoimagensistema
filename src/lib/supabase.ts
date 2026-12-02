/**
 * Cliente Supabase tipado y helpers para llamar a la API con errores en español.
 * Ver docs/contratos.md.
 */

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/db'
import { ErrorApp, aErrorApp } from './errores'

export type ClienteSupabase = SupabaseClient<Database>

type Rpcs = Database['public']['Functions']
export type NombreRpc = keyof Rpcs & string
export type ArgsRpc<N extends NombreRpc> = Rpcs[N] extends { Args: infer A } ? A : never
export type RetornoRpc<N extends NombreRpc> = Rpcs[N] extends { Returns: infer R } ? R : never

let cliente: ClienteSupabase | undefined

/**
 * Cliente único de la aplicación. Se crea al primer uso para que la app (y los
 * tests) carguen aunque falten las variables de entorno.
 */
export function clienteSupabase(): ClienteSupabase {
  if (cliente) return cliente

  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
  if (!url || !anonKey) {
    throw new ErrorApp('CONFIGURACION')
  }

  cliente = createClient<Database>(url, anonKey, {
    auth: { persistSession: true, autoRefreshToken: true },
  })
  return cliente
}

/**
 * Cliente aparte, sin sesión persistente, para una autorización puntual con las
 * credenciales de otra persona (p. ej. el Admin autoriza un descuento). No toca
 * la sesión de quien está en la ventanilla.
 */
export function clienteTemporal(): ClienteSupabase {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
  if (!url || !anonKey) throw new ErrorApp('CONFIGURACION')
  return createClient<Database>(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
}

/** Solo para tests: descarta el cliente creado. */
export function reiniciarClienteSupabase(): void {
  cliente = undefined
}

interface RespuestaSupabase<T> {
  data: T | null
  error: unknown
}

/**
 * Espera una consulta de supabase-js y devuelve `data`, o lanza `ErrorApp` con
 * un mensaje en español (también si la red falla).
 *
 *   const areas = await resolver(clienteSupabase().from('area').select('*'))
 */
export async function resolver<T>(consulta: PromiseLike<RespuestaSupabase<T>>): Promise<T> {
  let respuesta: RespuestaSupabase<T>
  try {
    respuesta = await consulta
  } catch (e) {
    throw aErrorApp(e)
  }
  if (respuesta.error) throw aErrorApp(respuesta.error)
  return respuesta.data as T
}

/**
 * Llama a una RPC pública tipada. Lanza `ErrorApp` con el mensaje en español
 * definido en SQL (`hint` = código) o uno genérico.
 *
 *   await llamarRpc('cobrar_orden', { p_orden_id: 1 })
 */
export function llamarRpc<N extends NombreRpc>(
  nombre: N,
  ...args: ArgsRpc<N> extends Record<string, never> | undefined ? [] : [ArgsRpc<N>]
): Promise<RetornoRpc<N>> {
  // supabase-js no infiere bien con un nombre genérico; el tipo lo garantiza la firma.
  const rpc = clienteSupabase().rpc as unknown as (
    n: string,
    a?: unknown,
  ) => PromiseLike<RespuestaSupabase<RetornoRpc<N>>>
  return resolver(rpc.call(clienteSupabase(), nombre, args[0]))
}
