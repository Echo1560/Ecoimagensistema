import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AuthContext, type EstadoAuth } from '@/features/auth/auth-context'
import type { Perfil } from '@/features/auth/permisos'
import { BloqueoPage } from '@/features/auth/BloqueoPage'
import { ThemeProvider } from '@/theme/ThemeProvider'
import { AppLayout } from './AppLayout'

const cambio = vi.hoisted(() => ({
  bloquearSesion: vi.fn(),
  listarUsuarios: vi.fn(),
  entrarConPin: vi.fn(),
}))
vi.mock('@/features/auth/cambioUsuario', () => cambio)

// Recorrido real: botón de la barra → /bloqueo con la sesión todavía activa (TITA-246).
describe('AppLayout · Bloquear / Cambiar usuario', () => {
  it('muestra la pantalla de bloqueo aunque la sesión siga activa', async () => {
    cambio.bloquearSesion.mockResolvedValue(undefined)
    cambio.listarUsuarios.mockResolvedValue([])
    const auth: EstadoAuth = {
      cargando: false,
      perfil: {
        id: 'u1',
        nombre: 'Ana Ficticia',
        rol: 'recepcion',
        area: null,
        registro_profesional: null,
        activo: true,
      } as Perfil,
      iniciarSesion: vi.fn(),
      cerrarSesion: vi.fn(),
    }
    render(
      <AuthContext.Provider value={auth}>
        <ThemeProvider>
          <MemoryRouter initialEntries={['/']}>
            <Routes>
              <Route path="/bloqueo" element={<BloqueoPage />} />
              <Route element={<AppLayout />}>
                <Route index element={<p>Pantalla de inicio</p>} />
              </Route>
            </Routes>
          </MemoryRouter>
        </ThemeProvider>
      </AuthContext.Provider>,
    )
    expect(screen.getByText('Pantalla de inicio')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Bloquear / Cambiar usuario' }))

    expect(await screen.findByRole('heading', { name: 'Sesión bloqueada' })).toBeInTheDocument()
    expect(screen.queryByText('Pantalla de inicio')).toBeNull()
    expect(cambio.bloquearSesion).toHaveBeenCalledTimes(1)
  })
})
