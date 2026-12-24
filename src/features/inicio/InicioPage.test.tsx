import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { AuthContext, type EstadoAuth } from '@/features/auth/auth-context'
import type { Perfil } from '@/features/auth/permisos'
import { InicioPage } from './InicioPage'

const api = vi.hoisted(() => ({
  cargarInicioRecepcion: vi.fn(),
  cargarInicioTecnico: vi.fn(),
  cargarInicioAdmin: vi.fn(),
}))
vi.mock('./api', () => api)
const respaldo = vi.hoisted(() => ({ cargarEstadoRespaldo: vi.fn() }))
vi.mock('./respaldo', async (orig) => ({
  ...(await orig<typeof import('./respaldo')>()),
  cargarEstadoRespaldo: respaldo.cargarEstadoRespaldo,
}))
vi.mock('./ResumenAyer', () => ({ ResumenAyer: () => <p>Resumen de ayer</p> }))
vi.mock('@/features/panel/PanelNegocioPage', () => ({ PanelNegocioContenido: () => <p>Panel</p> }))

function montar(rol: string) {
  const perfil = { id: 'u1', nombre: 'Ana', rol } as Perfil
  const valor: EstadoAuth = {
    cargando: false,
    perfil,
    iniciarSesion: vi.fn(),
    cerrarSesion: vi.fn(),
  }
  return render(
    <AuthContext.Provider value={valor}>
      <MemoryRouter>
        <InicioPage />
      </MemoryRouter>
    </AuthContext.Provider>,
  )
}

