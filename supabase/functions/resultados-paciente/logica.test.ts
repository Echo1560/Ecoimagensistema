import { describe, expect, it, vi } from 'vitest'
import {
  DURACION_URL_SEGUNDOS,
  fechaValida,
  leerPeticion,
  manejar,
  type ClientePublico,
  type ClienteServicio,
} from './logica'

const TOKEN = 'a'.repeat(64)
const FIRMADA =
  'http://kong:8000/storage/v1/object/sign/estudios/15/11111111-1111-4111-8111-111111111111.pdf?token=abc.def'

function dobles(rpcData: unknown, rpcError: unknown = null, firma: string | null = FIRMADA) {
  const rpc = vi.fn(() => Promise.resolve({ data: rpcData, error: rpcError }))
  const createSignedUrl = vi.fn(() =>
    Promise.resolve(
      firma ? { data: { signedUrl: firma }, error: null } : { data: null, error: { message: 'x' } },
    ),
  )
  const crearClientePublico = vi.fn(() => ({ rpc }) as unknown as ClientePublico)
  const crearClienteServicio = vi.fn(
    () => ({ storage: { from: () => ({ createSignedUrl }) } }) as unknown as ClienteServicio,
  )
  const variables: Record<string, string> = {
    SUPABASE_URL: 'http://kong:8000',
    SUPABASE_ANON_KEY: 'anon',
    SUPABASE_SERVICE_ROLE_KEY: 'service',
  }
  return {
    entorno: { variable: (n: string) => variables[n], crearClientePublico, crearClienteServicio },
    variables,
    rpc,
    createSignedUrl,
    crearClientePublico,
    crearClienteServicio,
  }
}

function peticion(cuerpo: unknown, metodo = 'POST') {
  return new Request('http://localhost/functions/v1/resultados-paciente', {
    method: metodo,
    headers: { 'Content-Type': 'application/json' },
    body: metodo === 'POST' ? JSON.stringify(cuerpo) : undefined,
  })
}

describe('leerPeticion', () => {
  it('acepta las tres acciones con sus datos', () => {
    expect(leerPeticion({ accion: 'estado', token: TOKEN })).toEqual({
      accion: 'estado',
      token: TOKEN,
    })
    expect(leerPeticion({ accion: 'abrir', token: TOKEN, fecha_nacimiento: '1990-01-31' })).toEqual(
      { accion: 'abrir', token: TOKEN, fechaNacimiento: '1990-01-31' },
    )
    expect(
      leerPeticion({
        accion: 'descargar',
        token: TOKEN,
        fecha_nacimiento: '1990-01-31',
        estudio_id: 4,
        archivo_id: 9,
      }),
    ).toEqual({
      accion: 'descargar',
      token: TOKEN,
      fechaNacimiento: '1990-01-31',
      estudioId: 4,
      archivoId: 9,
    })
  })

  it('rechaza tokens, fechas e ids inválidos', () => {
    expect(leerPeticion({ accion: 'estado', token: 'A'.repeat(64) })).toBeNull()
    expect(leerPeticion({ accion: 'estado', token: 'a'.repeat(63) })).toBeNull()
    expect(
      leerPeticion({ accion: 'abrir', token: TOKEN, fecha_nacimiento: '1990-02-30' }),
    ).toBeNull()
    expect(leerPeticion({ accion: 'abrir', token: TOKEN })).toBeNull()
    expect(
      leerPeticion({ accion: 'descargar', token: TOKEN, fecha_nacimiento: '1990-01-01' }),
    ).toBeNull()
    expect(
      leerPeticion({
        accion: 'descargar',
        token: TOKEN,
        fecha_nacimiento: '1990-01-01',
        estudio_id: 1,
        archivo_id: -2,
      }),
    ).toBeNull()
    expect(leerPeticion({ accion: 'borrar', token: TOKEN })).toBeNull()
    expect(leerPeticion([])).toBeNull()
  })

  it('fechaValida exige una fecha real', () => {
    expect(fechaValida('2024-02-29')).toBe(true)
    expect(fechaValida('2023-02-29')).toBe(false)
    expect(fechaValida('29/02/2024')).toBe(false)
  })
})

