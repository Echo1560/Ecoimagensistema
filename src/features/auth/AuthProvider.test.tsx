import { act, render } from '@testing-library/react'
import { AuthProvider } from './AuthProvider'
import { useAuth, type EstadoAuth } from './auth-context'

const m = vi.hoisted(() => ({
  signInWithPassword: vi.fn(),
  signOut: vi.fn(),
  maybeSingle: vi.fn(),
}))

vi.mock('@/lib/supabase', async () => {
  const real = await vi.importActual<typeof import('@/lib/supabase')>('@/lib/supabase')
  return {
    ...real,
    clienteSupabase: () => ({
      auth: {
        getSession: () => Promise.resolve({ data: { session: null } }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }),
        signInWithPassword: m.signInWithPassword,
        signOut: m.signOut,
      },
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: m.maybeSingle }) }) }),
    }),
  }
})

async function montar(): Promise<EstadoAuth> {
  let auth!: EstadoAuth
  function Captura() {
    auth = useAuth()
    return null
  }
  await act(async () => {
    render(
      <AuthProvider>
        <Captura />
      </AuthProvider>,
    )
  })
  return auth
}

describe('AuthProvider.iniciarSesion', () => {
  beforeEach(() => {
    m.signInWithPassword.mockReset().mockResolvedValue({
      data: { user: { id: 'u1' } },
      error: null,
    })
    m.signOut.mockReset().mockResolvedValue({ error: null })
    m.maybeSingle.mockReset()
  })

  it('un perfil desactivado cierra la sesión y falla con CUENTA_DESACTIVADA', async () => {
    m.maybeSingle.mockResolvedValue({
      data: { id: 'u1', activo: false, rol: 'recepcion' },
      error: null,
    })
    const auth = await montar()
    await expect(auth.iniciarSesion('a@b.ec', 'clave-ficticia')).rejects.toMatchObject({
      codigo: 'CUENTA_DESACTIVADA',
    })
    expect(m.signOut).toHaveBeenCalled()
  })

  it('un usuario sin perfil cierra la sesión y falla con CUENTA_DESACTIVADA', async () => {
    m.maybeSingle.mockResolvedValue({ data: null, error: null })
    const auth = await montar()
    await expect(auth.iniciarSesion('a@b.ec', 'clave-ficticia')).rejects.toMatchObject({
      codigo: 'CUENTA_DESACTIVADA',
    })
    expect(m.signOut).toHaveBeenCalled()
  })

  it('credenciales inválidas muestran el mensaje en español', async () => {
    m.signInWithPassword.mockResolvedValue({
      data: { user: null },
      error: { code: 'invalid_credentials', message: 'Invalid login credentials' },
    })
    const auth = await montar()
    await expect(auth.iniciarSesion('a@b.ec', 'mala')).rejects.toMatchObject({
      message: 'Correo o contraseña incorrectos.',
    })
  })

  const SIN_CONEXION =
    'No se pudo conectar con el servidor. Verifique la red del centro e intente de nuevo.'

  it('un fallo de red al iniciar sesión muestra el mensaje de conexión', async () => {
    // Así lo devuelve Supabase Auth cuando fetch falla (no lanza).
    m.signInWithPassword.mockResolvedValue({
      data: { user: null },
      error: { name: 'AuthRetryableFetchError', status: 0, message: 'Failed to fetch' },
    })
    const auth = await montar()
    await expect(auth.iniciarSesion('a@b.ec', 'clave-ficticia')).rejects.toMatchObject({
      codigo: 'SIN_CONEXION',
      message: SIN_CONEXION,
    })
  })

  it('si fetch lanza, también muestra el mensaje de conexión', async () => {
    m.signInWithPassword.mockRejectedValue(new TypeError('Failed to fetch'))
    const auth = await montar()
    await expect(auth.iniciarSesion('a@b.ec', 'clave-ficticia')).rejects.toMatchObject({
      message: SIN_CONEXION,
    })
  })

  it('un corte de red al cargar el perfil no se confunde con cuenta desactivada', async () => {
    m.maybeSingle.mockResolvedValue({
      data: null,
      error: { code: '', message: 'TypeError: Failed to fetch' },
    })
    const auth = await montar()
    await expect(auth.iniciarSesion('a@b.ec', 'clave-ficticia')).rejects.toMatchObject({
      codigo: 'SIN_CONEXION',
    })
    expect(m.signOut).toHaveBeenCalledWith({ scope: 'local' })
  })
})