describe('InicioPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    respaldo.cargarEstadoRespaldo.mockResolvedValue({ aplica: false, estado: 'NO_APLICA' })
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: true, media: q }))
  })
  afterEach(() => vi.unstubAllGlobals())

  it('recepción: muestra esqueletos y luego caja, turnos y listos', async () => {
    api.cargarInicioRecepcion.mockResolvedValue({
      caja: { estado: 'ABIERTA', fondo_inicial: '50.00' },
      turnos: 7,
      enEspera: 0,
      listos: 3,
    })
    montar('recepcion')
    expect(screen.getAllByTestId('esqueleto').length).toBeGreaterThan(0)
    expect(await screen.findByText('Abierta')).toBeInTheDocument()
    expect(screen.getAllByText('7').length).toBeGreaterThan(0)
    expect(screen.getAllByText('3').length).toBeGreaterThan(0)
    expect(screen.getByRole('link', { name: /nueva orden/i })).toHaveAttribute('href', '/recepcion')
    expect(api.cargarInicioAdmin).not.toHaveBeenCalled()
  })

  it('recepción: la tarjeta En espera muestra los turnos por área y lleva a /turnos', async () => {
    api.cargarInicioRecepcion.mockResolvedValue({
      caja: null,
      turnos: 9,
      enEspera: 7,
      listos: 0,
      espera: { LAB: 4, ECO: 2, RX: 1, DEN: 0 },
    })
    montar('recepcion')
    const enlace = await screen.findByRole('link', { name: /En espera/ })
    expect(enlace).toHaveAttribute('href', '/turnos?estado=EN_ESPERA')
    expect(enlace).toHaveTextContent('LAB 4 · ECO 2 · RX 1 · DEN 0')
  })

  it('recepción: caja cerrada', async () => {
    api.cargarInicioRecepcion.mockResolvedValue({ caja: null, turnos: 0, listos: 0 })
    montar('recepcion')
    expect(await screen.findByText('Cerrada')).toBeInTheDocument()
  })

  it('técnico: solo carga el resumen de su bandeja', async () => {
    api.cargarInicioTecnico.mockResolvedValue({
      pendientes: 4,
      enProceso: 2,
      porValidar: 1,
      completados: 0,
      atrasados: 5,
    })
    montar('tecnico')
    expect(await screen.findByText('Atrasados')).toBeInTheDocument()
    expect(screen.getAllByText('5').length).toBeGreaterThan(0)
    expect(api.cargarInicioRecepcion).not.toHaveBeenCalled()
    expect(api.cargarInicioAdmin).not.toHaveBeenCalled()
  })

  it('admin: ingresos en dólares y alertas', async () => {
    api.cargarInicioAdmin.mockResolvedValue({
      ingresosDia: '120.50',
      ingresosSemana: '800.00',
      alertas: { lotes: 1, reposicion: 2, faltantes: 4 },
      cajasAbiertas: 1,
    })
    montar('admin')
    expect((await screen.findAllByText('$120,50')).length).toBeGreaterThan(0)
    expect(screen.getAllByText('$800,00').length).toBeGreaterThan(0)
    expect(screen.getAllByText('3').length).toBeGreaterThan(0)
    expect(screen.getAllByText('4').length).toBeGreaterThan(0)
  })

  it('aviso de respaldo: lo piden admin y dueño; recepción y técnico no', async () => {
    respaldo.cargarEstadoRespaldo.mockResolvedValue({ aplica: false, estado: 'NO_APLICA' })
    api.cargarInicioAdmin.mockResolvedValue({
      ingresosDia: '0',
      ingresosSemana: '0',
      alertas: { lotes: 0, reposicion: 0, faltantes: 0 },
      cajasAbiertas: 0,
    })
    api.cargarInicioRecepcion.mockResolvedValue({ caja: null, turnos: 0, listos: 0 })
    api.cargarInicioTecnico.mockResolvedValue({
      pendientes: 0,
      enProceso: 0,
      porValidar: 0,
      completados: 0,
      atrasados: 0,
    })
    for (const rol of ['recepcion', 'tecnico']) {
      const { unmount } = montar(rol)
      await screen.findAllByText(/./)
      unmount()
    }
    expect(respaldo.cargarEstadoRespaldo).not.toHaveBeenCalled()
    for (const rol of ['admin', 'dueno']) {
      const { unmount } = montar(rol)
      expect(await screen.findByTestId('respaldo-no-aplica')).toBeInTheDocument()
      unmount()
    }
    expect(respaldo.cargarEstadoRespaldo).toHaveBeenCalledTimes(2)
  })

  it('muestra el error en lenguaje claro', async () => {
    api.cargarInicioTecnico.mockRejectedValue(new Error('x'))
    montar('tecnico')
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo cargar')
  })

  it('recepción: con el cierre hecho, la caja sale cerrada', async () => {
    api.cargarInicioRecepcion.mockResolvedValue({
      caja: { estado: 'CERRADA', fondo_inicial: '50.00' },
      turnos: 0,
      enEspera: 0,
      listos: 0,
    })
    montar('recepcion')
    expect(await screen.findByText('Cerrada')).toBeInTheDocument()
    expect(screen.queryByText('Abierta')).toBeNull()
  })

  it('técnico: cada tarjeta lleva a su columna de la bandeja, los atrasados primero', async () => {
    api.cargarInicioTecnico.mockResolvedValue({
      pendientes: 4,
      enProceso: 2,
      porValidar: 1,
      completados: 0,
      atrasados: 5,
    })
    montar('tecnico')
    await screen.findAllByText('5')
    const destinos = screen.getAllByRole('link').map((a) => a.getAttribute('href'))
    expect(destinos).toEqual([
      '/bandeja',
      '/bandeja?estado=ATRASADO',
      '/bandeja?estado=PENDIENTE',
      '/bandeja?estado=EN_PROCESO',
      '/bandeja?estado=POR_VALIDAR',
      '/bandeja?estado=COMPLETADO',
    ])
  })

  it('si no se pudo cargar no muestra ceros y «Reintentar» vuelve a pedirlo', async () => {
    api.cargarInicioAdmin.mockRejectedValueOnce(new Error('x'))
    api.cargarInicioAdmin.mockResolvedValueOnce({
      ingresosDia: '120.50',
      ingresosSemana: '800.00',
      alertas: { lotes: 1, reposicion: 2, faltantes: 4 },
      cajasAbiertas: 1,
    })
    montar('admin')
    const reintentar = await screen.findByRole('button', { name: 'Reintentar' })
    expect(screen.getAllByText('—')).toHaveLength(5)
    expect(screen.queryByText('$0,00')).toBeNull()
    fireEvent.click(reintentar)
    expect((await screen.findAllByText('$120,50')).length).toBeGreaterThan(0)
  })
})
