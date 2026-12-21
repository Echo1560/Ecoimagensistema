import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MedicosPage } from './MedicosPage'

const api = vi.hoisted(() => ({
  listarMedicos: vi.fn(),
  crearMedico: vi.fn(),
  actualizarMedico: vi.fn(),
  fusionarMedicos: vi.fn(),
}))
vi.mock('./api', () => api)

const base = { telefono: null, activo: true }
const MEDICOS = [
  {
    ...base,
    id: 1,
    nombres: 'Dr. Pérez',
    especialidad: 'Cardiología',
    institucion: null,
    ordenes: 4,
  },
  {
    ...base,
    id: 2,
    nombres: 'Dr Perez',
    especialidad: null,
    institucion: 'Clínica Sur',
    ordenes: 1,
  },
  {
    ...base,
    id: 3,
    nombres: 'Dra. Vieja',
    especialidad: null,
    institucion: null,
    ordenes: 0,
    activo: false,
  },
]

beforeEach(() => {
  vi.resetAllMocks()
  api.listarMedicos.mockResolvedValue(MEDICOS)
})

describe('MedicosPage', () => {
  it('lista los activos y muestra los desactivados al pedirlo', async () => {
    render(<MedicosPage />)
    expect(await screen.findByText('Dr. Pérez')).toBeInTheDocument()
    expect(screen.queryByText('Dra. Vieja')).not.toBeInTheDocument()
    fireEvent.click(screen.getByLabelText('Mostrar desactivados'))
    expect(screen.getByText('Dra. Vieja')).toBeInTheDocument()
  })

  it('fusiona un duplicado con motivo y avisa cuántas órdenes se reasignaron', async () => {
    api.fusionarMedicos.mockResolvedValue({ origen_id: 2, destino_id: 1, ordenes_reasignadas: 1 })
    render(<MedicosPage />)
    await screen.findByText('Dr. Pérez')
    fireEvent.click(screen.getByRole('button', { name: 'Fusionar Dr Perez con otro médico' }))
    const dialogo = await screen.findByRole('dialog')
    const enviar = within(dialogo).getByRole('button', { name: 'Fusionar' })
    expect(enviar).toBeDisabled()
    fireEvent.change(within(dialogo).getByLabelText(/Fusionar en/), { target: { value: '1' } })
    fireEvent.change(within(dialogo).getByLabelText('Motivo'), { target: { value: 'Duplicado' } })
    fireEvent.click(enviar)
    await waitFor(() => expect(api.fusionarMedicos).toHaveBeenCalledWith(2, 1, 'Duplicado'))
    expect(await screen.findByRole('status')).toHaveTextContent('1 orden(es) reasignada(s)')
  })

  it('el destino no incluye al médico que se fusiona', async () => {
    render(<MedicosPage />)
    await screen.findByText('Dr. Pérez')
    fireEvent.click(screen.getByRole('button', { name: 'Fusionar Dr Perez con otro médico' }))
    const dialogo = await screen.findByRole('dialog')
    const opciones = within(dialogo)
      .getAllByRole('option')
      .map((o) => o.textContent)
    expect(opciones.some((t) => t?.includes('Dr Perez'))).toBe(false)
    expect(opciones.some((t) => t?.includes('Dr. Pérez'))).toBe(true)
  })

  it('crea un médico y avisa si ya existía', async () => {
    api.crearMedico.mockResolvedValue({ id: 1, nombres: 'Dr. Pérez', creado: false })
    render(<MedicosPage />)
    await screen.findByText('Dr. Pérez')
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo médico' }))
    fireEvent.change(screen.getByLabelText('Nombres'), { target: { value: 'dr perez' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByRole('status')).toHaveTextContent('ya estaba en el catálogo')
  })

  it('desactiva un médico conservando sus datos', async () => {
    api.actualizarMedico.mockResolvedValue(undefined)
    render(<MedicosPage />)
    await screen.findByText('Dr. Pérez')
    fireEvent.click(screen.getByRole('button', { name: 'Desactivar Dr. Pérez' }))
    await waitFor(() =>
      expect(api.actualizarMedico).toHaveBeenCalledWith(
        1,
        { nombres: 'Dr. Pérez', especialidad: 'Cardiología', telefono: '', institucion: '' },
        false,
      ),
    )
  })

  it('muestra el error de la RPC', async () => {
    api.listarMedicos.mockRejectedValue(new Error('sin permiso'))
    render(<MedicosPage />)
    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })
})
