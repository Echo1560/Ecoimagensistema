import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { RecepcionPage } from './RecepcionPage'
import type { Paciente } from './api'

const api = vi.hoisted(() => ({
  buscarPacientes: vi.fn(),
  crearPaciente: vi.fn(),
  actualizarPaciente: vi.fn(),
}))

vi.mock('@/features/ordenes/api', () => ({
  ordenesPaciente: vi.fn().mockResolvedValue([]),
  anularOrden: vi.fn(),
  consumoOrden: vi.fn().mockResolvedValue([]),
}))

vi.mock('./api', () => ({
  buscarPacientes: api.buscarPacientes,
  crearPaciente: api.crearPaciente,
  actualizarPaciente: api.actualizarPaciente,
}))

function paciente(p: Partial<Paciente>): Paciente {
  return {
    id: 1,
    tipo_identificacion: 'CEDULA',
    identificacion: '1710034065',
    nombres: 'Prueba',
    apellidos: 'Núñez Ficticio',
    sexo: 'F',
    fecha_nacimiento: '1990-03-15',
    telefono: '0991234567',
    correo: null,
    direccion: null,
    representante: null,
    edad: '36 años 8 meses',
    ...p,
  } as Paciente
}

const MENOR = paciente({
  id: 2,
  tipo_identificacion: 'OTRO',
  identificacion: '1710034065-1',
  nombres: 'Bebé',
  fecha_nacimiento: '2026-01-10',
  representante: 'Prueba Núñez Ficticio (madre)',
  edad: '10 meses',
})

function buscar(texto: string) {
  render(<RecepcionPage />)
  fireEvent.change(screen.getByLabelText(/Identificación o apellidos/), {
    target: { value: texto },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Buscar' }))
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('RecepcionPage — búsqueda', () => {
  it('con coincidencia exacta abre la ficha', async () => {
    api.buscarPacientes.mockResolvedValue([paciente({}), MENOR])
    buscar('1710034065')

    expect(await screen.findByRole('article', { name: 'Ficha del paciente' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /Núñez Ficticio Prueba/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Crear paciente/ })).not.toBeInTheDocument()
  })

  it('si solo existe el menor con sufijo, muestra la lista y ofrece crear con la cédula, sin abrir la ficha', async () => {
    api.buscarPacientes.mockResolvedValue([MENOR])
    buscar('1710034065')

    expect(await screen.findByText(/1 paciente encontrado/)).toBeInTheDocument()
    expect(screen.getByText('1710034065-1')).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Crear paciente con 1710034065' }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('article', { name: 'Ficha del paciente' })).not.toBeInTheDocument()
  })

  it('«Crear paciente con …» abre el alta con la identificación precargada', async () => {
    api.buscarPacientes.mockResolvedValue([MENOR])
    buscar('1710034065')

    fireEvent.click(await screen.findByRole('button', { name: 'Crear paciente con 1710034065' }))

    await waitFor(() => expect(screen.getByDisplayValue('1710034065')).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: 'Buscar' })).not.toBeInTheDocument()
  })

  it('sin resultados ofrece crear el paciente', async () => {
    api.buscarPacientes.mockResolvedValue([])
    buscar('1710034065')

    expect(await screen.findByText(/No se encontró ningún paciente/)).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Crear paciente con 1710034065' }),
    ).toBeInTheDocument()
  })

  it('búsqueda por apellidos con resultados: lista sin botón de alta ni ficha automática', async () => {
    api.buscarPacientes.mockResolvedValue([paciente({})])
    buscar('Núñez')

    expect(await screen.findByText(/1 paciente encontrado/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Crear paciente/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('article', { name: 'Ficha del paciente' })).not.toBeInTheDocument()
  })

  it('un solo carácter no consulta y avisa', async () => {
    buscar('1')

    expect(await screen.findByRole('alert')).toHaveTextContent('Escriba al menos 2 caracteres')
    expect(api.buscarPacientes).not.toHaveBeenCalled()
  })

  it('elegir un resultado de la lista abre su ficha', async () => {
    api.buscarPacientes.mockResolvedValue([MENOR])
    buscar('1710034065')

    fireEvent.click(await screen.findByRole('button', { name: /Núñez Ficticio Bebé/ }))

    const ficha = await screen.findByRole('article', { name: 'Ficha del paciente' })
    expect(ficha).toHaveTextContent('Prueba Núñez Ficticio (madre)')
  })
})
