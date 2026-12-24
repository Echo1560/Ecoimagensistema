/**
 * Datos del centro y membrete (TITA-241). Ver docs/contratos.md
 * («Datos del centro») y supabase/migrations/20261220140000_datos_centro.sql.
 */
import { ErrorApp } from '@/lib/errores'
import { clienteSupabase, llamarRpc } from '@/lib/supabase'
import { convertirLogo, errorArchivoLogo } from './logo'

export const BUCKET_CENTRO = 'centro'

export interface DatosCentro {
  nombre_comercial: string
  razon_social: string | null
  ruc: string | null
  direccion: string | null
  telefonos: string | null
  correo: string | null
  logo_ruta: string | null
  logo_mono_ruta: string | null
}

/**
 * Lo que se imprimía antes de TITA-241. Se usa mientras cargan los datos o si
 * no se pueden leer: un impreso nunca sale sin encabezado.
 */
export const DATOS_CENTRO_INICIALES: DatosCentro = {
  nombre_comercial: 'Ecoimagen Rocafuerte',
  razon_social: null,
  ruc: null,
  direccion: null,
  telefonos: null,
  correo: null,
  logo_ruta: null,
  logo_mono_ruta: null,
}

export async function obtenerDatosCentro(): Promise<DatosCentro> {
  const datos = (await llamarRpc('datos_centro')) as unknown as DatosCentro | null
  return datos ?? DATOS_CENTRO_INICIALES
}

export type CambiosCentro = Omit<DatosCentro, 'logo_mono_ruta'>

export async function actualizarDatosCentro(c: CambiosCentro): Promise<DatosCentro> {
  // Los opcionales vacíos se omiten: la RPC los guarda como «sin dato».
  const o = (v: string | null) => (v && v.trim() ? v.trim() : undefined)
  return (await llamarRpc('actualizar_datos_centro', {
    p_nombre_comercial: c.nombre_comercial.trim(),
    p_razon_social: o(c.razon_social),
    p_ruc: o(c.ruc),
    p_direccion: o(c.direccion),
    p_telefonos: o(c.telefonos),
    p_correo: o(c.correo),
    p_logo_ruta: o(c.logo_ruta),
  })) as unknown as DatosCentro
}

/** URL pública del logo. En la instalación local la sirve el Storage del centro: no necesita internet. */
export function urlLogo(ruta: string | null): string | null {
  if (!ruta) return null
  try {
    return clienteSupabase().storage.from(BUCKET_CENTRO).getPublicUrl(ruta).data.publicUrl
  } catch {
    // Sin configuración no hay logo, pero el impreso sale igual.
    return null
  }
}

/**
 * Convierte y sube el logo (a color y en blanco y negro). Devuelve la ruta del
 * PNG a color; se guarda al llamar a `actualizarDatosCentro`.
 */
export async function subirLogo(archivo: File): Promise<string> {
  const error = errorArchivoLogo(archivo)
  if (error) throw new ErrorApp('DATO_INVALIDO', error)
  let png: { color: Blob; mono: Blob }
  try {
    png = await convertirLogo(archivo)
  } catch (e) {
    throw new ErrorApp('DATO_INVALIDO', 'No se pudo leer la imagen. Pruebe con otro archivo.', e)
  }
  const id = crypto.randomUUID()
  const ruta = `logo/${id}.png`
  const bucket = clienteSupabase().storage.from(BUCKET_CENTRO)
  try {
    for (const [r, blob] of [
      [ruta, png.color],
      [`logo/${id}-mono.png`, png.mono],
    ] as const) {
      const { error: e } = await bucket.upload(r, blob, { contentType: 'image/png', upsert: false })
      if (e) throw e
    }
  } catch (e) {
    throw new ErrorApp(
      'DATO_INVALIDO',
      'No se pudo subir el logo. Use una imagen más pequeña e intente de nuevo.',
      e,
    )
  }
  return ruta
}

/** Espera a que una imagen esté en caché (máximo `ms`), para que salga en el impreso. */
function precargar(url: string, ms = 3000): Promise<boolean> {
  return new Promise((resolve) => {
    const img = new Image()
    const t = setTimeout(() => resolve(false), ms)
    img.onload = () => {
      clearTimeout(t)
      resolve(true)
    }
    img.onerror = () => {
      clearTimeout(t)
      resolve(false)
    }
    img.src = url
  })
}

/**
 * Datos frescos para imprimir: se leen en cada impresión, así un cambio sale
 * en el siguiente recibo sin recargar la app. Si fallan, se usa el nombre de
 * siempre; si el logo no carga, el impreso sale sin logo.
 */
export async function membreteParaImprimir(): Promise<DatosCentro> {
  let datos: DatosCentro
  try {
    datos = await obtenerDatosCentro()
  } catch {
    return DATOS_CENTRO_INICIALES
  }
  const urls = [urlLogo(datos.logo_ruta), urlLogo(datos.logo_mono_ruta)].filter(
    (u): u is string => u !== null,
  )
  const ok = await Promise.all(urls.map((u) => precargar(u)))
  if (ok.includes(false)) return { ...datos, logo_ruta: null, logo_mono_ruta: null }
  return datos
}
