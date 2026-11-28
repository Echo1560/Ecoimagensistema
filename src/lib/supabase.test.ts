import { ErrorApp } from './errores'
import { clienteSupabase, llamarRpc, reiniciarClienteSupabase, resolver } from './supabase'

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn(() => ({ rpc })),
}))

// Aún no hay RPC en el esquema: se llama con un nombre ficticio.
const llamar = llamarRpc as unknown as (nombre: string, args?: unknown) => Promise<unknown>

describe('supabase', () => {
  beforeEach(() => {
    reiniciarClienteSupabase()
    rpc.mockReset()
    vi.stubEnv('VITE_SUPABASE_URL', 'http://127.0.0.1:54321')
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'clave-ficticia')
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('cuando una RPC lanza un error de negocio, el usuario recibe el mensaje en español', async () => {
    rpc.mockResolvedValue({
      data: null,
      error: {
        code: 'P0001',
        message: 'La caja ya está cerrada.',
        details: null,
        hint: 'CAJA_CERRADA',
      },
    })
    const promesa = llamar('cobrar_orden', { p_orden_id: 1 })
    await expect(promesa).rejects.toBeInstanceOf(ErrorApp)
    await expect(promesa).rejects.toMatchObject({
      codigo: 'CAJA_CERRADA',
      message: 'La caja ya está cerrada.',
    })
    expect(rpc).toHaveBeenCalledWith('cobrar_orden', { p_orden_id: 1 })
  })

  it('devuelve data cuando la RPC responde bien', async () => {
    rpc.mockResolvedValue({ data: { total: '0.30' }, error: null })
    await expect(llamar('calcular')).resolves.toEqual({ total: '0.30' })
  })

  it('traduce un fallo de red', async () => {
    await expect(resolver(Promise.reject(new TypeError('Failed to fetch')))).rejects.toMatchObject({
      codigo: 'SIN_CONEXION',
    })
  })

  it('sin variables de entorno lanza un error de configuración en español', () => {
    vi.stubEnv('VITE_SUPABASE_URL', '')
    expect(() => clienteSupabase()).toThrow(/no está configurado/)
  })
})
