import { datosImpresion } from './api'

const m = vi.hoisted(() => {
  const single = vi.fn()
  const eq = vi.fn(() => ({ single }))
  const select = vi.fn(() => ({ eq }))
  const from = vi.fn(() => ({ select }))
  return { single, eq, select, from }
})

vi.mock('@/lib/supabase', () => ({
  clienteSupabase: () => ({ from: m.from }),
  resolver: (x: unknown) => Promise.resolve(x),
}))

const RECIBO = { numero: 'REC-000002', emitido_at: '2026-12-02T15:05:00Z', anulado_at: null }
const RECIBO_ANULADO = {
  numero: 'REC-000001',
  emitido_at: '2026-12-02T15:01:00Z',
  anulado_at: '2026-12-02T15:02:00Z',
}

/** Fila tal como la devuelve PostgREST, con las relaciones en desorden. */
function fila(cambios: Record<string, unknown> = {}) {
  return {
    codigo: 'ORD-000001',
    created_at: '2026-12-02T15:00:00Z',
    estado_pago: 'PAGADO',
    subtotal: 35.5,
    descuento: 5,
    total: 30.5,
    paciente_basico: {
      nombres: 'Ana María',
      apellidos: 'Pérez Loor',
      identificacion: '1710034065',
    },
    estudio: [
      { id: 12, area: 'ECO', precio_unitario: 25.5, servicio: { nombre: 'Eco abdominal' } },
      { id: 11, area: 'LAB', precio_unitario: 10, servicio: { nombre: 'Hematología' } },
    ],
    turno: [
      { codigo: 'LAB-003', area: 'LAB', datos_area: { nombre: 'Laboratorio' } },
      { codigo: 'ECO-001', area: 'ECO', datos_area: { nombre: 'Ecografía' } },
    ],
    pago: [
      { id: 23, metodo: 'TRANSFERENCIA', monto: 20.5, referencia: 'TRX-9', anulado_at: null },
      {
        id: 22,
        metodo: 'EFECTIVO',
        monto: 99,
        referencia: null,
        anulado_at: '2026-12-02T15:02:00Z',
      },
      { id: 21, metodo: 'EFECTIVO', monto: 10, referencia: null, anulado_at: null },
    ],
    recibo: [RECIBO_ANULADO, RECIBO],
    ...cambios,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  m.single.mockReturnValue(fila())
})

describe('datosImpresion', () => {
  it('consulta la orden pedida por id', async () => {
    await datosImpresion(7)
    expect(m.from).toHaveBeenCalledWith('orden')
    expect(m.eq).toHaveBeenCalledWith('id', 7)
  })

  it('rechaza una orden anulada con ORDEN_ANULADA', async () => {
    m.single.mockReturnValue(fila({ estado_pago: 'ANULADO' }))
    await expect(datosImpresion(1)).rejects.toMatchObject({ codigo: 'ORDEN_ANULADA' })
  })

  it('rechaza con NO_ENCONTRADO si no llega la orden', async () => {
    m.single.mockReturnValue(null)
    await expect(datosImpresion(1)).rejects.toMatchObject({ codigo: 'NO_ENCONTRADO' })
  })

  it('toma el recibo vigente e ignora los anulados', async () => {
    const r = await datosImpresion(1)
    expect(r.recibo).toMatchObject({ numero: 'REC-000002' })
  })

  it.each([
    ['sin recibos', []],
    ['con todos los recibos anulados', [RECIBO_ANULADO]],
  ])('devuelve recibo null %s', async (_caso, recibo) => {
    m.single.mockReturnValue(fila({ recibo }))
    const r = await datosImpresion(1)
    expect(r.recibo).toBeNull()
  })

  it('filtra los pagos anulados y ordena los vigentes por id', async () => {
    const r = await datosImpresion(1)
    expect(r.pagos).toEqual([
      { id: 21, metodo: 'EFECTIVO', monto: '10.00', referencia: null },
      { id: 23, metodo: 'TRANSFERENCIA', monto: '20.50', referencia: 'TRX-9' },
    ])
  })

  it('ordena los servicios por id con el precio como monto', async () => {
    const r = await datosImpresion(1)
    expect(r.servicios).toEqual([
      { id: 11, area: 'LAB', nombre: 'Hematología', precio: '10.00' },
      { id: 12, area: 'ECO', nombre: 'Eco abdominal', precio: '25.50' },
    ])
  })

  it('ordena los turnos por área con el nombre del área', async () => {
    const r = await datosImpresion(1)
    expect(r.turnos).toEqual([
      { codigo: 'ECO-001', area: 'ECO', nombreArea: 'Ecografía' },
      { codigo: 'LAB-003', area: 'LAB', nombreArea: 'Laboratorio' },
    ])
  })

  it('arma el nombre del paciente como apellidos y nombres', async () => {
    const r = await datosImpresion(1)
    expect(r.paciente).toEqual({ nombre: 'Pérez Loor Ana María', identificacion: '1710034065' })
  })

  it('deja el paciente vacío si la relación no llega', async () => {
    m.single.mockReturnValue(fila({ paciente_basico: null }))
    const r = await datosImpresion(1)
    expect(r.paciente).toEqual({ nombre: '', identificacion: '' })
  })

  it('convierte subtotal, descuento y total a montos', async () => {
    const r = await datosImpresion(1)
    expect(r).toMatchObject({ subtotal: '35.50', descuento: '5.00', total: '30.50' })
  })
})
