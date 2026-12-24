import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { AuthContext, type EstadoAuth } from '@/features/auth/auth-context'
import type { Perfil } from '@/features/auth/permisos'
import { BandejaPage } from './BandejaPage'
import { accionesDe, agruparBandeja } from './bandeja'
import type { EstudioBandeja } from './api'

const api = vi.hoisted(() => ({ listarBandeja: vi.fn(), cambiarEstado: vi.fn() }))
vi.mock('./api', () => api)
const avisos = vi.hoisted(() => ({ notificarConPaso: vi.fn() }))
vi.mock('@/lib/notificaciones', () => avisos)
vi.mock('@/features/pacientes/valores', () => ({ hoyEcuador: () => '2026-12-10' }))

function estudio(p: Partial<EstudioBandeja>): EstudioBandeja {
  return {
    id: 1,
    area: 'LAB',
    atrasado: false,
    created_at: '2026-12-10T13:00:00Z',
    estado: 'PENDIENTE',
    estado_pago: 'PAGADO',
    fecha: '2026-12-10',
    fecha_compromiso: '2026-12-10T20:00:00Z',
    iniciado_at: null,
    orden_codigo: 'ORD-1',
    orden_id: 1,
    paciente_apellidos: 'Ficticio',
    paciente_edad: '30 años',
    paciente_id: 1,
    paciente_identificacion: '0000000000',
    paciente_nombres: 'Paciente',
    paciente_sexo: 'F',
    servicio: 'Biometría hemática',
    servicio_id: 1,
    tiempo_entrega: 'RUTINA',
    turno: 'L-001',
    validado_at: null,
    ...p,
  }
}

function Ruta() {
  return <p data-testid="ruta">{useLocation().pathname}</p>
}

/** Las acciones secundarias de la tarjeta están en «⋯». */
async function abrirMenu() {
  fireEvent.keyDown(await screen.findByRole('button', { name: /^Más acciones de/ }), {
    key: 'Enter',
  })
}

function montar(rol: 'tecnico' | 'admin' = 'tecnico', ruta = '/bandeja') {
  const perfil = {
    id: 'u1',
    nombre: 'Técnico Ficticio',
    rol,
    area: 'LAB',
    registro_profesional: null,
    activo: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  } as Perfil
  const auth: EstadoAuth = {
    cargando: false,
    perfil,
    iniciarSesion: vi.fn(),
    cerrarSesion: vi.fn(),
  }
  render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter initialEntries={[ruta]}>
        <BandejaPage />
        <Ruta />
      </MemoryRouter>
    </AuthContext.Provider>,
  )
}

describe('agruparBandeja', () => {
  it('nunca muestra estudios ANULADO', () => {
    const g = agruparBandeja([
      estudio({ id: 1, estado: 'ANULADO' }),
      estudio({ id: 2, estado: 'ANULADO', atrasado: true }),
      estudio({ id: 3, estado: 'PENDIENTE' }),
    ])
    const ids = Object.values(g)
      .flat()
      .map((e) => e.id)
    expect(ids).toEqual([3])
  })

  it('pone los vencidos en atrasados y filtra por turno', () => {
    const g = agruparBandeja(
      [
        estudio({ id: 1, atrasado: true, estado: 'EN_PROCESO' }),
        estudio({ id: 2, estado: 'POR_VALIDAR', turno: 'L-002' }),
      ],
      'l-002',
    )
    expect(g.atrasados).toHaveLength(0)
    expect(g.porValidar.map((e) => e.id)).toEqual([2])
  })

  it('ofrece la acción según el estado', () => {
    expect(accionesDe('PENDIENTE')[0]?.destino).toBe('EN_PROCESO')
    expect(accionesDe('EN_PROCESO')[0]?.destino).toBe('POR_VALIDAR')
    expect(accionesDe('COMPLETADO')[0]?.destino).toBe('ENTREGADO')
    expect(accionesDe('ANULADO')).toEqual([])
  })
})

