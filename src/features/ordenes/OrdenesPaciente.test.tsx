import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ErrorApp } from '@/lib/errores'
import { OrdenesPaciente } from './OrdenesPaciente'
import type { OrdenResumen } from './api'

const api = vi.hoisted(() => ({
  ordenesPaciente: vi.fn(),
  anularOrden: vi.fn(),
  consumoOrden: vi.fn(),
}))

vi.mock('./api', () => ({
  ordenesPaciente: api.ordenesPaciente,
  anularOrden: api.anularOrden,
  consumoOrden: api.consumoOrden,
}))

function orden(o: Partial<OrdenResumen>): OrdenResumen {
  return {
    orden_id: 1,
    codigo: 'ORD-000001',
    fecha: '2026-12-02',
    created_at: '2026-12-02T15:00:00Z',
    total: '30.00',
    estado_pago: 'PAGADO',
    pagado: '30.00',
    devuelto: '0.00',
    recibo: 'REC-000001',
    estudios: [{ id: 1, servicio: 'Hematología', area: 'LAB', estado: 'PENDIENTE' }],
    anulacion: null,
    ...o,
  }
}

const ANULADA = orden({
  orden_id: 2,
  codigo: 'ORD-000002',
  estado_pago: 'ANULADO',
  devuelto: '30.00',
  recibo: 'REC-000002',
  estudios: [{ id: 2, servicio: 'Ecografía renal', area: 'ECO', estado: 'ANULADO' }],
  anulacion: {
    anulado_at: '2026-12-02T16:00:00Z',
    motivo: 'Paciente desistió',
    anulado_por: 'Recepción Ficticia',
  },
})

beforeEach(() => {
  vi.clearAllMocks()
})

