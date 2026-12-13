/**
 * Archivos de estudios (M3-02): informes PDF e imágenes de Ecografía, Rayos X y
 * Dental en el bucket privado `estudios`.
 *
 *  - `subirArchivoEstudio`: valida, sube a `<estudio_id>/<uuid>.<ext>` y lo
 *    registra en `archivo_estudio` (RPC `registrar_archivo_estudio`).
 *  - `listarArchivosEstudio`: archivos de un estudio (la RLS filtra por rol y área).
 *  - `urlArchivoEstudio`: URL firmada de 60 s. Pasa por la Edge Function
 *    `url-archivo-estudio`, que registra el acceso en `acceso_expediente` antes
 *    de firmar. No hay otra vía: el bucket no tiene política de lectura.
 *
 * La validación de aquí es la primera barrera; las obligatorias están en Storage
 * (tipos y tamaño del bucket) y en la BD. Ver
 * supabase/migrations/20261205120000_archivo_estudio.sql y docs/almacenamiento.md.
 */

import { FunctionsHttpError } from '@supabase/supabase-js'
import { ErrorApp, aErrorApp } from './errores'
import { clienteSupabase, llamarRpc, resolver } from './supabase'

export const BUCKET_ESTUDIOS = 'estudios'
export const TAMANO_MAXIMO_ARCHIVO_ESTUDIO = 20 * 1024 * 1024

/** Tipos permitidos y la extensión con la que se guardan (sale del tipo, no del nombre). */
const EXTENSION_POR_TIPO: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
}

export const TIPOS_ARCHIVO_ESTUDIO = Object.keys(EXTENSION_POR_TIPO)
export const ACCEPT_ARCHIVO_ESTUDIO = '.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png'

export interface ArchivoEstudio {
  id: number
  estudio_id: number
  ruta: string
  nombre_original: string
  tipo_mime: string
  tamano_bytes: number
  created_at: string
  created_by: string
}

export interface UrlArchivo {
  /** URL absoluta, válida `expira_en` segundos. */
  url: string
  expira_en: number
  nombre: string
  tipo_mime: string
}

/** Mensaje de error en español, o `null` si el archivo se puede subir. */
export function errorArchivoEstudio(archivo: {
  name: string
  type: string
  size: number
}): string | null {
  if (!(archivo.type in EXTENSION_POR_TIPO)) {
    return 'El archivo debe ser un PDF o una imagen JPG o PNG.'
  }
  const ext = archivo.name.trim().toLowerCase().split('.').pop() ?? ''
  const permitidas = [EXTENSION_POR_TIPO[archivo.type], archivo.type === 'image/jpeg' ? 'jpeg' : '']
  if (!permitidas.includes(ext)) {
    return 'La extensión del archivo no coincide con su tipo. Use un PDF o una imagen JPG o PNG.'
  }
  if (archivo.size <= 0) return 'El archivo está vacío.'
  if (archivo.size > TAMANO_MAXIMO_ARCHIVO_ESTUDIO) {
    return 'El archivo no puede pesar más de 20 MB.'
  }
  if (archivo.name.trim().length > 255) {
    return 'El nombre del archivo es demasiado largo (máximo 255 caracteres).'
  }
  return null
}

/** Ruta generada por el sistema: `<estudio_id>/<uuid>.<ext>`. Nunca usa el nombre del archivo. */
export function rutaArchivoEstudio(estudioId: number, tipo: string, uuid: string): string {
  const ext = EXTENSION_POR_TIPO[tipo]
  if (!ext) throw new Error('Tipo de archivo no permitido.')
  if (!Number.isSafeInteger(estudioId) || estudioId <= 0) throw new Error('Estudio no válido.')
  return `${estudioId}/${uuid}.${ext}`
}

/**
 * Sube un archivo al estudio y lo registra. Si el registro falla, el objeto
 * subido queda sin usar (no se reintenta la subida al reintentar el registro:
 * llame de nuevo a `subirArchivoEstudio` con el mismo archivo).
 */
export async function subirArchivoEstudio(
  estudioId: number,
  archivo: File,
): Promise<ArchivoEstudio> {
  const error = errorArchivoEstudio(archivo)
  if (error) throw new ErrorApp('DATO_INVALIDO', error)
  const ruta = rutaArchivoEstudio(estudioId, archivo.type, crypto.randomUUID())
  try {
    const { error: e } = await clienteSupabase()
      .storage.from(BUCKET_ESTUDIOS)
      .upload(ruta, archivo, { contentType: archivo.type, upsert: false })
    if (e) throw e
  } catch (e) {
    throw new ErrorApp(
      'DATO_INVALIDO',
      'No se pudo subir el archivo. Verifique que sea un PDF, JPG o PNG de hasta 20 MB e intente de nuevo.',
      e,
    )
  }
  return (await llamarRpc('registrar_archivo_estudio', {
    p_estudio_id: estudioId,
    p_ruta: ruta,
    p_nombre_original: archivo.name.trim(),
  })) as unknown as ArchivoEstudio
}

/** Archivos de un estudio, del más antiguo al más reciente. */
export function listarArchivosEstudio(estudioId: number): Promise<ArchivoEstudio[]> {
  return resolver(
    clienteSupabase()
      .from('archivo_estudio')
      .select('*')
      .eq('estudio_id', estudioId)
      .order('created_at')
      .order('id'),
  )
}

/** Archivos de varios estudios en una sola consulta, agrupados por estudio. */
export async function listarArchivosEstudios(
  estudioIds: number[],
): Promise<Record<number, ArchivoEstudio[]>> {
  const porEstudio: Record<number, ArchivoEstudio[]> = {}
  if (estudioIds.length === 0) return porEstudio
  const filas = await resolver(
    clienteSupabase()
      .from('archivo_estudio')
      .select('*')
      .in('estudio_id', estudioIds)
      .order('created_at')
      .order('id'),
  )
  for (const f of filas) (porEstudio[f.estudio_id] ??= []).push(f)
  return porEstudio
}

/**
 * URL firmada (60 s) para ver o descargar un archivo. Cada llamada queda en
 * `acceso_expediente`. Con `descargar` el navegador lo baja con su nombre original.
 */
export async function urlArchivoEstudio(
  archivoId: number,
  opciones: { descargar?: boolean } = {},
): Promise<UrlArchivo> {
  const base = import.meta.env.VITE_SUPABASE_URL as string | undefined
  if (!base) throw new ErrorApp('CONFIGURACION')
  let resultado
  try {
    resultado = await clienteSupabase().functions.invoke<UrlArchivo>('url-archivo-estudio', {
      body: { archivo_id: archivoId, descargar: opciones.descargar === true },
    })
  } catch (e) {
    throw aErrorApp(e)
  }
  if (resultado.error) {
    const error: unknown = resultado.error
    if (error instanceof FunctionsHttpError) {
      const cuerpo: unknown = await error.context.json().catch(() => null)
      throw aErrorApp(cuerpo ?? error)
    }
    throw new ErrorApp('SIN_CONEXION', undefined, error)
  }
  const datos = resultado.data
  if (
    !datos ||
    typeof datos.url !== 'string' ||
    !datos.url.startsWith('/storage/v1/object/sign/')
  ) {
    throw new ErrorApp('DESCONOCIDO')
  }
  return { ...datos, url: new URL(datos.url, base).toString() }
}
