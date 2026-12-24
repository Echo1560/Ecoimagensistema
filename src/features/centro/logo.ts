/**
 * Logo del centro (TITA-241). El archivo elegido (PNG, JPG o SVG) se dibuja en
 * un canvas y se guarda como DOS PNG: a color (impresos A4) y en blanco y negro
 * (papel térmico de 80 mm). Así un SVG nunca llega tal cual a Storage: el
 * bucket `centro` solo acepta PNG.
 */

export const TIPOS_LOGO = ['image/png', 'image/jpeg', 'image/svg+xml'] as const
export const ACCEPT_LOGO = '.png,.jpg,.jpeg,.svg,image/png,image/jpeg,image/svg+xml'
/** Tamaño máximo del archivo elegido (el PNG resultante también cabe en el bucket: 512 KB). */
export const TAMANO_MAXIMO_LOGO = 2 * 1024 * 1024
/** Lado mayor del PNG guardado, en píxeles. */
export const LADO_MAXIMO_LOGO = 600

/** Mensaje en español, o `null` si el archivo sirve como logo. */
export function errorArchivoLogo(archivo: {
  name: string
  type: string
  size: number
}): string | null {
  if (!(TIPOS_LOGO as readonly string[]).includes(archivo.type)) {
    return 'El logo debe ser una imagen PNG, JPG o SVG.'
  }
  if (archivo.size <= 0) return 'El archivo está vacío.'
  if (archivo.size > TAMANO_MAXIMO_LOGO) return 'El logo no puede pesar más de 2 MB.'
  return null
}

/** Tamaño final conservando la proporción, sin agrandar. */
export function medidasLogo(ancho: number, alto: number, maximo = LADO_MAXIMO_LOGO) {
  const escala = Math.min(1, maximo / Math.max(ancho, alto, 1))
  return {
    ancho: Math.max(1, Math.round(ancho * escala)),
    alto: Math.max(1, Math.round(alto * escala)),
  }
}

/**
 * Pasa los píxeles RGBA a blanco y negro puro, en el mismo arreglo. Lo
 * transparente cuenta como blanco (el papel); el resto se decide por la
 * luminancia contra `umbral`.
 */
export function aMonocromo(pixeles: Uint8ClampedArray, umbral = 160): Uint8ClampedArray {
  for (let i = 0; i < pixeles.length; i += 4) {
    const alfa = (pixeles[i + 3] ?? 255) / 255
    // Mezcla con fondo blanco antes de medir.
    const r = (pixeles[i] ?? 0) * alfa + 255 * (1 - alfa)
    const g = (pixeles[i + 1] ?? 0) * alfa + 255 * (1 - alfa)
    const b = (pixeles[i + 2] ?? 0) * alfa + 255 * (1 - alfa)
    const luz = 0.299 * r + 0.587 * g + 0.114 * b
    const v = luz < umbral ? 0 : 255
    pixeles[i] = v
    pixeles[i + 1] = v
    pixeles[i + 2] = v
    pixeles[i + 3] = 255
  }
  return pixeles
}

function cargarImagen(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('imagen'))
    img.src = url
  })
}

function aPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('png'))), 'image/png')
  })
}

/**
 * Convierte el archivo a los dos PNG. Un SVG se carga como imagen (`<img>`
 * no ejecuta scripts ni pide recursos externos) y se rasteriza.
 */
export async function convertirLogo(archivo: File): Promise<{ color: Blob; mono: Blob }> {
  const url = URL.createObjectURL(archivo)
  try {
    const img = await cargarImagen(url)
    const { ancho, alto } = medidasLogo(img.naturalWidth || 300, img.naturalHeight || 300)
    const canvas = document.createElement('canvas')
    canvas.width = ancho
    canvas.height = alto
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('canvas')
    ctx.drawImage(img, 0, 0, ancho, alto)
    const color = await aPng(canvas)
    const datos = ctx.getImageData(0, 0, ancho, alto)
    aMonocromo(datos.data)
    ctx.putImageData(datos, 0, 0)
    const mono = await aPng(canvas)
    return { color, mono }
  } finally {
    URL.revokeObjectURL(url)
  }
}
