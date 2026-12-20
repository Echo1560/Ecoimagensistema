import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { AuthContext, type EstadoAuth } from './auth-context'
import type { Perfil } from './permisos'
import { RutaProtegida } from './RutaProtegida'

function perfil(rol: string): Perfil {
  return {
    id: 'u1',
    nombre: 'Usuario Ficticio',
    rol,
    area: null,
    registro_profesional: null,
    activo: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  }
}

function Login() {
  const { state } = useLocation() as { state: { desde?: string } | null }
  return <p>login desde {state?.desde}</p>
}

function montar(auth: Partial<EstadoAuth>, ruta: string) {
  const valor: EstadoAuth = {
    cargando: false,
    perfil: null,
    iniciarSesion: vi.fn(),
    cerrarSesion: vi.fn(),
    ...auth,
  }
  render(
    <AuthContext.Provider value={valor}>
      <MemoryRouter initialEntries={[ruta]}>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/" element={<p>inicio</p>} />
          <Route element={<RutaProtegida roles={['admin']} />}>
            <Route path="/usuarios" element={<p>pantalla de usuarios</p>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  )
}

describe('RutaProtegida', () => {
  it('sin sesión redirige a /login conservando la ruta pedida', () => {
    montar({}, '/usuarios')
    expect(screen.getByText('login desde /usuarios')).toBeInTheDocument()
  })

  it('un usuario de recepción que abre /usuarios vuelve al inicio sin ver la pantalla', () => {
    montar({ perfil: perfil('recepcion') }, '/usuarios')
    expect(screen.getByText('inicio')).toBeInTheDocument()
    expect(screen.queryByText('pantalla de usuarios')).not.toBeInTheDocument()
  })

  it('el admin accede a /usuarios', () => {
    montar({ perfil: perfil('admin') }, '/usuarios')
    expect(screen.getByText('pantalla de usuarios')).toBeInTheDocument()
  })

  it('el dueño que abre /usuarios vuelve al inicio sin ver la pantalla', () => {
    montar({ perfil: perfil('dueno') }, '/usuarios')
    expect(screen.getByText('inicio')).toBeInTheDocument()
    expect(screen.queryByText('pantalla de usuarios')).not.toBeInTheDocument()
  })

  it('mientras carga muestra "Cargando…"', () => {
    montar({ cargando: true }, '/usuarios')
    expect(screen.getByRole('status')).toHaveTextContent('Cargando…')
  })
})
