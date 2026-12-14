import {
  anularEgreso,
  anularIngreso,
  listarEgresos,
  listarIngresos,
  registrarEgreso,
  registrarIngreso,
  type DatosEgreso,
  type DatosIngreso,
  type FiltroMovimientos,
} from './api'

const sb = vi.hoisted(() => {
  const consulta = {
    select: vi.fn(),
    is: vi.fn(),
    not: vi.fn(),
    gte: vi.fn(),
    lte: vi.fn(),
    eq: vi.fn(),
    order: vi.fn(),
    limit: vi.fn(),
  }
  return { consulta, from: vi.fn(), llamarRpc: vi.fn() }
})

vi.mock('@/lib/supabase', () => ({
  clienteSupabase: () => ({ from: sb.from }),
  llamarRpc: sb.llamarRpc,
  resolver: (c: unknown) => Promise.resolve(c),
}))

const SIN_FILTRO: FiltroMovimientos = { desde: '', hasta: '', estado: 'TODOS' }

beforeEach(() => {
  for (const f of Object.values(sb.consulta)) f.mockReset().mockReturnValue(sb.consulta)
  sb.from.mockReset().mockReturnValue(sb.consulta)
  sb.llamarRpc.mockReset().mockResolvedValue(undefined)
})

describe('listarEgresos', () => {
  it('con VIGENTES excluye los anulados con is(anulado_at, null)', async () => {
    await listarEgresos({ ...SIN_FILTRO, estado: 'VIGENTES' }, '')
    expect(sb.from).toHaveBeenCalledWith('egreso')
    expect(sb.consulta.is).toHaveBeenCalledWith('anulado_at', null)
    expect(sb.consulta.not).not.toHaveBeenCalled()
  })

  it('con ANULADOS pide solo los que tienen anulado_at', async () => {
    await listarEgresos({ ...SIN_FILTRO, estado: 'ANULADOS' }, '')
    expect(sb.consulta.not).toHaveBeenCalledWith('anulado_at', 'is', null)
    expect(sb.consulta.is).not.toHaveBeenCalled()
  })

  it('con TODOS no filtra por estado', async () => {
    await listarEgresos(SIN_FILTRO, '')
    expect(sb.consulta.is).not.toHaveBeenCalled()
    expect(sb.consulta.not).not.toHaveBeenCalled()
  })

  it('aplica el rango con gte y lte sobre fecha_pago', async () => {
    await listarEgresos({ desde: '2026-12-01', hasta: '2026-12-10', estado: 'TODOS' }, '')
    expect(sb.consulta.gte).toHaveBeenCalledWith('fecha_pago', '2026-12-01')
    expect(sb.consulta.lte).toHaveBeenCalledWith('fecha_pago', '2026-12-10')
  })

  it('sin fechas no aplica gte ni lte', async () => {
    await listarEgresos(SIN_FILTRO, '')
    expect(sb.consulta.gte).not.toHaveBeenCalled()
    expect(sb.consulta.lte).not.toHaveBeenCalled()
  })

  it('filtra por categoría solo cuando se indica', async () => {
    await listarEgresos(SIN_FILTRO, 'MANTENIMIENTO')
    expect(sb.consulta.eq).toHaveBeenCalledWith('categoria', 'MANTENIMIENTO')
    sb.consulta.eq.mockClear()
    await listarEgresos(SIN_FILTRO, '')
    expect(sb.consulta.eq).not.toHaveBeenCalled()
  })
})

describe('listarIngresos', () => {
  it('con VIGENTES usa is(anulado_at, null) y el rango va sobre fecha', async () => {
    await listarIngresos({ desde: '2026-12-01', hasta: '2026-12-10', estado: 'VIGENTES' })
    expect(sb.from).toHaveBeenCalledWith('ingreso_extraordinario')
    expect(sb.consulta.is).toHaveBeenCalledWith('anulado_at', null)
    expect(sb.consulta.gte).toHaveBeenCalledWith('fecha', '2026-12-01')
    expect(sb.consulta.lte).toHaveBeenCalledWith('fecha', '2026-12-10')
  })
})

