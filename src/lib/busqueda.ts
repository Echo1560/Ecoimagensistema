/** Sin tildes, mayúsculas ni espacios a los lados. */
export function normalizar(texto: string): string {
  return texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()
}

/** Si algún texto contiene lo buscado, sin distinguir tildes ni mayúsculas. Vacío: todo coincide. */
export function coincide(busqueda: string, ...textos: (string | null | undefined)[]): boolean {
  const q = normalizar(busqueda)
  return q === '' || textos.some((t) => t && normalizar(t).includes(q))
}
