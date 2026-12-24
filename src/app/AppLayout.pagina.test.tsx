import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AuthContext, type EstadoAuth } from '@/features/auth/auth-context'
import type { Perfil } from '@/features/auth/permisos'
import { ThemeProvider } from '@/theme/ThemeProvider'
import { AppLayout } from './AppLayout'

function dibujar() {
  const auth: EstadoAuth = {
    cargando: false,
    perfil: { id: 'u1', nombre: 'Ana Ficticia', rol: 'recepcion' } as Perfil,
    iniciarSesion: vi.fn(),
    cerrarSesion: vi.fn(),
  }
  return render(
    <AuthContext.Provider value={auth}>
      <ThemeProvider>
        <MemoryRouter>
          <Routes>
            <Route element={<AppLayout />}>
              <Route index element={<p>Inicio de prueba</p>} />
              <Route path="caja" element={<p>Caja de prueba</p>} />
              <Route path="recepcion" element={<input aria-label="campo propio" autoFocus />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </ThemeProvider>
    </AuthContext.Provider>,
  )
}

describe('AppLayout · cambio de página (H11)', () => {
  it('sube al inicio, pone el título y lleva el foco a main', () => {
    const subir = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    dibujar()
    expect(document.title).toBe('Inicio · Ecoimagen')
    expect(document.body).toHaveFocus()
    fireEvent.click(screen.getByRole('link', { name: 'Caja' }))
    expect(document.title).toBe('Caja · Ecoimagen')
    expect(subir).toHaveBeenCalledWith(0, 0)
    expect(screen.getByRole('main')).toHaveFocus()
    subir.mockRestore()
  })

  it('respeta el campo que enfoca la propia pantalla', () => {
    const subir = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    dibujar()
    fireEvent.click(screen.getByRole('link', { name: 'Recepción' }))
    expect(screen.getByLabelText('campo propio')).toHaveFocus()
    subir.mockRestore()
  })

  it('«Saltar al contenido» enfoca main', () => {
    dibujar()
    fireEvent.click(screen.getByRole('link', { name: 'Saltar al contenido' }))
    expect(screen.getByRole('main')).toHaveFocus()
  })
})
