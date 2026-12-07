import { describe, expect, it, vi } from 'vitest'
import {
  DURACION_URL_SEGUNDOS,
  leerPeticion,
  manejar,
  rutaRelativa,
  type ClienteServicio,
  type ClienteUsuario,
} from './logica'

const ARCHIVO = {
  id: 7,
  ruta: '15/11111111-1111-4111-8111-111111111111.pdf',
  nombre_original: 'Informe eco.pdf',
  tipo_mime: 'application/pdf',
}
const FIRMADA =
  'http://kong:8000/storage/v1/object/sign/estudios/15/11111111-1111-4111-8111-111111111111.pdf?token=abc.def'

type RespuestaRpc = { data: typeof ARCHIVO | null; error: Record<string, string> | null }

function dobles(rpcResp: RespuestaRpc = { data: ARCHIVO, error: null }, firma = FIRMADA) {
  const rpc = vi.fn(() => Promise.resolve(rpcResp))
  const createSignedUrl = vi.fn(() =>
    Promise.resolve(
      firma ? { data: { signedUrl: firma }, error: null } : { data: null, error: { message: 'x' } },
    ),
  )
  const from = vi.fn(() => ({ createSignedUrl }))
  const crearClienteUsuario = vi.fn(() => ({ rpc }) as unknown as ClienteUsuario)
  const crearClienteServicio = vi.fn(() => ({ storage: { from } }) as unknown as ClienteServicio)
  const variables: Record<string, string> = {
    SUPABASE_URL: 'http://kong:8000',
    SUPABASE_ANON_KEY: 'anon',
    SUPABASE_SERVICE_ROLE_KEY: 'service',
  }
  const entorno = {
    variable: (n: string) => variables[n],
    crearClienteUsuario,
    crearClienteServicio,
  }
  return { entorno, rpc, createSignedUrl, from, crearClienteUsuario, crearClienteServicio }
}

function peticion(cuerpo: unknown = { archivo_id: 7 }, auth: string | null = 'Bearer jwt-usuario') {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (auth) headers.Authorization = auth
  return new Request('http://localhost/functions/v1/url-archivo-estudio', {
    method: 'POST',
    headers,
    body: JSON.stringify(cuerpo),
  })
}

