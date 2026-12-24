/** Lleva el foco al primer campo con error. Se llama cuando los errores ya están pintados. */
export function enfocarPrimerError(formulario: HTMLElement | null): boolean {
  const campo = formulario?.querySelector<HTMLElement>('[aria-invalid="true"]')
  campo?.focus()
  return Boolean(campo)
}
