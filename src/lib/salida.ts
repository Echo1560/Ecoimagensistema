import { createContext, useContext, useEffect, useId } from 'react'

export interface Salida {
  /** Anota o quita una pantalla con cambios sin guardar. */
  marcar: (id: string, conCambios: boolean) => void
  /** Ejecuta la acción; si hay cambios sin guardar, primero pide confirmación. */
  salirCon: (accion: () => void) => void
}

/** Sin el proveedor (pruebas de una pantalla suelta) nada se retiene. */
export const SalidaContext = createContext<Salida>({
  marcar: () => {},
  salirCon: (accion) => accion(),
})

/** Mientras `conCambios` sea cierto, salir de la pantalla pide confirmación (`GuardiaSalida`). */
export function useCambiosSinGuardar(conCambios: boolean): void {
  const { marcar } = useContext(SalidaContext)
  const id = useId()
  useEffect(() => {
    marcar(id, conCambios)
    return () => marcar(id, false)
  }, [marcar, id, conCambios])
}

/** Para lo que descarta lo escrito sin cambiar de ruta: cerrar sesión, ver otra versión… */
export function useSalirCon(): Salida['salirCon'] {
  return useContext(SalidaContext).salirCon
}
