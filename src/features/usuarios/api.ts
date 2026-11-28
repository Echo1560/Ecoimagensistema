import { FunctionsHttpError } from '@supabase/supabase-js'
import { ErrorApp, aErrorApp } from '@/lib/errores'
import { clienteSupabase, resolver } from '@/lib/supabase'
import type { Perfil } from '@/features/auth/permisos'

export interface Area {
  codigo: string
  nombre: string
}

export interface DatosUsuario {
  nombre: string
  rol: string
  area: string | null
  registro_profesional: string | null
}

export type AccionUsuario =
  | ({ accion: 'crear'; correo: string; clave: string } & DatosUsuario)
  | ({ accion: 'editar'; id: string } & DatosUsuario)
  | { accion: 'activar' | 'desactivar'; id: string }

export function listarUsuarios(): Promise<Perfil[]> {
  return resolver(clienteSupabase().from('perfil_usuario').select('*').order('nombre'))
}

export function listarAreas(): Promise<Area[]> {
  return resolver(clienteSupabase().from('area').select('codigo, nombre').order('nombre'))
}

/**
 * Invoca la Edge Function `admin-usuarios` (la única que usa la service role).
 * Respeta el mensaje en español que devuelve la función ({ message, hint }).
 */
export async function administrarUsuario(accion: AccionUsuario): Promise<void> {
  let resultado
  try {
    resultado = await clienteSupabase().functions.invoke('admin-usuarios', { body: accion })
  } catch (e) {
    throw aErrorApp(e)
  }
  if (!resultado.error) return
  const error: unknown = resultado.error
  if (error instanceof FunctionsHttpError) {
    const cuerpo: unknown = await error.context.json().catch(() => null)
    throw aErrorApp(cuerpo ?? error)
  }
  throw new ErrorApp('SIN_CONEXION', undefined, error)
}
