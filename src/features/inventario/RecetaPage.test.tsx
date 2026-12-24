import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { AuthContext, type EstadoAuth } from '@/features/auth/auth-context'
import type { Perfil } from '@/features/auth/permisos'
import { RecetaPage } from './RecetaPage'
import type { Insumo, LineaReceta } from './recetaApi'

const api = vi.hoisted(() => ({
  listarServicios: vi.fn(),
  listarInsumos: vi.fn(),
  listarRecetaDeServicio: vi.fn(),
  listarRecetaDeInsumo: vi.fn(),
  agregarLinea: vi.fn(),
  actualizarLinea: vi.fn(),
}))

vi.mock('@/features/catalogo/api', () => ({ listarServicios: api.listarServicios }))
vi.mock('./recetaApi', () => ({
  listarInsumos: api.listarInsumos,
  listarRecetaDeServicio: api.listarRecetaDeServicio,
  listarRecetaDeInsumo: api.listarRecetaDeInsumo,
  agregarLinea: api.agregarLinea,
  actualizarLinea: api.actualizarLinea,
}))

function insumo(p: Partial<Insumo>): Insumo {
  return {
    id: 1,
    codigo: 'PLACA',
    nombre: 'Placa panorámica',
    unidad: 'unidad',
    categoria: 'RX',
    area: null,
    activo: true,
    controla_caducidad: false,
    stock_minimo: 0,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...p,
  } as Insumo
}

function linea(p: Partial<LineaReceta>): LineaReceta {
  return {
    id: 10,
    servicio_id: 1,
    insumo_id: 2,
    cantidad: 2,
    activo: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...p,
  } as LineaReceta
}

const SERVICIOS = [
  { id: 1, codigo: 'RX-PAN', nombre: 'RX panorámica' },
  { id: 2, codigo: 'RX-TOR', nombre: 'Rx de tórax' },
]
const INSUMOS = [
  insumo({ id: 1, nombre: 'Placa panorámica' }),
  insumo({ id: 2, nombre: 'Gel', unidad: 'ml' }),
  insumo({ id: 3, nombre: 'Insumo retirado', activo: false }),
]

async function montar(rol = 'admin') {
  const perfil = {
    id: 'u1',
    nombre: 'Usuario Ficticio',
    rol,
    area: null,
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
      <RecetaPage />
    </AuthContext.Provider>,
  )
  await waitFor(() => expect(screen.queryByText('Cargando…')).not.toBeInTheDocument())
}

async function elegirServicio(id: string) {
  fireEvent.change(screen.getByLabelText('Servicio'), { target: { value: id } })
  await waitFor(() => expect(api.listarRecetaDeServicio).toHaveBeenCalled())
  await waitFor(() => expect(screen.queryByText('Cargando…')).not.toBeInTheDocument())
}

function formAgregar() {
  if (!screen.queryByRole('form')) {
    fireEvent.click(screen.getByRole('button', { name: 'Agregar insumo' }))
  }
  return within(screen.getByRole('form', { name: 'Agregar insumo a la receta' }))
}

beforeEach(() => {
  vi.resetAllMocks()
  api.listarServicios.mockResolvedValue(SERVICIOS)
  api.listarInsumos.mockResolvedValue(INSUMOS)
  api.listarRecetaDeServicio.mockResolvedValue([linea({})])
  api.listarRecetaDeInsumo.mockResolvedValue([])
  api.agregarLinea.mockResolvedValue(undefined)
  api.actualizarLinea.mockResolvedValue(undefined)
})

