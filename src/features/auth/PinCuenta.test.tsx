import { fireEvent, render, screen } from '@testing-library/react'
import { AuthContext, type EstadoAuth } from './auth-context'
import type { Perfil } from './permisos'
import { PinCuenta } from './PinCuenta'

const api = vi.hoisted(() => ({
  estadoPin: vi.fn(),
  definirPin: vi.fn(),
  quitarPin: vi.fn(),
}))
vi.mock('./cambioUsuario', () => api)
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

function montar(perfil: Perfil | null = { id: 'u1', nombre: 'Ana', rol: 'recepcion' } as Perfil) {
  const valor: EstadoAuth = {
    cargando: false,
    perfil,
    iniciarSesion: vi.fn(),
    cerrarSesion: vi.fn(),
  }
  return render(
    <AuthContext.Provider value={valor}>
      <PinCuenta />
    </AuthContext.Provider>,
  )
}

const sinPin = { pin_definido: false, bloqueado: false, sesion_con_contrasena: true }

function llenar(pin: string, repetido: string) {
  fireEvent.change(screen.getByLabelText(/PIN nuevo/), { target: { value: pin } })
  fireEvent.change(screen.getByLabelText('Repita el PIN'), { target: { value: repetido } })
}

describe('PinCuenta', () => {
  beforeEach(() => vi.clearAllMocks())

  it('no muestra nada sin perfil', () => {
    api.estadoPin.mockResolvedValue(sinPin)
    const { container } = montar(null)
    expect(container).toBeEmptyDOMElement()
  })

  it('indica que aún no hay PIN y ofrece guardarlo', async () => {
    api.estadoPin.mockResolvedValue(sinPin)
    montar()
    expect(await screen.findByText('Aún no tiene PIN.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Guardar PIN' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Quitar PIN' })).not.toBeInTheDocument()
  })

  it('guarda el PIN cuando los dos campos coinciden', async () => {
    api.estadoPin
      .mockResolvedValueOnce(sinPin)
      .mockResolvedValueOnce({ ...sinPin, pin_definido: true })
    api.definirPin.mockResolvedValue(undefined)
    montar()
    await screen.findByText('Aún no tiene PIN.')
    llenar('482913', '482913')
    fireEvent.click(screen.getByRole('button', { name: 'Guardar PIN' }))
    expect(await screen.findByText('Tiene un PIN definido.')).toBeInTheDocument()
    expect(api.definirPin).toHaveBeenCalledWith('482913')
  })

  it('no envía nada si los dos PIN no coinciden', async () => {
    api.estadoPin.mockResolvedValue(sinPin)
    montar()
    await screen.findByText('Aún no tiene PIN.')
    llenar('482913', '482914')
    fireEvent.click(screen.getByRole('button', { name: 'Guardar PIN' }))
    expect(await screen.findByText('Los dos PIN no coinciden.')).toBeInTheDocument()
    expect(api.definirPin).not.toHaveBeenCalled()
  })

  it('descarta los caracteres que no son dígitos', async () => {
    api.estadoPin.mockResolvedValue(sinPin)
    montar()
    await screen.findByText('Aún no tiene PIN.')
    llenar('12ab34', '')
    expect(screen.getByLabelText(/PIN nuevo/)).toHaveValue('1234')
  })

  it('muestra el error del servidor, por ejemplo un PIN débil', async () => {
    api.estadoPin.mockResolvedValue(sinPin)
    api.definirPin.mockRejectedValue(new Error('PIN_DEBIL'))
    montar()
    await screen.findByText('Aún no tiene PIN.')
    llenar('1234', '1234')
    fireEvent.click(screen.getByRole('button', { name: 'Guardar PIN' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })

  it('con PIN definido ofrece cambiarlo y quitarlo', async () => {
    api.estadoPin
      .mockResolvedValueOnce({ ...sinPin, pin_definido: true })
      .mockResolvedValueOnce(sinPin)
    api.quitarPin.mockResolvedValue(undefined)
    montar()
    expect(await screen.findByRole('button', { name: 'Cambiar PIN' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Quitar PIN' }))
    expect(await screen.findByText('Aún no tiene PIN.')).toBeInTheDocument()
    expect(api.quitarPin).toHaveBeenCalledTimes(1)
  })

  it('avisa cuando el PIN está bloqueado', async () => {
    api.estadoPin.mockResolvedValue({
      pin_definido: true,
      bloqueado: true,
      sesion_con_contrasena: true,
    })
    montar()
    expect(await screen.findByText(/Su PIN está bloqueado/)).toBeInTheDocument()
  })

  it('si la sesión no vino de la contraseña no deja definir el PIN', async () => {
    api.estadoPin.mockResolvedValue({ ...sinPin, sesion_con_contrasena: false })
    montar()
    expect(await screen.findByText(/cierre sesión y entre con su contraseña/)).toBeInTheDocument()
    expect(screen.queryByLabelText(/PIN nuevo/)).not.toBeInTheDocument()
  })

  it('muestra el error si no se puede leer el estado', async () => {
    api.estadoPin.mockRejectedValue(new Error('sin red'))
    montar()
    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })
})
