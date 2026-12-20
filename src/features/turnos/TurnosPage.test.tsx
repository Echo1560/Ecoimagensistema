import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { INTERVALO_SONDEO_MS, TurnosPage } from './TurnosPage'
import type { TurnoDia } from './api'
import { armarCola, contarTurnos, filtrarTurnos } from './turnos'

const api = vi.hoisted(() => ({ listarTurnosDia: vi.fn() }))
vi.mock('./api', () => api)

function turno(p: Partial<TurnoDia>): TurnoDia {
  return {
    id: 1,
    turno: 'LAB-001',
    numero: 1,
    area: 'LAB',
    fecha: '2026-12-20',
    hora: '2026-12-20T14:00:00Z',
    orden_id: 1,
    orden_codigo: 'ORD-1',
    estado_pago: 'PAGADO',
    paciente_id: 1,
    paciente_nombres: 'Paciente',
    paciente_apellidos: 'Ficticio',
    paciente_identificacion: '0000000000',
    servicios: ['Biometría hemática'],
    estudios: 1,
    estudios_anulados: 0,
    estado: 'EN_ESPERA',
    ...p,
  }
}

const DIA: TurnoDia[] = [
  turno({ id: 1, turno: 'LAB-001', numero: 1, estado: 'ENTREGADO' }),
  turno({ id: 2, turno: 'LAB-003', numero: 3, estado: 'EN_ESPERA', paciente_apellidos: 'Zuñiga' }),
  turno({ id: 3, turno: 'LAB-002', numero: 2, estado: 'EN_ESPERA', paciente_apellidos: 'Alvarez' }),
  turno({ id: 4, turno: 'LAB-004', numero: 4, estado: 'EN_ATENCION' }),
  turno({ id: 5, turno: 'ECO-001', numero: 1, area: 'ECO', estado: 'POR_PAGAR' }),
  turno({ id: 6, turno: 'RX-001', numero: 1, area: 'RX', estado: 'ANULADO' }),
  turno({ id: 7, turno: 'ECO-002', numero: 2, area: 'ECO', estado: 'LISTO' }),
]

describe('lógica de turnos', () => {
  it('cuenta por estado', () => {
    expect(contarTurnos(DIA)).toEqual({
      total: 7,
      enEspera: 2,
      enAtencion: 1,
      listos: 1,
      entregados: 1,
      porPagar: 1,
    })
  })

  it('ordena la espera por número y deja los por pagar aparte', () => {
    const lab = armarCola(DIA).find((c) => c.area === 'LAB')
    if (!lab) throw new Error('sin LAB')
    expect(lab.enEspera.map((t) => t.turno)).toEqual(['LAB-002', 'LAB-003'])
    expect(lab.enAtencion.map((t) => t.turno)).toEqual(['LAB-004'])
    expect(lab.atendidos.map((t) => t.turno)).toEqual(['LAB-001'])
    const eco = armarCola(DIA).find((c) => c.area === 'ECO')
    if (!eco) throw new Error('sin ECO')
    expect(eco.enEspera).toHaveLength(0)
    expect(eco.porPagar.map((t) => t.turno)).toEqual(['ECO-001'])
  })

  it('filtra por área, estado y texto sin tildes', () => {
    expect(filtrarTurnos(DIA, { area: 'ECO', estado: '', texto: '' })).toHaveLength(2)
    expect(filtrarTurnos(DIA, { area: '', estado: 'ANULADO', texto: '' })).toHaveLength(1)
    expect(filtrarTurnos(DIA, { area: '', estado: '', texto: 'zuniga' })).toHaveLength(1)
    expect(filtrarTurnos(DIA, { area: '', estado: '', texto: 'lab-00' })).toHaveLength(4)
  })
})

describe('TurnosPage', () => {
  beforeEach(() => {
    api.listarTurnosDia.mockReset()
    api.listarTurnosDia.mockResolvedValue(DIA)
  })

  it('muestra la lista con todos los turnos, entregados y anulados incluidos, y los contadores', async () => {
    render(<TurnosPage />)
    expect(await screen.findByRole('row', { name: /LAB-001/ })).toHaveTextContent('Entregado')
    expect(screen.getByRole('row', { name: /RX-001/ })).toHaveTextContent('Anulado')
    expect(screen.getAllByRole('row')).toHaveLength(8)
    const resumen = screen.getByLabelText('Resumen de turnos de hoy')
    expect(within(resumen).getByText('Total').nextElementSibling).toHaveTextContent('7')
    expect(within(resumen).getByText('En espera').nextElementSibling).toHaveTextContent('2')
  })

  it('filtra la lista por estado y por búsqueda', async () => {
    render(<TurnosPage />)
    await screen.findByRole('row', { name: /LAB-001/ })
    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'ANULADO' } })
    expect(screen.getAllByRole('row')).toHaveLength(2)
    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: '' } })
    fireEvent.change(screen.getByLabelText('Buscar'), { target: { value: 'ECO-002' } })
    expect(screen.getAllByRole('row')).toHaveLength(2)
  })

  it('la cola marca el siguiente y separa por pagar', async () => {
    render(<TurnosPage />)
    await screen.findByRole('row', { name: /LAB-001/ })
    fireEvent.click(screen.getByRole('tab', { name: 'Cola' }))
    const lab = screen.getByRole('region', { name: 'Laboratorio' })
    const espera = within(lab)
      .getAllByRole('listitem')
      .filter((li) => li.textContent?.includes('LAB-00'))
    const siguiente = espera.find((li) => li.dataset.siguiente === 'true')
    expect(siguiente).toHaveTextContent('LAB-002')
    expect(within(lab).getByText(/Ya atendidos \(1\)/)).toBeInTheDocument()
    const eco = screen.getByRole('region', { name: 'Ecografía' })
    expect(within(eco).getByText(/Por pagar \(1\)/)).toBeInTheDocument()
    expect(within(eco).getByText(/No se atienden hasta cobrar/)).toBeInTheDocument()
  })

  it('se actualiza solo por sondeo', async () => {
    vi.useFakeTimers()
    try {
      render(<TurnosPage />)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1)
      })
      expect(api.listarTurnosDia).toHaveBeenCalledTimes(1)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(INTERVALO_SONDEO_MS)
      })
      expect(api.listarTurnosDia).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('muestra el error si la consulta falla', async () => {
    api.listarTurnosDia.mockRejectedValue(new Error('x'))
    render(<TurnosPage />)
    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })
})