describe('RecetaPage', () => {
  it('agrega una línea válida y recarga la receta', async () => {
    await montar()
    await elegirServicio('1')
    fireEvent.change(formAgregar().getByLabelText('Insumo'), { target: { value: '1' } })
    fireEvent.change(formAgregar().getByLabelText('Cantidad'), { target: { value: '1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Agregar a la receta' }))
    await waitFor(() =>
      expect(api.agregarLinea).toHaveBeenCalledWith({
        servicioId: 1,
        insumoId: 1,
        cantidad: '1',
      }),
    )
    await waitFor(() => expect(api.listarRecetaDeServicio).toHaveBeenCalledTimes(2))
  })

  it.each(['0', '1.2345'])('rechaza la cantidad inválida %s sin llamar a la API', async (valor) => {
    await montar()
    await elegirServicio('1')
    fireEvent.change(formAgregar().getByLabelText('Insumo'), { target: { value: '1' } })
    fireEvent.change(formAgregar().getByLabelText('Cantidad'), { target: { value: valor } })
    fireEvent.click(screen.getByRole('button', { name: 'Agregar a la receta' }))
    expect(formAgregar().getByLabelText('Cantidad')).toHaveAccessibleDescription(/mayor que cero/)
    expect(api.agregarLinea).not.toHaveBeenCalled()
  })

  it('excluye del desplegable los insumos inactivos y los ya usados', async () => {
    await montar()
    await elegirServicio('1')
    const opciones = formAgregar()
      .getAllByRole('option')
      .map((o) => o.textContent)
    expect(opciones).toContain('Placa panorámica (unidad)')
    expect(opciones).not.toContain('Gel (ml)')
    expect(opciones).not.toContain('Insumo retirado (unidad)')
  })

  it('desactiva una línea con su cantidad actual y activo invertido', async () => {
    await montar()
    await elegirServicio('1')
    fireEvent.click(screen.getByRole('button', { name: 'Desactivar Gel' }))
    await waitFor(() =>
      expect(api.actualizarLinea).toHaveBeenCalledWith(10, { cantidad: '2', activo: false }),
    )
  })

  it('activa una línea inactiva', async () => {
    api.listarRecetaDeServicio.mockResolvedValue([linea({ activo: false })])
    await montar()
    await elegirServicio('1')
    fireEvent.click(screen.getByRole('button', { name: 'Activar Gel' }))
    await waitFor(() =>
      expect(api.actualizarLinea).toHaveBeenCalledWith(10, { cantidad: '2', activo: true }),
    )
  })

  it('habilita Guardar solo si la cantidad cambió', async () => {
    await montar()
    await elegirServicio('1')
    fireEvent.click(screen.getByRole('button', { name: 'Editar cantidad de Gel' }))
    const guardar = screen.getByRole('button', { name: 'Guardar' })
    expect(guardar).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Cantidad'), { target: { value: '3' } })
    expect(guardar).toBeEnabled()
    fireEvent.click(guardar)
    await waitFor(() =>
      expect(api.actualizarLinea).toHaveBeenCalledWith(10, { cantidad: '3', activo: true }),
    )
  })

  it('lista los servicios que usan un insumo y marca los inactivos', async () => {
    api.listarRecetaDeInsumo.mockResolvedValue([
      linea({ id: 20, servicio_id: 1, insumo_id: 1, cantidad: 1 }),
      linea({ id: 21, servicio_id: 2, insumo_id: 1, cantidad: 2, activo: false }),
    ])
    await montar()
    const bloque = within(screen.getByRole('region', { name: 'Servicios que usan un insumo' }))
    fireEvent.change(bloque.getByLabelText('Insumo'), { target: { value: '1' } })
    expect(await screen.findByText(/RX-PAN · RX panorámica/)).toBeInTheDocument()
    const inactivo = bloque.getByText(/RX-TOR · Rx de tórax/).closest('tr')!
    expect(within(inactivo).getByText('Inactivo')).toBeInTheDocument()
  })

  it('para Recepción/Técnico no ofrece edición', async () => {
    await montar('tecnico')
    await elegirServicio('1')
    expect(screen.queryByRole('button', { name: 'Agregar insumo' })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Editar / })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Desactivar / })).toBeNull()
  })
})