describe('resultados-paciente', () => {
  it('estado: llama a la RPC pública con la anon key y devuelve su respuesta', async () => {
    const d = dobles({ estado: 'VENCIDO' })
    const r = await manejar(peticion({ accion: 'estado', token: TOKEN }), d.entorno)
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ estado: 'VENCIDO' })
    expect(r.headers.get('Cache-Control')).toBe('no-store')
    expect(d.crearClientePublico).toHaveBeenCalledWith('http://kong:8000', 'anon')
    expect(d.rpc).toHaveBeenCalledWith('estado_enlace_resultado', { p_token: TOKEN })
    expect(d.crearClienteServicio).not.toHaveBeenCalled()
  })

  it('abrir: pasa la fecha de nacimiento y no firma nada', async () => {
    const d = dobles({ estado: 'FECHA_INCORRECTA', intentos_restantes: 4 })
    const r = await manejar(
      peticion({ accion: 'abrir', token: TOKEN, fecha_nacimiento: '1990-01-01' }),
      d.entorno,
    )
    expect(await r.json()).toEqual({ estado: 'FECHA_INCORRECTA', intentos_restantes: 4 })
    expect(d.rpc).toHaveBeenCalledWith('abrir_enlace_resultado', {
      p_token: TOKEN,
      p_fecha_nacimiento: '1990-01-01',
    })
    expect(d.crearClienteServicio).not.toHaveBeenCalled()
  })

  it('descargar informe: devuelve el informe de la RPC sin firmar', async () => {
    const informe = { estado: 'OK', tipo: 'INFORME', informe: { version: 1 } }
    const d = dobles(informe)
    const r = await manejar(
      peticion({
        accion: 'descargar',
        token: TOKEN,
        fecha_nacimiento: '1990-01-01',
        estudio_id: 3,
      }),
      d.entorno,
    )
    expect(await r.json()).toEqual(informe)
    expect(d.rpc).toHaveBeenCalledWith('descargar_resultado', {
      p_token: TOKEN,
      p_fecha_nacimiento: '1990-01-01',
      p_estudio_id: 3,
      p_archivo_id: null,
    })
    expect(d.createSignedUrl).not.toHaveBeenCalled()
  })

  it('descargar archivo: firma con la service role solo después de la RPC, 60 s, con nombre', async () => {
    const nombre = 'Eco abdominal #1 & señal.pdf'
    const d = dobles({
      estado: 'OK',
      tipo: 'ARCHIVO',
      ruta: '15/11111111-1111-4111-8111-111111111111.pdf',
      nombre,
      tipo_mime: 'application/pdf',
    })
    const r = await manejar(
      peticion({
        accion: 'descargar',
        token: TOKEN,
        fecha_nacimiento: '1990-01-01',
        estudio_id: 15,
        archivo_id: 7,
      }),
      d.entorno,
    )
    expect(r.status).toBe(200)
    const cuerpo = (await r.json()) as Record<string, string>
    expect(cuerpo.url.startsWith('/storage/v1/object/sign/estudios/15/')).toBe(true)
    expect(new URL(cuerpo.url, 'http://x').searchParams.get('download')).toBe(nombre)
    expect(cuerpo).toMatchObject({
      estado: 'OK',
      tipo: 'ARCHIVO',
      expira_en: DURACION_URL_SEGUNDOS,
    })
    expect(cuerpo).not.toHaveProperty('ruta')
    expect(d.crearClienteServicio).toHaveBeenCalledWith('http://kong:8000', 'service')
    expect(d.createSignedUrl).toHaveBeenCalledWith(
      '15/11111111-1111-4111-8111-111111111111.pdf',
      60,
    )
    expect(d.rpc.mock.invocationCallOrder[0]).toBeLessThan(
      d.createSignedUrl.mock.invocationCallOrder[0],
    )
  })

  it('un enlace bloqueado no se firma aunque pida un archivo', async () => {
    const d = dobles({ estado: 'BLOQUEADO', bloqueado_hasta: '2026-12-14T10:00:00Z' })
    const r = await manejar(
      peticion({
        accion: 'descargar',
        token: TOKEN,
        fecha_nacimiento: '1990-01-01',
        estudio_id: 15,
        archivo_id: 7,
      }),
      d.entorno,
    )
    expect((await r.json()).estado).toBe('BLOQUEADO')
    expect(d.crearClienteServicio).not.toHaveBeenCalled()
  })

  it('si la firma falla responde 502', async () => {
    const d = dobles(
      { estado: 'OK', tipo: 'ARCHIVO', ruta: '1/x.pdf', nombre: 'x.pdf' },
      null,
      null,
    )
    const r = await manejar(
      peticion({
        accion: 'descargar',
        token: TOKEN,
        fecha_nacimiento: '1990-01-01',
        estudio_id: 1,
        archivo_id: 2,
      }),
      d.entorno,
    )
    expect(r.status).toBe(502)
    expect((await r.json()).hint).toBe('ARCHIVO_NO_DISPONIBLE')
  })

  it('un error de la RPC no muestra detalles internos', async () => {
    const d = dobles(null, { code: 'XX000', message: 'detalle interno' })
    const r = await manejar(peticion({ accion: 'estado', token: TOKEN }), d.entorno)
    expect(r.status).toBe(500)
    const cuerpo = (await r.json()) as Record<string, string>
    expect(cuerpo.hint).toBe('DESCONOCIDO')
    expect(cuerpo.message).not.toContain('interno')
  })

  it('una petición inválida responde 400 sin llamar a la base', async () => {
    const d = dobles({ estado: 'OK' })
    const r = await manejar(peticion({ accion: 'estado', token: 'x' }), d.entorno)
    expect(r.status).toBe(400)
    expect(d.crearClientePublico).not.toHaveBeenCalled()
  })

  it('sin configuración responde 500; GET 405; OPTIONS responde CORS', async () => {
    const d = dobles({ estado: 'OK' })
    delete d.variables.SUPABASE_SERVICE_ROLE_KEY
    expect((await manejar(peticion({ accion: 'estado', token: TOKEN }), d.entorno)).status).toBe(
      500,
    )
    expect((await manejar(peticion(null, 'GET'), d.entorno)).status).toBe(405)
    const o = await manejar(peticion(null, 'OPTIONS'), d.entorno)
    expect(o.headers.get('Access-Control-Allow-Origin')).toBe('*')
  })
})
