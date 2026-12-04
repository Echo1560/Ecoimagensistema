/**
 * Validación del adjunto de la orden médica externa (P-08). Es la primera barrera
 * en el navegador; la obligatoria está en Storage (bucket privado con tipos y
 * tamaño permitidos) y en la BD (formato de ruta y existencia), ver
 * supabase/migrations/20261202220000_adjunto_orden.sql.
 */

export const BUCKET_ADJUNTOS = 'adjuntos-orden'
export const TAMANO_MAXIMO_ADJUNTO = 5 * 1024 * 1024

/** Tipos permitidos y la extensión con la que se guardan (la extensión sale del tipo, no del nombre). */
const EXTENSION_POR_TIPO: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

export const TIPOS_ADJUNTO = Object.keys(EXTENSION_POR_TIPO)
export const ACCEPT_ADJUNTO =
  '.pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp'

/** Mensaje de error en español, o `null` si el archivo se puede subir. */
export function errorAdjunto(archivo: { name: string; type: string; size: number }): string | null {
  if (!(archivo.type in EXTENSION_POR_TIPO)) {
    return 'El adjunto debe ser un PDF o una imagen (JPG, PNG o WEBP).'
  }
  const ext = archivo.name.toLowerCase().split('.').pop() ?? ''
  const permitidas = [EXTENSION_POR_TIPO[archivo.type], archivo.type === 'image/jpeg' ? 'jpeg' : '']
  if (!permitidas.includes(ext)) {
    return 'La extensión del archivo no coincide con su tipo. Use un PDF o una imagen (JPG, PNG o WEBP).'
  }
  if (archivo.size <= 0) return 'El archivo está vacío.'
  if (archivo.size > TAMANO_MAXIMO_ADJUNTO) return 'El adjunto no puede pesar más de 5 MB.'
  return null
}

/** Ruta generada por el sistema: `<uid>/<uuid>.<ext>`. Nunca usa el nombre del archivo. */
export function rutaAdjunto(uid: string, tipo: string, uuid: string): string {
  const ext = EXTENSION_POR_TIPO[tipo]
  if (!ext) throw new Error('Tipo de adjunto no permitido.')
  return `${uid}/${uuid}.${ext}`
}
