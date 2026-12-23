import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { PlantillasInformePage } from './PlantillasInformePage'
import type { PlantillaInforme } from './api'

const api = vi.hoisted(() => ({
  listarPlantillas: vi.fn(),
  crearPlantilla: vi.fn(),
  actualizarPlantilla: vi.fn(),
  cambiarActivaPlantilla: vi.fn(),
}))
vi.mock('./api', () => api)
const catalogo = vi.hoisted(() => ({ listarServicios: vi.fn() }))
vi.mock('@/features/catalogo/api', () => catalogo)

const p: PlantillaInforme = {
  id: 3,
  area: 'ECO',
  servicio_id: null,
  nombre: 'Tiroides',
  titulo: 'Ecografía de tiroides',
  secciones: [{ titulo: 'Istmo', texto: 'De ___ mm.' }],
  conclusion: 'Normal.',
  activo: true,
}

beforeEach(() => {
  vi.clearAllMocks()
  api.listarPlantillas.mockResolvedValue([
    p,
    { ...p, id: 4, area: 'RX', nombre: 'Tórax PA', activo: false },
  ])
  catalogo.listarServicios.mockResolvedValue([{ id: 9, area: 'ECO', nombre: 'Eco tiroides' }])
  api.crearPlantilla.mockResolvedValue(undefined)
  api.actualizarPlantilla.mockResolvedValue(undefined)
  api.cambiarActivaPlantilla.mockResolvedValue(undefined)
})

const montar = () =>
  render(
    <MemoryRouter>
      <PlantillasInformePage />
    </MemoryRouter>,
  )

describe('PlantillasInformePage', () => {
  it('lista por área y marca las inactivas', async () => {
    montar()
    expect(await screen.findByText('Tiroides')).toBeTruthy()
    expect(screen.getByText('Tórax PA')).toBeTruthy()
    expect(screen.getByText(/Inactiva/)).toBeTruthy()
  })

  it('desactiva una plantilla', async () => {
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Desactivar Tiroides' }))
    await waitFor(() => expect(api.cambiarActivaPlantilla).toHaveBeenCalledWith(3, false))
  })

  it('crea una plantilla nueva asignada a un servicio', async () => {
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Nueva plantilla' }))
    fireEvent.change(screen.getByLabelText('Servicio'), { target: { value: '9' } })
    fireEvent.change(screen.getByLabelText('Nombre de la plantilla'), {
      target: { value: 'Mi plantilla' },
    })
    fireEvent.change(screen.getByLabelText('Título del informe'), {
      target: { value: 'Mi informe' },
    })
    fireEvent.change(screen.getByLabelText('Título de la sección 1'), {
      target: { value: 'Hallazgos' },
    })
    fireEvent.change(screen.getByLabelText('Texto predefinido de la sección 1'), {
      target: { value: '___' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Agregar sección' }))
    expect(screen.getByLabelText('Título de la sección 2')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Título de la sección 2'), { target: { value: 'Otra' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar plantilla' }))
    await waitFor(() =>
      expect(api.crearPlantilla).toHaveBeenCalledWith({
        area: 'ECO',
        servicio_id: 9,
        nombre: 'Mi plantilla',
        titulo: 'Mi informe',
        secciones: [
          { titulo: 'Hallazgos', texto: '___' },
          { titulo: 'Otra', texto: '' },
        ],
        conclusion: '',
        activo: true,
      }),
    )
  })

  it('edita una plantilla: el área no se puede cambiar', async () => {
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Editar Tiroides' }))
    expect(screen.getByLabelText('Área')).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Texto predefinido de la sección 1'), {
      target: { value: 'De 4 mm.' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar plantilla' }))
    await waitFor(() =>
      expect(api.actualizarPlantilla).toHaveBeenCalledWith(
        3,
        expect.objectContaining({ secciones: [{ titulo: 'Istmo', texto: 'De 4 mm.' }] }),
      ),
    )
  })

  it('muestra el error de la BD', async () => {
    api.cambiarActivaPlantilla.mockRejectedValue(new Error('No tiene permisos'))
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Desactivar Tiroides' }))
    expect(await screen.findByRole('alert')).toBeTruthy()
  })
})