describe('url-archivo-estudio', () => {
  it('registra el acceso con el JWT del usuario y solo después firma una URL de 60 s', async () => {
    const d = dobles()
    const r = await manejar(peticion(), d.entorno)
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({
      url: '/storage/v1/object/sign/estudios/15/11111111-1111-4111-8111-111111111111.pdf?token=abc.def',
      expira_en: DURACION_URL_SEGUNDOS,
      nombre: 'Informe eco.pdf',
      tipo_mime: 'application/pdf',
    })
    expect(d.crearClienteUsuario).toHaveBeenCalledWith(
      'http://kong:8000',
      'anon',
      'Bearer jwt-usuario',
    )
    expect(d.rpc).toHaveBeenCalledWith('acceder_archivo_estudio', { p_archivo_id: 7 })
    expect(d.from).toHaveBeenCalledWith('estudios')
    expect(d.createSignedUrl).toHaveBeenCalledWith(ARCHIVO.ruta, 60)
    expect(d.rpc.mock.invocationCallOrder[0]).toBeLessThan(
      d.createSignedUrl.mock.invocationCallOrder[0],
    )
  })

  it('con descargar: true la URL lleva el nombre original, codificado una sola vez', async () => {
    const nombre = 'Informe #1 & 100% señal +.pdf'
    const d = dobles({ data: { ...ARCHIVO, nombre_original: nombre }, error: null })
    const r = await manejar(peticion({ archivo_id: 7, descargar: true }), d.entorno)
    const { url } = (await r.json()) as { url: string }
    const parametros = new URL(url, 'http://x').searchParams
    expect(parametros.get('download')).toBe(nombre)
    expect(parametros.get('token')).toBe('abc.def')
    // Sin la opción `download` de storage-js, que codifica el nombre dos veces.
    expect(d.createSignedUrl).toHaveBeenCalledWith(ARCHIVO.ruta, 60)
  })

  it('un usuario sin rol recibe 403 y no se firma nada', async () => {
    const d = dobles({
      data: null,
      error: {
        code: '42501',
        message: 'No tiene permisos para realizar esta operación.',
        hint: 'PERMISO_DENEGADO',
      },
    })
    const r = await manejar(peticion(), d.entorno)
    expect(r.status).toBe(403)
    expect(await r.json()).toEqual({
      message: 'No tiene permisos para realizar esta operación.',
      hint: 'PERMISO_DENEGADO',
    })
    expect(d.crearClienteServicio).not.toHaveBeenCalled()
  })

  it('un archivo que no puede ver responde 404 sin firmar', async () => {
    const d = dobles({
      data: null,
      error: { code: 'P0002', message: 'No se encontró el archivo.', hint: 'NO_ENCONTRADO' },
    })
    const r = await manejar(peticion(), d.entorno)
    expect(r.status).toBe(404)
    expect(d.createSignedUrl).not.toHaveBeenCalled()
  })

  it('un error técnico de la RPC no se muestra al usuario', async () => {
    const d = dobles({
      data: null,
      error: { code: 'XX000', message: 'detalle interno', hint: 'algo raro' },
    })
    const r = await manejar(peticion(), d.entorno)
    expect(await r.json()).toEqual({
      message: 'No se pudo obtener el archivo.',
      hint: 'DESCONOCIDO',
    })
  })

  it('un JWT vencido responde 401', async () => {
    const d = dobles({ data: null, error: { code: 'PGRST301', message: 'JWT expired' } })
    const r = await manejar(peticion(), d.entorno)
    expect(r.status).toBe(401)
    expect((await r.json()).hint).toBe('SESION_EXPIRADA')
  })

  it('sin Authorization responde 401 sin llamar a la BD', async () => {
    const d = dobles()
    const r = await manejar(peticion({ archivo_id: 7 }, null), d.entorno)
    expect(r.status).toBe(401)
    expect(d.crearClienteUsuario).not.toHaveBeenCalled()
  })

  it('un body inválido responde 400', async () => {
    const d = dobles()
    for (const cuerpo of [{}, { archivo_id: '7' }, { archivo_id: -1 }, { archivo_id: 1.5 }, [1]]) {
      const r = await manejar(peticion(cuerpo), d.entorno)
      expect(r.status).toBe(400)
    }
    expect(d.rpc).not.toHaveBeenCalled()
  })

  it('si la firma falla responde 502', async () => {
    const d = dobles(undefined, '')
    const r = await manejar(peticion(), d.entorno)
    expect(r.status).toBe(502)
    expect((await r.json()).hint).toBe('ARCHIVO_NO_DISPONIBLE')
  })

  it('sin variables de entorno responde 500', async () => {
    const d = dobles()
    const r = await manejar(peticion(), { ...d.entorno, variable: () => undefined })
    expect(r.status).toBe(500)
  })

  it('rechaza métodos distintos de POST y responde el preflight CORS', async () => {
    const d = dobles()
    const get = await manejar(new Request('http://localhost/x', { method: 'GET' }), d.entorno)
    expect(get.status).toBe(405)
    const opt = await manejar(new Request('http://localhost/x', { method: 'OPTIONS' }), d.entorno)
    expect(opt.status).toBe(200)
  })
})

describe('leerPeticion', () => {
  it('acepta un id entero positivo y descargar opcional', () => {
    expect(leerPeticion({ archivo_id: 3 })).toEqual({ archivoId: 3, descargar: false })
    expect(leerPeticion({ archivo_id: 3, descargar: true })).toEqual({
      archivoId: 3,
      descargar: true,
    })
    expect(leerPeticion({ archivo_id: 3, descargar: 'si' })).toBeNull()
    expect(leerPeticion(null)).toBeNull()
  })
})

describe('rutaRelativa', () => {
  it('quita el dominio interno y exige el bucket estudios y el token', () => {
    expect(rutaRelativa(FIRMADA)).toBe(
      '/storage/v1/object/sign/estudios/15/11111111-1111-4111-8111-111111111111.pdf?token=abc.def',
    )
    expect(rutaRelativa('http://kong:8000/storage/v1/object/sign/otro/a.pdf?token=x')).toBeNull()
    expect(rutaRelativa('http://kong:8000/storage/v1/object/sign/estudios/a.pdf')).toBeNull()
    expect(rutaRelativa('no es url')).toBeNull()
  })
})
