import { render, screen, within } from '@testing-library/react'
import type { ImpresionOrden } from './api'
import { TicketRecibo, TicketsTurno } from './Tickets'

function orden(cambios: Partial<ImpresionOrden> = {}): ImpresionOrden {
  return {
    codigo: 'ORD-000001',
    creada_at: '2026-12-02T15:00:00Z',
    paciente: { nombre: 'Pérez Loor Ana', identificacion: '1710034065' },
    subtotal: '35.50',
    descuento: '0.00',
    total: '35.50',
    recibo: { numero: 'REC-000001', emitido_at: '2026-12-02T15:05:00Z' },
    servicios: [
      { id: 1, area: 'LAB', nombre: 'Hematología', precio: '10.00' },
      { id: 2, area: 'ECO', nombre: 'Eco abdominal', precio: '25.50' },
    ],
    turnos: [
      { codigo: 'ECO-001', area: 'ECO', nombreArea: 'Ecografía' },
      { codigo: 'LAB-003', area: 'LAB', nombreArea: 'Laboratorio' },
    ],
    pagos: [{ id: 1, metodo: 'TRANSFERENCIA', monto: '35.50', referencia: 'TRX-9' }],
    ...cambios,
  }
}

describe('TicketRecibo', () => {
  it('muestra subtotal y descuento cuando hay descuento', () => {
    render(<TicketRecibo orden={orden({ descuento: '5.00', total: '30.50' })} />)
    expect(screen.getByText('Subtotal').parentElement).toHaveTextContent('$35,50')
    expect(screen.getByText('Descuento').parentElement).toHaveTextContent('-$5,00')
    expect(screen.getByText('TOTAL').parentElement).toHaveTextContent('$30,50')
  })

  it('omite subtotal y descuento cuando el descuento es cero', () => {
    render(<TicketRecibo orden={orden()} />)
    expect(screen.queryByText('Subtotal')).not.toBeInTheDocument()
    expect(screen.queryByText('Descuento')).not.toBeInTheDocument()
    expect(screen.getByText('TOTAL')).toBeInTheDocument()
  })

  it('declara que no es una factura', () => {
    render(<TicketRecibo orden={orden()} />)
    expect(screen.getByText(/No es una factura/)).toBeInTheDocument()
  })

  it('muestra el método de pago en español con su referencia', () => {
    render(<TicketRecibo orden={orden()} />)
    expect(screen.getByText('Transferencia (ref. TRX-9)').parentElement).toHaveTextContent('$35,50')
  })

  it('lleva la leyenda CONFIDENCIAL arriba', () => {
    render(<TicketRecibo orden={orden()} />)
    expect(screen.getByTestId('leyenda-confidencial')).toHaveTextContent('CONFIDENCIAL')
  })

  it('no imprime nada si la orden no tiene recibo', () => {
    const { container } = render(<TicketRecibo orden={orden({ recibo: null })} />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('TicketsTurno', () => {
  it('genera un turno por área', () => {
    const { container } = render(<TicketsTurno orden={orden()} />)
    expect(container.children).toHaveLength(2)
    expect(screen.getByText('Turno de Ecografía')).toBeInTheDocument()
    expect(screen.getByText('Turno de Laboratorio')).toBeInTheDocument()
  })

  it('lista en cada turno solo los servicios de su área', () => {
    const { container } = render(<TicketsTurno orden={orden()} />)
    const servicios = Array.from(container.children, (turno) =>
      within(turno as HTMLElement)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    )
    expect(servicios).toEqual([['Eco abdominal'], ['Hematología']])
  })
})
