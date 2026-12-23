import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AuthContext, type EstadoAuth } from './auth-context'
import type { Perfil } from './permisos'
import { BloqueoPage } from './BloqueoPage'

const api = vi.hoisted(() => ({ listarUsuarios: vi.fn(), entrarConPin: vi.fn() }))
vi.mock('./cambioUsuario', () => api)

const ANA = {
  id: 'u1',
  nombre: 'Ana Pérez',
  rol: 'recepcion',
  area: null,
  pin_definido: true,
  bloqueado: false,
  expira_at: '2026-12-23T12:00:00Z',
}
const LUIS = { ...ANA, id: 'u2', nombre: 'Luis Mora', rol: 'laboratorio' }

function arbol(perfil: Perfil | null) {
  const valor: EstadoAuth = {
    cargando: false,
    perfil,
    iniciarSesion: vi.fn(),
    cerrarSesion: vi.fn(),
  }
  return (
    <AuthContext.Provider value={valor}>
      <MemoryRouter initialEntries={['/bloqueo']}>
        <Routes>
          <Route path="/bloqueo" element={<BloqueoPage />} />
          <Route path="/" element={<p>Inicio</p>} />
          <Route path="/login" element={<p>Login</p>} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>
  )
}

function montar(perfil: Perfil | null = null) {
  return { ...render(arbol(perfil)), arbol }
}

async function elegir(nombre: RegExp) {
  fireEvent.click(await screen.findByRole('button', { name: nombre }))
}

async function escribirPinYEntrar(pin: string) {
  fireEvent.change(await screen.findByLabelText(/^PIN de/), { target: { value: pin } })
  fireEvent.click(screen.getByRole('button', { name: 'Entrar' }))
}

describe('BloqueoPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    api.listarUsuarios.mockResolvedValue([ANA, LUIS])
  })

  it('muestra una tarjeta por usuario con su rol', async () => {
    montar()
    expect(await screen.findByRole('button', { name: /Ana Pérez/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Luis Mora/ })).toBeInTheDocument()
  })

  it('avisa que nadie inició sesión si no hay tarjetas', async () => {
    api.listarUsuarios.mockResolvedValue([])
    montar()
    expect(await screen.findByText(/Nadie ha iniciado sesión con contraseña/)).toBeInTheDocument()
  })

  it('muestra el error si no se pueden listar los usuarios', async () => {
    api.listarUsuarios.mockRejectedValue(new Error('sin red'))
    montar()
    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })

  it('no pide PIN hasta elegir una tarjeta', async () => {
    montar()
    await screen.findByRole('button', { name: /Ana Pérez/ })
    expect(screen.queryByLabelText(/^PIN de/)).not.toBeInTheDocument()
  })

  it('entra con el PIN correcto y va al inicio', async () => {
    api.entrarConPin.mockResolvedValue({ estado: 'OK' })
    const { rerender } = montar()
    await elegir(/Luis Mora/)
    await escribirPinYEntrar('482913')
    expect(api.entrarConPin).toHaveBeenCalledWith('u2', '482913')
    // Va al inicio cuando el perfil de la sesión nueva ya cargó (no antes: iría a /login).
    expect(screen.queryByText('Inicio')).toBeNull()
    rerender(arbol({ id: 'u2', nombre: 'Luis Mora', rol: 'tecnico' } as Perfil))
    expect(await screen.findByText('Inicio')).toBeInTheDocument()
  })

  it('el campo de PIN descarta lo que no son dígitos', async () => {
    montar()
    await elegir(/Ana Pérez/)
    const campo = await screen.findByLabelText(/^PIN de/)
    fireEvent.change(campo, { target: { value: '12ab34' } })
    expect(campo).toHaveValue('1234')
  })

  it('un PIN incorrecto muestra los intentos restantes y vacía el campo', async () => {
    api.entrarConPin.mockResolvedValue({ estado: 'PIN_INCORRECTO', intentos_restantes: 3 })
    montar()
    await elegir(/Ana Pérez/)
    await escribirPinYEntrar('111111')
    expect(await screen.findByText('PIN incorrecto. Le quedan 3 intentos.')).toBeInTheDocument()
    expect(screen.getByLabelText(/^PIN de/)).toHaveValue('')
  })

  it('usa el singular con un solo intento restante', async () => {
    api.entrarConPin.mockResolvedValue({ estado: 'PIN_INCORRECTO', intentos_restantes: 1 })
    montar()
    await elegir(/Ana Pérez/)
    await escribirPinYEntrar('111111')
    expect(await screen.findByText('PIN incorrecto. Le quedan 1 intento.')).toBeInTheDocument()
  })

  it('al bloquearse el PIN pide la contraseña completa', async () => {
    api.entrarConPin.mockResolvedValue({ estado: 'BLOQUEADO' })
    montar()
    await elegir(/Ana Pérez/)
    await escribirPinYEntrar('111111')
    expect(await screen.findByText(/PIN bloqueado por intentos fallidos/)).toBeInTheDocument()
    expect(screen.getByText(/Use su correo y contraseña/)).toBeInTheDocument()
  })

  it('SIN_PIN y NO_DISPONIBLE remiten a la contraseña', async () => {
    api.entrarConPin.mockResolvedValue({ estado: 'NO_DISPONIBLE' })
    montar()
    await elegir(/Ana Pérez/)
    await escribirPinYEntrar('111111')
    expect(await screen.findByText(/No hay un PIN disponible/)).toBeInTheDocument()
  })

  it('una tarjeta con el PIN bloqueado no ofrece el campo de PIN', async () => {
    api.listarUsuarios.mockResolvedValue([{ ...ANA, bloqueado: true }])
    montar()
    await elegir(/Ana Pérez/)
    expect(screen.getByText(/está bloqueado/)).toBeInTheDocument()
    expect(screen.queryByLabelText(/^PIN de/)).not.toBeInTheDocument()
  })

  it('un usuario sin PIN pide la contraseña', async () => {
    api.listarUsuarios.mockResolvedValue([{ ...ANA, pin_definido: false }])
    montar()
    await elegir(/Ana Pérez/)
    expect(screen.getByText(/no tiene PIN definido/)).toBeInTheDocument()
    expect(screen.queryByLabelText(/^PIN de/)).not.toBeInTheDocument()
  })

  it('muestra el error si la verificación falla por red', async () => {
    api.entrarConPin.mockRejectedValue(new Error('sin red'))
    montar()
    await elegir(/Ana Pérez/)
    await escribirPinYEntrar('111111')
    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })

  it('ofrece el enlace a correo y contraseña', async () => {
    montar()
    expect(await screen.findByRole('link', { name: /correo y contraseña/ })).toHaveAttribute(
      'href',
      '/login',
    )
  })

  it('con sesión iniciada redirige al inicio', async () => {
    montar({ id: 'u1', nombre: 'Ana', rol: 'recepcion' } as Perfil)
    await waitFor(() => expect(screen.getByText('Inicio')).toBeInTheDocument())
  })
})
