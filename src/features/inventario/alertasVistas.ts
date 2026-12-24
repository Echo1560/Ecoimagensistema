/** Las alertas vistas se recuerdan por perfil: un Admin no oculta el aviso a otro. */
const clave = (perfilId: string) => `alertas-inventario-vistas:${perfilId}`

export function leerVistas(perfilId: string): Set<string> {
  try {
    return new Set(JSON.parse(window.localStorage.getItem(clave(perfilId)) ?? '[]') as string[])
  } catch {
    return new Set()
  }
}

export function guardarVistas(perfilId: string, claves: Iterable<string>): void {
  try {
    window.localStorage.setItem(clave(perfilId), JSON.stringify([...claves]))
  } catch {
    // Sin almacenamiento: las alertas vuelven a contar como nuevas en la próxima carga.
  }
}
