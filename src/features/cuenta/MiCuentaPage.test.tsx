import { fireEvent, render, screen } from '@testing-library/react'
import { AuthContext, type EstadoAuth } from '@/features/auth/auth-context'
import type { Perfil } from '@/features/auth/permisos'
import { MiCuentaPage } from './MiCuentaPage'

const api = vi.hoisted(() => ({ cargarMiResumenDiario: vi.fn(), suscribirResumenDiario: vi.fn() }))
vi.mock('@/features/inicio/resumenDiario', () => api)
vi.mock('@/features/auth/PinCuenta', () => ({ PinCuenta: () => null }))

function montar(rol = 'dueno') {
  const valor: EstadoAuth = {
    cargando: false,
    perfil: { id: 'u1', nombre: 'Ana', rol } as Perfil,
    iniciarSesion: vi.fn(),
    cerrarSesion: vi.fn(),
  }
  return render(
    <AuthContext.Provider value={valor}>
      <MiCuentaPage />
    </AuthContext.Provider>,
  )
}

describe('MiCuentaPage', () => {
  beforeEach(() => vi.clearAllMocks())

  it('activa el resumen diario con el interruptor', async () => {
    api.cargarMiResumenDiario.mockResolvedValue({
      suscrito: false,
      correo: 'a@x.com',
      hora: '21:00',
    })
    api.suscribirResumenDiario.mockResolvedValue({
      suscrito: true,
      correo: 'a@x.com',
      hora: '21:00',
    })
    montar()
    const interruptor = await screen.findByRole('switch', { name: /resumen diario por correo/i })
    expect(interruptor).not.toBeChecked()
    expect(screen.getByText(/a@x\.com/)).toBeInTheDocument()
    fireEvent.click(interruptor)
    expect(api.suscribirResumenDiario).toHaveBeenCalledWith(true)
    expect(await screen.findByRole('switch')).toBeChecked()
  })

  it('muestra el error si no se puede guardar y deja el interruptor como estaba', async () => {
    api.cargarMiResumenDiario.mockResolvedValue({ suscrito: true, correo: null, hora: '21:00' })
    api.suscribirResumenDiario.mockRejectedValue(new Error('falló'))
    montar()
    fireEvent.click(await screen.findByRole('switch'))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByRole('switch')).toBeChecked()
    expect(screen.getByText(/no tiene correo/)).toBeInTheDocument()
  })

  it('a recepción no le ofrece el resumen diario ni lo pide', () => {
    montar('recepcion')
    expect(screen.queryByText(/resumen diario/i)).not.toBeInTheDocument()
    expect(api.cargarMiResumenDiario).not.toHaveBeenCalled()
  })
})