describe('BandejaPage', () => {
  it('cada tarjeta enlaza al historial del paciente', async () => {
    api.listarBandeja.mockResolvedValue([estudio({ paciente_id: 9 })])
    montar()
    await abrirMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Historial del paciente' }))
    expect(screen.getByTestId('ruta')).toHaveTextContent('/pacientes/9/historial')
  })

  beforeEach(() => {
    api.listarBandeja.mockReset()
    api.cambiarEstado.mockReset()
    avisos.notificarConPaso.mockReset()
  })

  it('no muestra estudios anulados y resalta los atrasados', async () => {
    api.listarBandeja.mockResolvedValue([
      estudio({ id: 1, servicio: 'Hematología' }),
      estudio({ id: 2, servicio: 'Estudio anulado', estado: 'ANULADO' }),
      estudio({
        id: 3,
        servicio: 'Química',
        estado: 'EN_PROCESO',
        atrasado: true,
        fecha: '2026-12-01',
      }),
    ])
    montar()
    await screen.findByText(/Hematología/)
    expect(screen.queryByText(/Estudio anulado/)).toBeNull()
    const atrasados = screen.getByRole('region', { name: 'Atrasados' })
    expect(within(atrasados).getByText(/Química/)).toBeTruthy()
    expect(within(atrasados).getByText('Atrasado')).toBeTruthy()
  })

  it('cambia el estado y vuelve a cargar la bandeja', async () => {
    api.listarBandeja.mockResolvedValue([estudio({ id: 1 })])
    api.cambiarEstado.mockResolvedValueOnce(undefined)
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Iniciar' }))
    await waitFor(() => expect(api.cambiarEstado).toHaveBeenCalledWith(1, 'EN_PROCESO'))
    await waitFor(() => expect(api.listarBandeja).toHaveBeenCalledTimes(2))
  })

  it('tras Iniciar, la notificación ofrece ingresar resultados', async () => {
    api.listarBandeja.mockResolvedValue([estudio({ id: 4 })])
    api.cambiarEstado.mockResolvedValueOnce(undefined)
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Iniciar' }))
    await waitFor(() =>
      expect(avisos.notificarConPaso).toHaveBeenCalledWith(
        'Biometría hemática en proceso.',
        'Ingresar resultados',
        expect.any(Function),
      ),
    )
    act(() => avisos.notificarConPaso.mock.calls[0]![2]())
    expect(screen.getByTestId('ruta')).toHaveTextContent('/laboratorio/4')
  })

  it('pide al servidor la fecha de hoy y vuelve a pedir al cambiarla', async () => {
    api.listarBandeja.mockResolvedValue([])
    montar()
    await waitFor(() =>
      expect(api.listarBandeja).toHaveBeenCalledWith(
        expect.objectContaining({ fecha: '2026-12-10' }),
      ),
    )
    fireEvent.change(screen.getByLabelText('Fecha'), { target: { value: '2026-12-09' } })
    await waitFor(() =>
      expect(api.listarBandeja).toHaveBeenLastCalledWith(
        expect.objectContaining({ fecha: '2026-12-09' }),
      ),
    )
  })

  it('muestra en Atrasados un estudio de un día anterior', async () => {
    api.listarBandeja.mockResolvedValue([
      estudio({
        id: 5,
        servicio: 'Glucosa',
        estado: 'EN_PROCESO',
        atrasado: true,
        fecha: '2026-12-01',
      }),
    ])
    montar()
    const atrasados = await screen.findByRole('region', { name: 'Atrasados' })
    expect(within(atrasados).getByText(/Glucosa/)).toBeTruthy()
  })

  it('desactiva Iniciar si el estudio PENDIENTE no está pagado', async () => {
    api.listarBandeja.mockResolvedValue([estudio({ id: 1, estado_pago: 'PENDIENTE' })])
    montar()
    const boton = (await screen.findByRole('button', { name: 'Iniciar' })) as HTMLButtonElement
    expect(boton.disabled).toBe(true)
    expect(screen.getByText(/no se puede iniciar hasta que se pague/)).toBeTruthy()
  })

  it('permite Iniciar si el estudio está pagado', async () => {
    api.listarBandeja.mockResolvedValue([estudio({ id: 1, estado_pago: 'PAGADO' })])
    api.cambiarEstado.mockResolvedValueOnce(undefined)
    montar()
    const boton = (await screen.findByRole('button', { name: 'Iniciar' })) as HTMLButtonElement
    expect(boton.disabled).toBe(false)
    fireEvent.click(boton)
    await waitFor(() => expect(api.cambiarEstado).toHaveBeenCalledWith(1, 'EN_PROCESO'))
  })

  it('muestra la etiqueta "Por validar" en un atrasado POR_VALIDAR', async () => {
    api.listarBandeja.mockResolvedValue([
      estudio({ id: 7, estado: 'POR_VALIDAR', atrasado: true, fecha: '2026-12-01' }),
    ])
    montar()
    const atrasados = await screen.findByRole('region', { name: 'Atrasados' })
    expect(within(atrasados).getByText('Por validar')).toBeTruthy()
  })

  it('muestra el enlace Cargar archivos en estudios EN_PROCESO que no son de LAB', async () => {
    api.listarBandeja.mockResolvedValue([estudio({ id: 1, area: 'ECO', estado: 'EN_PROCESO' })])
    montar()
    await abrirMenu()
    expect(screen.queryByRole('menuitem', { name: 'Enviar a validar' })).toBeNull()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Cargar archivos' }))
    expect(screen.getByTestId('ruta')).toHaveTextContent('/estudios')
  })

  it('no muestra el enlace Cargar archivos en estudios de LAB', async () => {
    api.listarBandeja.mockResolvedValue([estudio({ id: 1, area: 'LAB', estado: 'EN_PROCESO' })])
    montar()
    await screen.findByText(/Biometría hemática/)
    await abrirMenu()
    expect(screen.queryByRole('menuitem', { name: 'Cargar archivos' })).toBeNull()
    expect(screen.queryByRole('menuitem', { name: 'Enviar a validar' })).toBeNull()
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    expect(screen.getByRole('link', { name: 'Ingresar resultados' }).getAttribute('href')).toBe(
      '/laboratorio/1',
    )
  })

  it('?estado= deja solo esa columna y cuenta sus estudios', async () => {
    api.listarBandeja.mockResolvedValue([
      estudio({ id: 1, estado: 'PENDIENTE' }),
      estudio({ id: 2, estado: 'EN_PROCESO' }),
      estudio({ id: 3, estado: 'EN_PROCESO' }),
    ])
    montar('tecnico', '/bandeja?estado=EN_PROCESO')
    expect(await screen.findByText('2 estudios')).toBeTruthy()
    expect(screen.getByRole('region', { name: 'En proceso' })).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Pendientes' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Limpiar filtros' }))
    expect(screen.getByText('3 estudios')).toBeTruthy()
  })
})
