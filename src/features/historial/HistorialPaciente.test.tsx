import { MemoryRouter } from 'react-router-dom'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ErrorApp } from '@/lib/errores'
import { HistorialPaciente } from './HistorialPaciente'
import type { OrdenHistorial } from './api'

const api = vi.hoisted(() => ({ historialPaciente: vi.fn() }))

vi.mock('./api', () => ({ historialPaciente: api.historialPaciente }))
vi.mock('@/features/estudios/ArchivosEstudio', () => ({
  ArchivosEstudio: ({ estudioId }: { estudioId: number }) => (
    <p>Archivos del estudio {estudioId}</p>
  ),
}))

const LAB: OrdenHistorial = {
  orden_id: 1,
  codigo: 'ORD-000001',
  fecha: '2026-12-01',
  created_at: '2026-12-01T15:00:00Z',
  estado_pago: 'PAGADO',
  anulada_at: null,
  estudios: [
    {
      id: 10,
      servicio: 'Hematología',
      area: 'LAB',
      estado: 'COMPLETADO',
      fecha_compromiso: '2026-12-01T20:00:00Z',
      iniciado_at: '2026-12-01T16:00:00Z',
      validado_at: '2026-12-01T18:00:00Z',
      validado_nombre: 'Lab Ficticia',
      entregado_at: null,
      tiene_resultados: true,
      archivos: [],
    },
  ],
}

const ECO: OrdenHistorial = {
  orden_id: 2,
  codigo: 'ORD-000002',
  fecha: '2026-12-05',
  created_at: '2026-12-05T15:00:00Z',
  estado_pago: 'ANULADO',
  anulada_at: '2026-12-05T17:00:00Z',
  estudios: [
    {
      id: 20,
      servicio: 'Ecografía renal',
      area: 'ECO',
      estado: 'ANULADO',
      fecha_compromiso: '2026-12-05T20:00:00Z',
      iniciado_at: null,
      validado_at: null,
      validado_nombre: null,
      entregado_at: null,
      tiene_resultados: false,
      archivos: [
        {
          id: 1,
          nombre_original: 'informe.pdf',
          tipo_mime: 'application/pdf',
          created_at: '2026-12-05T16:00:00Z',
        },
      ],
    },
  ],
}

function pintar() {
  return render(
    <MemoryRouter>
      <HistorialPaciente pacienteId={7} />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('HistorialPaciente', () => {
  it('muestra las órdenes en el orden recibido, con estados, enlace a resultados y archivos', async () => {
    api.historialPaciente.mockResolvedValue([ECO, LAB])
    pintar()
    const items = await screen.findAllByRole('listitem', { name: /Historial de la orden/ })
    expect(api.historialPaciente).toHaveBeenCalledWith(7, { area: '', desde: '', hasta: '' })
    expect(items.map((i) => i.getAttribute('aria-label'))).toEqual([
      'Historial de la orden ORD-000002',
      'Historial de la orden ORD-000001',
    ])
    expect(within(items[0]!).getByText(/Anulada el/)).toBeInTheDocument()
    expect(within(items[0]!).getByText('Archivos del estudio 20')).toBeInTheDocument()
    expect(within(items[1]!).getByText('Completado')).toBeInTheDocument()
    expect(within(items[1]!).getByText(/Validado por Lab Ficticia: /)).toBeInTheDocument()
    expect(
      within(items[1]!).getByRole('link', { name: 'Ver resultados de Hematología' }),
    ).toHaveAttribute('href', '/laboratorio/10')
  })

  it('vuelve a consultar con el área y las fechas elegidas', async () => {
    api.historialPaciente.mockResolvedValue([LAB])
    pintar()
    await screen.findByRole('listitem', { name: /ORD-000001/ })
    fireEvent.change(screen.getByLabelText('Área'), { target: { value: 'LAB' } })
    await waitFor(() =>
      expect(api.historialPaciente).toHaveBeenLastCalledWith(7, {
        area: 'LAB',
        desde: '',
        hasta: '',
      }),
    )
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-12-01' } })
    await waitFor(() =>
      expect(api.historialPaciente).toHaveBeenLastCalledWith(7, {
        area: 'LAB',
        desde: '2026-12-01',
        hasta: '',
      }),
    )
  })

  it('avisa y oculta la lista si el rango de fechas es inválido, sin consultar', async () => {
    api.historialPaciente.mockResolvedValue([LAB])
    pintar()
    await screen.findByRole('listitem', { name: /ORD-000001/ })
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-12-10' } })
    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '2026-12-01' } })
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'La fecha inicial no puede ser posterior a la final.',
    )
    expect(screen.queryByRole('listitem', { name: /ORD-000001/ })).not.toBeInTheDocument()
    expect(api.historialPaciente).toHaveBeenCalledTimes(2)
  })

  it('distingue "sin historial" de "sin resultados con esos filtros" y permite quitarlos', async () => {
    api.historialPaciente.mockResolvedValue([])
    pintar()
    expect(await screen.findByText('El paciente no tiene historial todavía.')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Área'), { target: { value: 'RX' } })
    expect(await screen.findByText('No hay registros con esos filtros.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Quitar filtros' }))
    expect(await screen.findByText('El paciente no tiene historial todavía.')).toBeInTheDocument()
  })

  it('muestra el error de la API', async () => {
    api.historialPaciente.mockRejectedValue(new ErrorApp('PERMISO_DENEGADO', 'Sin permiso'))
    pintar()
    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })
})
