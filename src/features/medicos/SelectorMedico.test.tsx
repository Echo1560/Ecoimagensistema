import { useState } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { SelectorMedico, type MedicoElegido } from './SelectorMedico'

const api = vi.hoisted(() => ({ buscarMedicos: vi.fn(), crearMedico: vi.fn() }))
vi.mock('./api', () => ({ buscarMedicos: api.buscarMedicos, crearMedico: api.crearMedico }))

const PEREZ = {
  id: 5,
  nombres: 'Dr. Pérez',
  especialidad: 'Cardiología',
  institucion: 'Clínica Sur',
  telefono: null,
  activo: true,
  ordenes: 3,
}

let ultimo: MedicoElegido = { id: null, texto: '' }
function Caja() {
  const [v, setV] = useState<MedicoElegido>({ id: null, texto: '' })
  return (
    <SelectorMedico
      value={v}
      onChange={(n) => {
        ultimo = n
        setV(n)
      }}
    />
  )
}

beforeEach(() => {
  vi.resetAllMocks()
  ultimo = { id: null, texto: '' }
})

async function escribir(texto: string) {
  const campo = screen.getByRole('combobox')
  fireEvent.focus(campo)
  fireEvent.change(campo, { target: { value: texto } })
  return campo
}

describe('SelectorMedico', () => {
  it('sugiere médicos del catálogo y elige uno con un clic', async () => {
    api.buscarMedicos.mockResolvedValue([PEREZ])
    render(<Caja />)
    await escribir('Dr Perez')
    fireEvent.click(await screen.findByRole('option', { name: /Dr\. Pérez/ }))
    expect(ultimo).toEqual({ id: 5, texto: 'Dr. Pérez' })
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(api.buscarMedicos).toHaveBeenCalledWith('Dr Perez')
  })

  it('ofrece «+ Agregar» cuando no existe y lo crea en el momento', async () => {
    api.buscarMedicos.mockResolvedValue([])
    api.crearMedico.mockResolvedValue({ ...PEREZ, id: 9, nombres: 'Dra. Nueva', creado: true })
    render(<Caja />)
    await escribir('Dra. Nueva')
    fireEvent.click(await screen.findByRole('option', { name: '+ Agregar Dra. Nueva' }))
    await waitFor(() => expect(ultimo).toEqual({ id: 9, texto: 'Dra. Nueva' }))
    expect(api.crearMedico).toHaveBeenCalledWith({ nombres: 'Dra. Nueva' })
  })

  it('no ofrece agregar si el nombre ya está en la lista', async () => {
    api.buscarMedicos.mockResolvedValue([PEREZ])
    render(<Caja />)
    await escribir('Dr. Pérez')
    await screen.findByRole('option', { name: /Dr\. Pérez/ })
    expect(screen.queryByRole('option', { name: /Agregar/ })).not.toBeInTheDocument()
  })

  it('se maneja con teclado: flecha abajo y Enter', async () => {
    api.buscarMedicos.mockResolvedValue([PEREZ])
    render(<Caja />)
    const campo = await escribir('Pér')
    await screen.findByRole('option', { name: /Dr\. Pérez/ })
    fireEvent.keyDown(campo, { key: 'ArrowDown' })
    fireEvent.keyDown(campo, { key: 'Enter' })
    expect(ultimo.id).toBe(5)
  })

  it('muestra el error si falla la búsqueda', async () => {
    api.buscarMedicos.mockRejectedValue(new Error('x'))
    render(<Caja />)
    await escribir('Pérez')
    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })
})
