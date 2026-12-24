import { createContext, useContext } from 'react'

/** Capa de los desplegables. Dentro de un diálogo suben con él; si no, quedarían tapados. */
export const CapaDesplegable = createContext('z-desplegable')

export function useCapaDesplegable(): string {
  return useContext(CapaDesplegable)
}