describe('OrdenesPaciente', () => {
  it('muestra una orden anulada con motivo, usuario y su recibo, sin botón Anular', async () => {
    api.ordenesPaciente.mockResolvedValue([ANULADA])
    render(<OrdenesPaciente pacienteId={7} />)
    const item = await screen.findByRole('listitem', { name: 'Orden ORD-000002' })
    expect(api.ordenesPaciente).toHaveBeenCalledWith(7)
    expect(within(item).getByText('Anulada')).toBeInTheDocument()
    expect(
      within(item).getByText(/por Recepción Ficticia\. Motivo: Paciente desistió/),
    ).toBeInTheDocument()
    expect(within(item).getByText(/Recibo REC-000002 \(anulado\)/)).toBeInTheDocument()
    expect(within(item).queryByRole('button', { name: 'Anular' })).not.toBeInTheDocument()
  })

  it('exige el motivo y pide confirmación antes de anular', async () => {
    api.ordenesPaciente.mockResolvedValue([orden({})])
    render(<OrdenesPaciente pacienteId={7} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Anular' }))

    const form = screen.getByRole('form', { name: 'Anular orden ORD-000001' })
    expect(within(form).getByText(/Se registrará la devolución de \$30,00/)).toBeInTheDocument()
    const confirmar = within(form).getByRole('button', { name: 'Confirmar anulación' })
    expect(confirmar).toBeDisabled()

    fireEvent.change(within(form).getByLabelText(/Motivo de la anulación/), {
      target: { value: '   ' },
    })
    expect(confirmar).toBeDisabled()
    expect(api.anularOrden).not.toHaveBeenCalled()

    fireEvent.click(within(form).getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('form')).not.toBeInTheDocument()
  })

  it('anula, informa la devolución y recarga la lista', async () => {
    api.ordenesPaciente
      .mockResolvedValueOnce([orden({})])
      .mockResolvedValueOnce([{ ...ANULADA, orden_id: 1, codigo: 'ORD-000001' }])
    api.anularOrden.mockResolvedValue({
      orden_id: 1,
      codigo: 'ORD-000001',
      estado_pago: 'ANULADO',
      anulado_at: '2026-12-02T16:00:00Z',
      motivo_anulacion: 'Paciente desistió',
      recibo_anulado: 'REC-000001',
      devoluciones: [
        { id: 1, pago_id: 1, metodo: 'EFECTIVO', monto: '10.00' },
        { id: 2, pago_id: 2, metodo: 'TRANSFERENCIA', monto: '20.00' },
      ],
      total_devuelto: '30.00',
      insumos: { revertidos: [], mermas: [] },
    })
    render(<OrdenesPaciente pacienteId={7} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Anular' }))
    fireEvent.change(screen.getByLabelText(/Motivo de la anulación/), {
      target: { value: '  Paciente desistió ' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar anulación' }))

    await waitFor(() => expect(api.anularOrden).toHaveBeenCalledWith(1, 'Paciente desistió', []))
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Orden ORD-000001 anulada. Recibo REC-000001 anulado. Devuelva $10,00 en efectivo y $20,00 por transferencia al paciente.',
    )
    await waitFor(() => expect(api.ordenesPaciente).toHaveBeenCalledTimes(2))
    expect(await screen.findByText('Anulada')).toBeInTheDocument()
  })

  it('muestra el rechazo del servidor en español', async () => {
    api.ordenesPaciente.mockResolvedValue([orden({})])
    api.anularOrden.mockRejectedValue(
      new ErrorApp(
        'ESTUDIO_INICIADO',
        'No se puede anular: la orden tiene estudios en proceso o terminados. Pida al administrador que la anule.',
      ),
    )
    render(<OrdenesPaciente pacienteId={7} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Anular' }))
    fireEvent.change(screen.getByLabelText(/Motivo de la anulación/), {
      target: { value: 'Paciente se fue' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar anulación' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/Pida al administrador que la anule/)
    expect(screen.getByRole('button', { name: 'Confirmar anulación' })).toBeEnabled()
  })

  describe('orden con estudios iniciados', () => {
    const INICIADA = orden({
      estudios: [{ id: 5, servicio: 'Panorámica', area: 'DEN', estado: 'EN_PROCESO' }],
    })
    const CONSUMO = [
      {
        estudio_id: 5,
        insumo_id: 9,
        insumo_codigo: 'RX-PLACA',
        insumo_nombre: 'Placa panorámica',
        unidad: 'unidad',
        cantidad: 1,
      },
    ]
    const RESULTADO = {
      orden_id: 1,
      codigo: 'ORD-000001',
      estado_pago: 'ANULADO',
      anulado_at: '2026-12-02T16:00:00Z',
      motivo_anulacion: 'Error',
      recibo_anulado: null,
      devoluciones: [],
      total_devuelto: '0.00',
    }

    async function abrirYConfirmar() {
      render(<OrdenesPaciente pacienteId={7} />)
      fireEvent.click(await screen.findByRole('button', { name: 'Anular' }))
      await screen.findByText(/Placa panorámica/)
      fireEvent.change(screen.getByLabelText(/Motivo de la anulación/), {
        target: { value: 'Error' },
      })
    }

    it('lista el consumo y manda los marcados como usados (merma)', async () => {
      api.ordenesPaciente.mockResolvedValue([INICIADA])
      api.consumoOrden.mockResolvedValue(CONSUMO)
      api.anularOrden.mockResolvedValue({
        ...RESULTADO,
        insumos: {
          revertidos: [],
          mermas: [{ estudio_id: 5, insumo_id: 9, lote_id: 3, cantidad: 1 }],
        },
      })
      await abrirYConfirmar()
      expect(api.consumoOrden).toHaveBeenCalledWith(1)
      fireEvent.click(screen.getByRole('checkbox', { name: /Placa panorámica/ }))
      fireEvent.click(screen.getByRole('button', { name: 'Confirmar anulación' }))
      await waitFor(() =>
        expect(api.anularOrden).toHaveBeenCalledWith(1, 'Error', [{ estudio_id: 5, insumo_id: 9 }]),
      )
      expect(await screen.findByRole('status')).toHaveTextContent(
        'Insumos: 1 insumo quedó como merma.',
      )
    })

    it('sin marcar nada manda [] e informa lo revertido', async () => {
      api.ordenesPaciente.mockResolvedValue([INICIADA])
      api.consumoOrden.mockResolvedValue(CONSUMO)
      api.anularOrden.mockResolvedValue({
        ...RESULTADO,
        insumos: {
          revertidos: [{ estudio_id: 5, insumo_id: 9, lote_id: 3, cantidad: 1 }],
          mermas: [],
        },
      })
      await abrirYConfirmar()
      fireEvent.click(screen.getByRole('button', { name: 'Confirmar anulación' }))
      await waitFor(() => expect(api.anularOrden).toHaveBeenCalledWith(1, 'Error', []))
      expect(await screen.findByRole('status')).toHaveTextContent(
        'Insumos: 1 insumo volvió al stock.',
      )
    })

    it('deshabilita la confirmación mientras carga el consumo', async () => {
      api.ordenesPaciente.mockResolvedValue([INICIADA])
      api.consumoOrden.mockReturnValue(new Promise(() => {}))
      render(<OrdenesPaciente pacienteId={7} />)
      fireEvent.click(await screen.findByRole('button', { name: 'Anular' }))
      fireEvent.change(screen.getByLabelText(/Motivo de la anulación/), {
        target: { value: 'Error' },
      })
      expect(screen.getByRole('button', { name: 'Confirmar anulación' })).toBeDisabled()
      fireEvent.submit(screen.getByRole('form', { name: /Anular orden/ }))
      expect(api.anularOrden).not.toHaveBeenCalled()
    })

    it('deshabilita la confirmación si falló el consumo y permite reintentar', async () => {
      api.ordenesPaciente.mockResolvedValue([INICIADA])
      api.consumoOrden.mockRejectedValueOnce(new Error('sin conexión'))
      api.consumoOrden.mockResolvedValueOnce(CONSUMO)
      render(<OrdenesPaciente pacienteId={7} />)
      fireEvent.click(await screen.findByRole('button', { name: 'Anular' }))
      fireEvent.change(screen.getByLabelText(/Motivo de la anulación/), {
        target: { value: 'Error' },
      })
      expect(await screen.findByText(/No se pudieron cargar los insumos/)).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Confirmar anulación' })).toBeDisabled()
      fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
      await screen.findByText(/Placa panorámica/)
      expect(screen.getByRole('button', { name: 'Confirmar anulación' })).toBeEnabled()
    })

    it('habilita la confirmación cuando el consumo ya cargó', async () => {
      api.ordenesPaciente.mockResolvedValue([INICIADA])
      api.consumoOrden.mockResolvedValue(CONSUMO)
      await abrirYConfirmar()
      expect(screen.getByRole('button', { name: 'Confirmar anulación' })).toBeEnabled()
    })

    it('no consulta el consumo si ningún estudio se inició', async () => {
      api.consumoOrden.mockClear()
      api.ordenesPaciente.mockResolvedValue([orden({})])
      render(<OrdenesPaciente pacienteId={7} />)
      fireEvent.click(await screen.findByRole('button', { name: 'Anular' }))
      expect(api.consumoOrden).not.toHaveBeenCalled()
      expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    })
  })
})
