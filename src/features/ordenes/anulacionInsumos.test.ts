import { anularOrden, consumoOrden } from './api'

const m = vi.hoisted(() => ({
  llamarRpc: vi.fn(),
  order2: vi.fn(),
}))

vi.mock('@/lib/supabase', () => ({
  llamarRpc: m.llamarRpc,
  resolver: (x: unknown) => Promise.resolve(x),
  clienteSupabase: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({ order: () => ({ order: m.order2 }) }),
      }),
    }),
  }),
}))

const RESPUESTA = {
  orden_id: 1,
  codigo: 'ORD-000001',
  estado_pago: 'ANULADO',
  anulado_at: '2026-12-02T16:00:00Z',
  motivo_anulacion: 'Error',
  recibo_anulado: null,
  devoluciones: [],
  total_devuelto: 0,
  insumos: { revertidos: [], mermas: [] },
}

describe('anularOrden con insumos', () => {
  beforeEach(() => m.llamarRpc.mockReset())

  it('usa la RPC de 3 parámetros con [] cuando no hay insumos usados', async () => {
    m.llamarRpc.mockResolvedValue(RESPUESTA)
    await anularOrden(1, 'Error')
    expect(m.llamarRpc).toHaveBeenCalledWith('anular_orden', {
      p_orden_id: 1,
      p_motivo: 'Error',
      p_insumos_usados: [],
    })
  })

  it('manda los insumos marcados como usados', async () => {
    m.llamarRpc.mockResolvedValue(RESPUESTA)
    await anularOrden(1, 'Error', [{ estudio_id: 5, insumo_id: 9 }])
    expect(m.llamarRpc).toHaveBeenCalledWith('anular_orden', {
      p_orden_id: 1,
      p_motivo: 'Error',
      p_insumos_usados: [{ estudio_id: 5, insumo_id: 9 }],
    })
  })

  it('tolera una respuesta sin el bloque de insumos', async () => {
    m.llamarRpc.mockResolvedValue({ ...RESPUESTA, insumos: undefined })
    const r = await anularOrden(1, 'Error')
    expect(r.insumos).toEqual({ revertidos: [], mermas: [] })
  })
})

describe('consumoOrden', () => {
  it('devuelve solo lo consumido (neto > 0) con cantidades numéricas', async () => {
    m.order2.mockResolvedValue([
      {
        estudio_id: 5,
        insumo_id: 9,
        insumo_codigo: 'RX-PLACA',
        insumo_nombre: 'Placa panorámica',
        unidad: 'unidad',
        cantidad_consumida: 1,
      },
      {
        estudio_id: 5,
        insumo_id: 10,
        insumo_codigo: 'RX-OTRO',
        insumo_nombre: 'Otro',
        unidad: 'unidad',
        cantidad_consumida: 0,
      },
    ])
    expect(await consumoOrden(1)).toEqual([
      {
        estudio_id: 5,
        insumo_id: 9,
        insumo_codigo: 'RX-PLACA',
        insumo_nombre: 'Placa panorámica',
        unidad: 'unidad',
        cantidad: 1,
      },
    ])
  })
})
