import { useState } from 'react'

/** Lleva el foco al primer campo con error. Se llama cuando los errores ya están pintados. */
export function enfocarPrimerError(formulario: HTMLElement | null): boolean {
  const campo = formulario?.querySelector<HTMLElement>('[aria-invalid="true"]')
  campo?.focus()
  return Boolean(campo)
}

/**
 * Estado de un formulario que se abre en un diálogo. Los valores siguen ahí al cerrarlo, para que
 * no cambie mientras se desvanece. `T` debe poder compararse como JSON (sin `Set` ni `Map`).
 */
export function useFormularioDialogo<T extends object>(vacio: T) {
  const [abierto, setAbierto] = useState(false)
  const [inicial, setInicial] = useState(vacio)
  const [valores, setValores] = useState(vacio)
  return {
    abierto,
    valores,
    conCambios: JSON.stringify(valores) !== JSON.stringify(inicial),
    abrir: (nuevos: T) => {
      setInicial(nuevos)
      setValores(nuevos)
      setAbierto(true)
    },
    cerrar: () => setAbierto(false),
    cambiar: (cambios: Partial<T>) => setValores((v) => ({ ...v, ...cambios })),
  }
}
