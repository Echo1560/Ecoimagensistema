import { FunctionsHttpError } from '@supabase/supabase-js'
import { ErrorApp } from './errores'
import {
  errorArchivoEstudio,
  listarArchivosEstudio,
  rutaArchivoEstudio,
  subirArchivoEstudio,
  urlArchivoEstudio,
} from './almacenamiento'
import { reiniciarClienteSupabase } from './supabase'

const m = vi.hoisted(() => ({
  rpc: vi.fn(),
  upload: vi.fn(),
  storageFrom: vi.fn(),
  invoke: vi.fn(),
  from: vi.fn(),
}))

vi.mock('@supabase/supabase-js', async (original) => {
  const real = await original<typeof import('@supabase/supabase-js')>()
  return {
    ...real,
    createClient: vi.fn(() => ({
      rpc: m.rpc,
      storage: { from: m.storageFrom },
      functions: { invoke: m.invoke },
      from: m.from,
    })),
  }
})

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

function archivo(nombre: string, tipo: string, tamano = 1000): File {
  const f = new File(['x'], nombre, { type: tipo })
  Object.defineProperty(f, 'size', { value: tamano })
  return f
}

beforeEach(() => {
  reiniciarClienteSupabase()
  vi.stubEnv('VITE_SUPABASE_URL', 'http://192.168.1.10:54321')
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'clave-ficticia')
  for (const f of [m.rpc, m.upload, m.storageFrom, m.invoke, m.from]) f.mockReset()
  m.storageFrom.mockReturnValue({ upload: m.upload })
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('errorArchivoEstudio', () => {
  it('acepta PDF, JPG y PNG hasta 20 MB', () => {
    expect(errorArchivoEstudio(archivo('informe.pdf', 'application/pdf'))).toBeNull()
    expect(errorArchivoEstudio(archivo('foto.JPEG', 'image/jpeg'))).toBeNull()
    expect(errorArchivoEstudio(archivo('placa.png', 'image/png', 20 * 1024 * 1024))).toBeNull()
  })

  it('rechaza un .exe, un WEBP, una extensión falsa, un archivo vacío o de más de 20 MB', () => {
    expect(errorArchivoEstudio(archivo('virus.exe', 'application/x-msdownload'))).toMatch(
      /PDF o una imagen JPG o PNG/,
    )
    expect(errorArchivoEstudio(archivo('foto.webp', 'image/webp'))).not.toBeNull()
    expect(errorArchivoEstudio(archivo('informe.exe', 'application/pdf'))).toMatch(/extensión/)
    expect(errorArchivoEstudio(archivo('vacio.pdf', 'application/pdf', 0))).toMatch(/vacío/)
    expect(
      errorArchivoEstudio(archivo('grande.pdf', 'application/pdf', 20 * 1024 * 1024 + 1)),
    ).toMatch(/20 MB/)
  })
})

describe('rutaArchivoEstudio', () => {
  it('usa el id del estudio y un uuid, nunca el nombre del archivo', () => {
    expect(rutaArchivoEstudio(15, 'image/jpeg', 'abc')).toBe('15/abc.jpg')
    expect(() => rutaArchivoEstudio(15, 'image/webp', 'abc')).toThrow()
    expect(() => rutaArchivoEstudio(0, 'application/pdf', 'abc')).toThrow()
  })
})

describe('subirArchivoEstudio', () => {
  it('sube al bucket estudios con ruta generada y registra el archivo', async () => {
    m.upload.mockResolvedValue({ data: {}, error: null })
    m.rpc.mockResolvedValue({ data: { id: 9, estudio_id: 15 }, error: null })
    const r = await subirArchivoEstudio(15, archivo(' Informe eco.pdf ', 'application/pdf'))
    expect(r).toMatchObject({ id: 9, estudio_id: 15 })
    expect(m.storageFrom).toHaveBeenCalledWith('estudios')
    const [ruta, , opciones] = m.upload.mock.calls[0] as [string, File, object]
    const [carpeta, nombre] = ruta.split('/')
    expect(carpeta).toBe('15')
    expect((nombre ?? '').replace(/\.pdf$/, '')).toMatch(UUID)
    expect(opciones).toEqual({ contentType: 'application/pdf', upsert: false })
    expect(m.rpc).toHaveBeenCalledWith('registrar_archivo_estudio', {
      p_estudio_id: 15,
      p_ruta: ruta,
      p_nombre_original: 'Informe eco.pdf',
    })
  })

  it('un .exe se rechaza sin llegar a Storage', async () => {
    const p = subirArchivoEstudio(15, archivo('programa.exe', 'application/x-msdownload'))
    await expect(p).rejects.toBeInstanceOf(ErrorApp)
    expect(m.upload).not.toHaveBeenCalled()
  })

  it('si Storage rechaza la subida, no se registra y el mensaje es en español', async () => {
    m.upload.mockResolvedValue({
      data: null,
      error: { message: 'new row violates row-level security' },
    })
    const p = subirArchivoEstudio(15, archivo('informe.pdf', 'application/pdf'))
    await expect(p).rejects.toMatchObject({ message: expect.stringMatching(/No se pudo subir/) })
    expect(m.rpc).not.toHaveBeenCalled()
  })
})

describe('listarArchivosEstudio', () => {
  it('lista los archivos del estudio en orden de subida', async () => {
    const filas = [{ id: 1 }, { id: 2 }]
    const consulta = {
      select: vi.fn(() => consulta),
      eq: vi.fn(() => consulta),
      order: vi.fn(() => consulta),
      then: (ok: (r: unknown) => unknown) => Promise.resolve({ data: filas, error: null }).then(ok),
    }
    m.from.mockReturnValue(consulta)
    await expect(listarArchivosEstudio(15)).resolves.toEqual(filas)
    expect(m.from).toHaveBeenCalledWith('archivo_estudio')
    expect(consulta.eq).toHaveBeenCalledWith('estudio_id', 15)
    expect(consulta.order).toHaveBeenCalledWith('created_at')
  })
})

describe('urlArchivoEstudio', () => {
  it('pide la URL a la Edge Function y le antepone la URL del servidor del centro', async () => {
    m.invoke.mockResolvedValue({
      data: {
        url: '/storage/v1/object/sign/estudios/15/a.pdf?token=t',
        expira_en: 60,
        nombre: 'Informe.pdf',
        tipo_mime: 'application/pdf',
      },
      error: null,
    })
    const r = await urlArchivoEstudio(9, { descargar: true })
    expect(m.invoke).toHaveBeenCalledWith('url-archivo-estudio', {
      body: { archivo_id: 9, descargar: true },
    })
    expect(r.url).toBe('http://192.168.1.10:54321/storage/v1/object/sign/estudios/15/a.pdf?token=t')
    expect(r.expira_en).toBe(60)
  })

  it('un usuario sin rol recibe el mensaje en español de la función', async () => {
    const respuesta = new Response(
      JSON.stringify({
        message: 'No tiene permisos para realizar esta operación.',
        hint: 'PERMISO_DENEGADO',
      }),
      { status: 403 },
    )
    m.invoke.mockResolvedValue({ data: null, error: new FunctionsHttpError(respuesta) })
    await expect(urlArchivoEstudio(9)).rejects.toMatchObject({
      codigo: 'PERMISO_DENEGADO',
      message: 'No tiene permisos para realizar esta operación.',
    })
  })

  it('rechaza una URL que no es de Storage', async () => {
    m.invoke.mockResolvedValue({
      data: { url: 'https://otro.sitio/x', expira_en: 60, nombre: 'x', tipo_mime: 'x' },
      error: null,
    })
    await expect(urlArchivoEstudio(9)).rejects.toMatchObject({ codigo: 'DESCONOCIDO' })
  })
})
