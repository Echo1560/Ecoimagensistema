import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ReporteMedicosPage } from './ReporteMedicosPage'

const api = vi.hoisted(() => ({ reporteMedicos: vi.fn() }))
vi.mock('./api', () => api)
const exportacion = vi.hoisted(() => ({ registrarExportacion: vi.fn() }))
vi.mock('@/lib/exportacion', () => exportacion)
const excel = vi.hoisted(() => ({
  generarXlsx: vi.fn(),
  descargarBlob: vi.fn(),
  nombreArchivo: vi.fn(() => 'reporte_por_medico.xlsx'),
}))
vi.mock('@/lib/excel', () => excel)

const fila = (o: object) => ({
  especialidad: null,
  institucion: null,
  estudios_lab: 0,
  estudios_eco: 0,
  estudios_rx: 0,
  estudios_den: 0,
  ingresos_lab: 0,
  ingresos_eco: 0,
  ingresos_rx: 0,
  ingresos_den: 0,
  ...o,
})
const FILAS = [
  fila({
    medico_id: 1,
    nombres: 'Dr. Pérez',
    ordenes: 2,
    estudios: 3,
    estudios_eco: 3,
    ingresos: 75.5,
    ingresos_eco: 75.5,
  }),
  fila({
    medico_id: 2,
    nombres: 'Dra. Mora',
    ordenes: 5,
    estudios: 6,
    estudios_lab: 6,
    ingresos: 120,
    ingresos_lab: 120,
  }),
  fila({
    medico_id: null,
    nombres: 'Sin médico',
    ordenes: 1,
    estudios: 1,
    estudios_rx: 1,
    ingresos: 10,
    ingresos_rx: 10,
  }),
]

const nombresEnOrden = () =>
  screen
    .getAllByRole('row')
    .slice(1, -1)
    .map((r) => within(r).getAllByRole('cell')[0]?.textContent)

beforeEach(() => {
  vi.resetAllMocks()
  api.reporteMedicos.mockResolvedValue(FILAS)
})

describe('ReporteMedicosPage', () => {
  it('exporta a Excel: registra la bitácora y descarga el archivo con las filas en pantalla', async () => {
    exportacion.registrarExportacion.mockResolvedValue(undefined)
    excel.generarXlsx.mockResolvedValue(new Blob(['x']))
    render(<ReporteMedicosPage />)
    await screen.findByText('Dr. Pérez')
    fireEvent.click(screen.getByRole('button', { name: /Exportar a Excel/ }))
    await waitFor(() => expect(excel.descargarBlob).toHaveBeenCalled())
    expect(exportacion.registrarExportacion).toHaveBeenCalledWith(
      'MEDICOS',
      expect.objectContaining({ desde: expect.any(String), hasta: expect.any(String) }),
    )
    const hojas = excel.generarXlsx.mock.calls[0]![0]
    expect(hojas[0].filas.map((f: { nombres: string }) => f.nombres)).toEqual([
      'Dra. Mora',
      'Dr. Pérez',
      'Sin médico',
    ])
  })

  it('no exporta si la bitácora rechaza el rol', async () => {
    exportacion.registrarExportacion.mockRejectedValue(new Error('PERMISO_DENEGADO'))
    render(<ReporteMedicosPage />)
    await screen.findByText('Dr. Pérez')
    fireEvent.click(screen.getByRole('button', { name: /Exportar a Excel/ }))
    await screen.findByRole('alert')
    expect(excel.descargarBlob).not.toHaveBeenCalled()
  })

  it('muestra cada médico, «Sin médico» y los totales exactos', async () => {
    render(<ReporteMedicosPage />)
    expect(await screen.findByText('Dr. Pérez')).toBeInTheDocument()
    expect(screen.getByText('Sin médico')).toBeInTheDocument()
    const total = screen.getAllByRole('row').at(-1) as HTMLElement
    expect(total).toHaveTextContent('Total')
    expect(total).toHaveTextContent('8') // órdenes
    expect(total).toHaveTextContent('205,50') // 75,50 + 120 + 10
  })

  it('ordena por ingresos descendente y permite invertir y cambiar de columna', async () => {
    render(<ReporteMedicosPage />)
    await screen.findByText('Dr. Pérez')
    expect(nombresEnOrden()).toEqual(['Dra. Mora', 'Dr. Pérez', 'Sin médico'])
    fireEvent.click(screen.getByRole('button', { name: /Ingresos cobrados/ }))
    expect(nombresEnOrden()).toEqual(['Sin médico', 'Dr. Pérez', 'Dra. Mora'])
    fireEvent.click(screen.getByRole('button', { name: /Médico/ }))
    expect(nombresEnOrden()).toEqual(['Dr. Pérez', 'Dra. Mora', 'Sin médico'])
  })

  it('vuelve a consultar al cambiar el rango y no consulta un rango inválido', async () => {
    render(<ReporteMedicosPage />)
    await screen.findByText('Dr. Pérez')
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-01-01' } })
    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '2026-01-31' } })
    await screen.findByText('Dr. Pérez')
    expect(api.reporteMedicos).toHaveBeenLastCalledWith('2026-01-01', '2026-01-31')
    const llamadas = api.reporteMedicos.mock.calls.length
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-03-01' } })
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(api.reporteMedicos.mock.calls.length).toBe(llamadas)
  })

  it('muestra el estado vacío y los errores', async () => {
    api.reporteMedicos.mockResolvedValueOnce([])
    const { unmount } = render(<ReporteMedicosPage />)
    expect(await screen.findByText('Sin órdenes en este rango')).toBeInTheDocument()
    unmount()
    api.reporteMedicos.mockRejectedValueOnce(new Error('x'))
    render(<ReporteMedicosPage />)
    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })
})
