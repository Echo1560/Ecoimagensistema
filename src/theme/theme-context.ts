import { createContext, useContext } from 'react'

export type Tema = 'claro' | 'noche' | 'sistema'

export interface EstadoTema {
  /** Elección del usuario (puede ser «sistema»). */
  tema: Tema
  /** Tema efectivo aplicado: claro o noche. */
  efectivo: 'claro' | 'noche'
  cambiarTema: (tema: Tema) => void
}

export const ThemeContext = createContext<EstadoTema | null>(null)

export function useTema(): EstadoTema {
  const valor = useContext(ThemeContext)
  if (!valor) throw new Error('useTema debe usarse dentro de ThemeProvider')
  return valor
}
