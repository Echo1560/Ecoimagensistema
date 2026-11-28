import { createContext, useContext } from 'react'
import type { Perfil } from './permisos'

export interface EstadoAuth {
  /** true mientras se recupera la sesión y el perfil. */
  cargando: boolean
  perfil: Perfil | null
  iniciarSesion: (correo: string, clave: string) => Promise<void>
  cerrarSesion: () => Promise<void>
}

export const AuthContext = createContext<EstadoAuth | null>(null)

export function useAuth(): EstadoAuth {
  const valor = useContext(AuthContext)
  if (!valor) throw new Error('useAuth debe usarse dentro de AuthProvider')
  return valor
}