describe('registrarEgreso', () => {
  const base: DatosEgreso = {
    categoria: 'GASTOS_FIJOS',
    concepto: '  Alquiler  ',
    monto: '350.50',
    formaPago: 'TRANSFERENCIA',
    fechaPago: '2026-12-05',
    proveedorId: 4,
    comprobante: ' 001-001-123 ',
    ruc: ' 1790012345001 ',
  }

  it('en CAJA_CHICA fuerza EFECTIVO y no envía fecha de pago ni proveedor', async () => {
    await registrarEgreso({ ...base, categoria: 'CAJA_CHICA' })
    const [nombre, args] = sb.llamarRpc.mock.calls[0] as [string, Record<string, unknown>]
    expect(nombre).toBe('registrar_egreso')
    expect(args.p_forma_pago).toBe('EFECTIVO')
    expect(args).not.toHaveProperty('p_fecha_pago')
    expect(args).not.toHaveProperty('p_proveedor_id')
  })

  it('en GASTOS_FIJOS envía forma de pago, fecha de pago y proveedor', async () => {
    await registrarEgreso(base)
    expect(sb.llamarRpc).toHaveBeenCalledWith('registrar_egreso', {
      p_categoria: 'GASTOS_FIJOS',
      p_concepto: 'Alquiler',
      p_monto: 350.5,
      p_forma_pago: 'TRANSFERENCIA',
      p_fecha_pago: '2026-12-05',
      p_proveedor_id: 4,
      p_comprobante: '001-001-123',
      p_ruc: '1790012345001',
    })
  })

  it('omite comprobante y RUC vacíos', async () => {
    await registrarEgreso({ ...base, comprobante: '  ', ruc: '' })
    const args = sb.llamarRpc.mock.calls[0]?.[1] as Record<string, unknown>
    expect(args).not.toHaveProperty('p_comprobante')
    expect(args).not.toHaveProperty('p_ruc')
  })

  it('omite el proveedor cuando es null', async () => {
    await registrarEgreso({ ...base, proveedorId: null })
    expect(sb.llamarRpc.mock.calls[0]?.[1]).not.toHaveProperty('p_proveedor_id')
  })
})

describe('registrarIngreso', () => {
  const base: DatosIngreso = {
    concepto: ' Venta de chatarra ',
    monto: '20',
    formaPago: 'EFECTIVO',
    fecha: '2026-12-05',
    referencia: ' TRF-99 ',
  }

  it('en EFECTIVO no envía fecha ni referencia', async () => {
    await registrarIngreso(base)
    expect(sb.llamarRpc).toHaveBeenCalledWith('registrar_ingreso_extraordinario', {
      p_concepto: 'Venta de chatarra',
      p_monto: 20,
      p_forma_pago: 'EFECTIVO',
    })
  })

  it('en TRANSFERENCIA envía fecha y referencia recortada', async () => {
    await registrarIngreso({ ...base, formaPago: 'TRANSFERENCIA' })
    expect(sb.llamarRpc).toHaveBeenCalledWith('registrar_ingreso_extraordinario', {
      p_concepto: 'Venta de chatarra',
      p_monto: 20,
      p_forma_pago: 'TRANSFERENCIA',
      p_fecha: '2026-12-05',
      p_referencia: 'TRF-99',
    })
  })
})

describe('anulaciones', () => {
  it('anularEgreso envía el motivo recortado', async () => {
    await anularEgreso(9, '  Duplicado  ')
    expect(sb.llamarRpc).toHaveBeenCalledWith('anular_egreso', {
      p_egreso_id: 9,
      p_motivo: 'Duplicado',
    })
  })

  it('anularIngreso envía el motivo recortado', async () => {
    await anularIngreso(5, '  Error de digitación ')
    expect(sb.llamarRpc).toHaveBeenCalledWith('anular_ingreso_extraordinario', {
      p_ingreso_id: 5,
      p_motivo: 'Error de digitación',
    })
  })
})
