// Lógica de la Edge Function `limpiar-adjuntos` (TITA-194): borra los adjuntos
// de orden que se subieron pero ninguna orden usa (p. ej. si `crear_orden`
// falló después de subir el archivo) y que tienen más de 24 horas.
//
// La invoca pg_cron cada hora (`app.solicitar_limpieza_adjuntos`) con el
// secreto compartido `LIMPIEZA_ADJUNTOS_SECRETO` en la cabecera
// `x-limpieza-secreto`. La lista la decide SQL (`adjuntos_orden_huerfanos`) y el
// borrado usa la API de Storage, que borra la fila y el archivo. Un trigger de
// storage.objects impide borrar un adjunto que una orden referencia.
//
// Sin imports de Deno ni npm: `index.ts` inyecta el cliente y las variables de
// entorno, y los tests (Vitest) inyectan dobles. Ver docs/adjuntos-huerfanos.md.

export const BUCKET = 'adjuntos-orden'
export const UMBRAL_HORAS_POR_DEFECTO = 24
const UMBRAL_HORAS_MINIMO = 1
const UMBRAL_HORAS_MAXIMO = 24 * 90
const LOTE = 100

interface Resultado<T = unknown> {
  data: T
  error: { message?: string } | null
}

/** Subconjunto del cliente de supabase-js (service role) que usa la función. */
export interface ClienteLimpieza {
  rpc(
    nombre: 'adjuntos_orden_huerfanos',
    args: { p_umbral: string; p_limite: number },
  ): PromiseLike<Resultado<string[] | null>>
  storage: {
    from(bucket: string): {
      remove(rutas: string[]): PromiseLike<Resultado<{ name: string }[] | null>>
    }
  }
}

export interface Entorno {
  variable(nombre: string): string | undefined
  crearCliente(url: string, clave: string): ClienteLimpieza
}

export interface ResumenLimpieza {
  encontrados: number
  borrados: number
  fallidos: number
}

function responder(cuerpo: unknown, estado = 200): Response {
  return new Response(JSON.stringify(cuerpo), {
    status: estado,
    headers: { 'Content-Type': 'application/json' },
  })
}

/** Comparación en tiempo constante (para el secreto compartido). */
export function iguales(a: string, b: string): boolean {
  const ca = new TextEncoder().encode(a)
  const cb = new TextEncoder().encode(b)
  let dif = ca.length ^ cb.length
  for (let i = 0; i < Math.max(ca.length, cb.length); i++) {
    dif |= (ca[i] ?? 0) ^ (cb[i] ?? 0)
  }
  return dif === 0
}

/** Umbral en horas pedido en el cuerpo, acotado a [1, 2160]; 24 si no es válido. */
export function umbralHoras(cuerpo: unknown): number {
  const valor =
    typeof cuerpo === 'object' && cuerpo !== null
      ? (cuerpo as Record<string, unknown>).umbral_horas
      : undefined
  if (typeof valor !== 'number' || !Number.isInteger(valor)) return UMBRAL_HORAS_POR_DEFECTO
  return Math.min(Math.max(valor, UMBRAL_HORAS_MINIMO), UMBRAL_HORAS_MAXIMO)
}

/**
 * Borra los huérfanos más antiguos que `horas`. Borra por lotes; si un lote
 * falla (p. ej. una orden empezó a usar un archivo justo ahora), reintenta uno
 * por uno para que un archivo no frene a los demás.
 */
export async function limpiar(cliente: ClienteLimpieza, horas: number): Promise<ResumenLimpieza> {
  const { data, error } = await cliente.rpc('adjuntos_orden_huerfanos', {
    p_umbral: `${horas} hours`,
    p_limite: 1000,
  })
  if (error) throw new Error(error.message ?? 'No se pudo listar los adjuntos huérfanos.')
  const rutas = data ?? []
  const bucket = cliente.storage.from(BUCKET)
  let borrados = 0
  let fallidos = 0
  for (let i = 0; i < rutas.length; i += LOTE) {
    const lote = rutas.slice(i, i + LOTE)
    const r = await bucket.remove(lote)
    if (!r.error) {
      borrados += r.data?.length ?? 0
      continue
    }
    for (const ruta of lote) {
      const uno = await bucket.remove([ruta])
      if (uno.error) fallidos++
      else borrados += uno.data?.length ?? 0
    }
  }
  return { encontrados: rutas.length, borrados, fallidos }
}

export async function manejar(req: Request, entorno: Entorno): Promise<Response> {
  if (req.method !== 'POST') return responder({ message: 'Método no permitido.' }, 405)

  const secreto = entorno.variable('LIMPIEZA_ADJUNTOS_SECRETO') ?? ''
  const url = entorno.variable('SUPABASE_URL')
  const service = entorno.variable('SUPABASE_SERVICE_ROLE_KEY')
  if (secreto.length < 32 || !url || !service) {
    return responder({ message: 'La limpieza de adjuntos no está configurada.' }, 500)
  }
  if (!iguales(req.headers.get('x-limpieza-secreto') ?? '', secreto)) {
    return responder({ message: 'No autorizado.' }, 401)
  }

  let cuerpo: unknown = null
  try {
    cuerpo = await req.json()
  } catch {
    cuerpo = null
  }

  try {
    const resumen = await limpiar(entorno.crearCliente(url, service), umbralHoras(cuerpo))
    return responder(resumen)
  } catch (e) {
    return responder(
      { message: e instanceof Error ? e.message : 'Error inesperado en la limpieza.' },
      500,
    )
  }
}
