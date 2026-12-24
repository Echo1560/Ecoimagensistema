import { useEffect } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import type { Paciente } from '@/features/pacientes/api'
import { BuscadorGlobal } from './BuscadorGlobal'

const api = vi.hoisted(() => ({ buscarPacientes: vi.fn() }))
vi.mock('@/features/pacientes/api', () => ({ buscarPacientes: api.buscarPacientes }))

const ANA = { id: 7, nombres: 'Ana', apellidos: 'Pérez', identificacion: '1710034065' } as Paciente
const LUIS = {
  id: 8,
  nombres: 'Luis',
  apellidos: 'Pérez',
  identificacion: '1710034066',
} as Paciente

function Destino() {
  const u = useLocation()
  return <p data-testid="ruta">{u.pathname}</p>
}

/** `alWindow` hace de atajos de la página de abajo (como los de RecepcionPage). */
function Pagina({ alWindow }: { alWindow: (e: KeyboardEvent) => void }) {
  useEffect(() => {
    window.addEventListener('keydown', alWindow)
    return () => window.removeEventListener('keydown', alWindow)
  }, [alWindow])
  return null
}

function dibujar(rol: 'recepcion' | 'tecnico' = 'recepcion', alWindow = vi.fn()) {
  render(
    <MemoryRouter initialEntries={['/inicio']}>
      <Pagina alWindow={alWindow} />
      <BuscadorGlobal rol={rol} />
      <Routes>
        <Route path="*" element={<Destino />} />
      </Routes>
    </MemoryRouter>,
  )
  return alWindow
}

function abrirConCtrlK() {
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
  return screen.findByRole('combobox')
}

describe('BuscadorGlobal', () => {
  beforeEach(() => api.buscarPacientes.mockReset())

  it('Ctrl+K abre el diálogo', async () => {
    dibujar()
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    await abrirConCtrlK()
  })

  it('Enter lleva a Recepción (recepción) o al historial (técnico)', async () => {
    api.buscarPacientes.mockResolvedValue([ANA])
    dibujar('tecnico')
    const caja = await abrirConCtrlK()
    fireEvent.change(caja, { target: { value: 'ana' } })
    await screen.findByRole('option', { name: /Pérez Ana/ })
    fireEvent.keyDown(caja, { key: 'Enter' })
    await waitFor(() =>
      expect(screen.getByTestId('ruta')).toHaveTextContent('/pacientes/7/historial'),
    )
  })

  it('Enter lleva a la ficha en Recepción', async () => {
    api.buscarPacientes.mockResolvedValue([ANA])
    dibujar('recepcion')
    const caja = await abrirConCtrlK()
    fireEvent.change(caja, { target: { value: 'ana' } })
    await screen.findByRole('option', { name: /Pérez Ana/ })
    fireEvent.keyDown(caja, { key: 'Enter' })
    await waitFor(() => expect(screen.getByTestId('ruta')).toHaveTextContent('/recepcion'))
  })

  it('las teclas del diálogo (Esc, F2…F5) no llegan a los atajos de la página', async () => {
    const alWindow = dibujar()
    const caja = await abrirConCtrlK()
    alWindow.mockClear()
    for (const key of ['F2', 'F3', 'F4', 'F5', 'Escape']) fireEvent.keyDown(caja, { key })
    expect(alWindow).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.queryByRole('combobox')).not.toBeInTheDocument())
  })

  it('Enter durante la espera no abre un resultado de la búsqueda anterior', async () => {
    api.buscarPacientes.mockResolvedValueOnce([ANA]).mockResolvedValue([LUIS])
    dibujar()
    const caja = await abrirConCtrlK()
    fireEvent.change(caja, { target: { value: 'pe' } })
    await screen.findByRole('option', { name: /Pérez Ana/ })
    // Cambia el texto y pulsa Enter antes de que termine el debounce de 250 ms.
    fireEvent.change(caja, { target: { value: 'pere' } })
    await act(async () => {
      fireEvent.keyDown(caja, { key: 'Enter' })
    })
    expect(screen.getByTestId('ruta')).toHaveTextContent('/inicio')
    await screen.findByRole('option', { name: /Pérez Luis/ })
  })

  const opciones = () => screen.queryAllByRole('option').map((o) => o.textContent)

  it('«Ir a» encuentra pantallas sin tildes ni mayúsculas, solo las del rol', async () => {
    api.buscarPacientes.mockResolvedValue([])
    dibujar('recepcion')
    const caja = await abrirConCtrlK()
    fireEvent.change(caja, { target: { value: 'CATALOGO' } })
    expect(opciones()).toEqual(['Catálogo'])
    fireEvent.keyDown(caja, { key: 'Enter' })
    await waitFor(() => expect(screen.getByTestId('ruta')).toHaveTextContent('/catalogo'))
  })

  it('no ofrece pantallas ni acciones de otro rol', async () => {
    dibujar('tecnico')
    await abrirConCtrlK()
    expect(opciones()).toContain('Bandeja')
    for (const no of ['Caja', 'Usuarios', 'Nuevo paciente', 'Abrir caja']) {
      expect(opciones()).not.toContain(no)
    }
  })

  it('los pacientes van primero', async () => {
    api.buscarPacientes.mockResolvedValue([ANA])
    dibujar('recepcion')
    const caja = await abrirConCtrlK()
    fireEvent.change(caja, { target: { value: 'ca' } })
    await screen.findByRole('option', { name: /Pérez Ana/ })
    expect(opciones()[0]).toMatch(/Pérez Ana/)
    expect(opciones()).toContain('Caja')
  })

  it('con pacientes pendientes, Enter no abre una pantalla a medio escribir', async () => {
    api.buscarPacientes.mockResolvedValue([])
    dibujar('recepcion')
    const caja = await abrirConCtrlK()
    fireEvent.change(caja, { target: { value: 'cata' } })
    fireEvent.keyDown(caja, { key: 'Enter' })
    expect(screen.getByTestId('ruta')).toHaveTextContent('/inicio')
  })

  it('la acción «Nuevo paciente» lleva a Recepción', async () => {
    dibujar('recepcion')
    const caja = await abrirConCtrlK()
    fireEvent.keyDown(caja, { key: 'ArrowDown' })
    expect(screen.getByRole('option', { name: 'Nuevo paciente' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    fireEvent.keyDown(caja, { key: 'Enter' })
    await waitFor(() => expect(screen.getByTestId('ruta')).toHaveTextContent('/recepcion'))
  })
})
