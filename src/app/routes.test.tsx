import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { AuthContext, type EstadoAuth } from '@/features/auth/auth-context'
import type { Perfil } from '@/features/auth/permisos'
import { AppRoutes } from './routes'

vi.mock('@/app/AppLayout', async () => {
  const { Outlet } = await import('react-router-dom')
  return { AppLayout: () => <Outlet /> }
})
vi.mock('@/features/estudios/ResultadosLabPage', () => ({
  ResultadosLabPage: () => <p>Pantalla de resultados</p>,
}))
vi.mock('@/features/historial/HistorialPacientePage', () => ({
  HistorialPacientePage: () => <p>Pantalla de historial</p>,
}))
vi.mock('@/features/resultados-paciente/ResultadosPacientePage', () => ({
  ResultadosPacientePage: () => <p>Página pública de resultados</p>,
}))
vi.mock('@/features/turnos/TurnosPage', () => ({
  TurnosPage: () => <p>Pantalla de turnos</p>,
}))
vi.mock('@/features/pacientes/api', () => ({
  obtenerPaciente: vi.fn().mockResolvedValue({ id: 7, nombres: 'Ana', apellidos: 'Ficticia' }),
}))
vi.mock('@/features/pacientes/RecepcionPage', () => ({
  RecepcionPage: ({ pacienteInicial }: { pacienteInicial?: { nombres: string } }) => (
    <p>Recepción · {pacienteInicial?.nombres ?? 'sin ficha'}</p>
  ),
}))
vi.mock('@/features/estudios/BandejaPage', () => ({
  BandejaPage: () => <p>Pantalla de bandeja</p>,
}))

function montar(rol: Perfil['rol'], ruta: string | { pathname: string; state: unknown }) {
  const auth: EstadoAuth = {
    cargando: false,
    perfil: {
      id: 'u',
      nombre: 'Usuario Ficticio',
      rol,
      area: null,
      registro_profesional: null,
      activo: true,
    } as Perfil,
    iniciarSesion: vi.fn(),
    cerrarSesion: vi.fn(),
  }
  render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter initialEntries={[ruta]}>
        <AppRoutes />
      </MemoryRouter>
    </AuthContext.Provider>,
  )
}

describe('AppRoutes · resultados de laboratorio', () => {
  it.each(['recepcion', 'tecnico', 'admin'] as const)(
    'permite a %s abrir /laboratorio/:estudioId',
    (rol) => {
      montar(rol, '/laboratorio/5')
      expect(screen.getByText('Pantalla de resultados')).toBeInTheDocument()
    },
  )

  it('no deja a Recepción entrar a la bandeja', () => {
    montar('recepcion', '/bandeja')
    expect(screen.queryByText('Pantalla de bandeja')).toBeNull()
  })
})

describe('AppRoutes · turnos del día', () => {
  it.each(['recepcion', 'dueno', 'admin'] as const)('permite a %s abrir /turnos', (rol) => {
    montar(rol, '/turnos')
    expect(screen.getByText('Pantalla de turnos')).toBeInTheDocument()
  })

  it('no deja al técnico entrar', () => {
    montar('tecnico', '/turnos')
    expect(screen.queryByText('Pantalla de turnos')).toBeNull()
  })
})

describe('AppRoutes · Recepción desde Turnos del día', () => {
  it('abre la ficha del paciente que llega por el estado de la ruta', async () => {
    montar('recepcion', { pathname: '/recepcion', state: { pacienteId: 7 } })
    expect(await screen.findByText('Recepción · Ana')).toBeInTheDocument()
  })

  it('sin paciente precargado abre la búsqueda', () => {
    montar('recepcion', '/recepcion')
    expect(screen.getByText('Recepción · sin ficha')).toBeInTheDocument()
  })
})

describe('AppRoutes · historial del paciente', () => {
  it.each(['tecnico', 'admin'] as const)('permite a %s abrir el historial', (rol) => {
    montar(rol, '/pacientes/7/historial')
    expect(screen.getByText('Pantalla de historial')).toBeInTheDocument()
  })

  it('no deja a Recepción abrirlo por esta ruta (usa la ficha)', () => {
    montar('recepcion', '/pacientes/7/historial')
    expect(screen.queryByText('Pantalla de historial')).toBeNull()
  })
})

describe('AppRoutes · enlace de resultados del paciente', () => {
  it('se abre sin sesión', () => {
    const auth: EstadoAuth = {
      cargando: false,
      perfil: null,
      iniciarSesion: vi.fn(),
      cerrarSesion: vi.fn(),
    }
    render(
      <AuthContext.Provider value={auth}>
        <MemoryRouter initialEntries={[`/r/${'a'.repeat(64)}`]}>
          <AppRoutes />
        </MemoryRouter>
      </AuthContext.Provider>,
    )
    expect(screen.getByText('Página pública de resultados')).toBeInTheDocument()
  })
})
