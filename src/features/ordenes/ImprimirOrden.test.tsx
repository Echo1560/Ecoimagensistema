import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ErrorApp } from '@/lib/errores'
import type { ImpresionOrden } from './api'
import { ImprimirOrden } from './ImprimirOrden'

const api = vi.hoisted(() => ({ datosImpresion: vi.fn() }))

vi.mock('./api', () => ({ datosImpresion: api.datosImpresion }))

const ORDEN: ImpresionOrden = {
  codigo: 'ORD-000001',
  creada_at: '2026-12-02T15:00:00Z',
  paciente: { nombre: 'Pérez Loor Ana', identificacion: '1710034065' },
  subtotal: '10.00',
  descuento: '0.00',
  total: '10.00',
  recibo: { numero: 'REC-000001', emitido_at: '2026-12-02T15:05:00Z' },
  servicios: [{ id: 1, area: 'LAB', nombre: 'Hematología', precio: '10.00' }],
  turnos: [{ codigo: 'LAB-003', area: 'LAB', nombreArea: 'Laboratorio' }],
  pagos: [],
}

const ticket = () => document.body.querySelector('.a-imprimir')
const pulsar = (nombre: string) => fireEvent.click(screen.getByRole('button', { name: nombre }))

/** Lo que había en el documento en el momento de abrir el diálogo de impresión. */
let impreso: { ticket: string; estilo: string }[]
let print: ReturnType<typeof vi.fn>

beforeEach(() => {
  vi.clearAllMocks()
  api.datosImpresion.mockResolvedValue(ORDEN)
  impreso = []
  print = vi.fn(() => {
    impreso.push({
      ticket: ticket()?.textContent ?? '',
      estilo: document.body.querySelector('style')?.textContent ?? '',
    })
  })
  vi.stubGlobal('print', print)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('ImprimirOrden', () => {
  it('oculta el botón de recibo si la orden no tiene recibo', () => {
    render(<ImprimirOrden ordenId={7} conRecibo={false} />)
    expect(screen.queryByRole('button', { name: 'Imprimir recibo' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Imprimir turnos' })).toBeInTheDocument()
  })

  it('informa que no hay recibo y no abre la impresión', async () => {
    api.datosImpresion.mockResolvedValue({ ...ORDEN, recibo: null })
    render(<ImprimirOrden ordenId={7} conRecibo />)
    pulsar('Imprimir recibo')
    expect(await screen.findByRole('alert')).toHaveTextContent('La orden todavía no tiene recibo.')
    expect(print).not.toHaveBeenCalled()
    expect(ticket()).toBeNull()
  })

  it('llama a window.print con el recibo ya en el documento', async () => {
    render(<ImprimirOrden ordenId={7} conRecibo />)
    pulsar('Imprimir recibo')
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1))
    expect(api.datosImpresion).toHaveBeenCalledWith(7)
    expect(impreso[0]!.ticket).toContain('Recibo REC-000001')
  })

  it('imprime los turnos aunque no haya recibo', async () => {
    api.datosImpresion.mockResolvedValue({ ...ORDEN, recibo: null })
    render(<ImprimirOrden ordenId={7} conRecibo={false} />)
    pulsar('Imprimir turnos')
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1))
    expect(impreso[0]!.ticket).toContain('Turno de Laboratorio')
  })

  it.each([
    ['un ticket corto usa el largo mínimo', 0, 81],
    ['un ticket alto alarga el papel', 960, 260],
  ])('%s', async (_caso, altoPx, largoMm) => {
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(altoPx)
    render(<ImprimirOrden ordenId={7} conRecibo />)
    pulsar('Imprimir recibo')
    await waitFor(() => expect(print).toHaveBeenCalled())
    expect(impreso[0]!.estilo).toContain(`size: 80mm ${largoMm}mm`)
  })

  it('retira el ticket al recibir afterprint', async () => {
    render(<ImprimirOrden ordenId={7} conRecibo />)
    pulsar('Imprimir recibo')
    await waitFor(() => expect(print).toHaveBeenCalled())
    expect(ticket()).not.toBeNull()
    act(() => {
      window.dispatchEvent(new Event('afterprint'))
    })
    expect(ticket()).toBeNull()
  })

  it('muestra el error al cargar los datos y permite reintentar', async () => {
    api.datosImpresion.mockRejectedValue(new ErrorApp('ORDEN_ANULADA', 'La orden está anulada.'))
    render(<ImprimirOrden ordenId={7} conRecibo />)
    pulsar('Imprimir turnos')
    expect(await screen.findByRole('alert')).toHaveTextContent('La orden está anulada.')
    expect(screen.getByRole('button', { name: 'Imprimir turnos' })).toBeEnabled()
    expect(print).not.toHaveBeenCalled()
  })
})
