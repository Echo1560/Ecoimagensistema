import { cargarCostoConsumo, cargarEstadoResultados, hoyEcuador, rangoDePeriodo } from './api'

const sb = vi.hoisted(() => ({ llamarRpc: vi.fn() }))

vi.mock('@/lib/supabase', () => ({ llamarRpc: sb.llamarRpc }))

beforeEach(() => {
  sb.llamarRpc.mockReset()
  vi.useRealTimers()
})

describe('cargarEstadoResultados', () => {
  it('llama al RPC estado_resultados con p_desde y p_hasta', async () => {
    sb.llamarRpc.mockResolvedValue({})
    await cargarEstadoResultados('2026-12-01', '2026-12-31')
    expect(sb.llamarRpc).toHaveBeenCalledWith('estado_resultados', {
      p_desde: '2026-12-01',
      p_hasta: '2026-12-31',
    })
  })

  it('devuelve el jsonb del RPC sin transformarlo', async () => {
    const jsonb = { utilidad_neta: 310, ingresos: { total: 510 }, egresos: { total: 200 } }
    sb.llamarRpc.mockResolvedValue(jsonb)
    await expect(cargarEstadoResultados('2026-12-01', '2026-12-01')).resolves.toBe(jsonb)
  })

  it('propaga el error del RPC', async () => {
    const error = new Error('sin permiso')
    sb.llamarRpc.mockRejectedValue(error)
    await expect(cargarEstadoResultados('2026-12-01', '2026-12-01')).rejects.toBe(error)
  })
})

describe('cargarCostoConsumo', () => {
  it('llama al RPC costo_consumo con p_desde y p_hasta', async () => {
    sb.llamarRpc.mockResolvedValue({})
    await cargarCostoConsumo('2026-12-07', '2026-12-13')
    expect(sb.llamarRpc).toHaveBeenCalledWith('costo_consumo', {
      p_desde: '2026-12-07',
      p_hasta: '2026-12-13',
    })
  })

  it('devuelve el jsonb del RPC con sus líneas', async () => {
    const jsonb = { costo_total: '12.50', insumos_sin_costo: 1, lineas: [{ insumo_id: 1 }] }
    sb.llamarRpc.mockResolvedValue(jsonb)
    await expect(cargarCostoConsumo('2026-12-01', '2026-12-31')).resolves.toBe(jsonb)
  })

  it('propaga el error del RPC', async () => {
    const error = new Error('falló')
    sb.llamarRpc.mockRejectedValue(error)
    await expect(cargarCostoConsumo('2026-12-01', '2026-12-31')).rejects.toBe(error)
  })
})

describe('rangoDePeriodo', () => {
  it('DIA es el mismo día', () => {
    expect(rangoDePeriodo('DIA', '2026-12-14')).toEqual(['2026-12-14', '2026-12-14'])
  })

  it('SEMANA va de lunes a domingo (hoy lunes)', () => {
    expect(rangoDePeriodo('SEMANA', '2026-12-14')).toEqual(['2026-12-14', '2026-12-20'])
  })

  it('SEMANA va de lunes a domingo (hoy domingo)', () => {
    expect(rangoDePeriodo('SEMANA', '2026-12-20')).toEqual(['2026-12-14', '2026-12-20'])
  })

  it('SEMANA cruza el cambio de mes y de año', () => {
    expect(rangoDePeriodo('SEMANA', '2027-01-01')).toEqual(['2026-12-28', '2027-01-03'])
  })

  it('MES va del 1 al último día (diciembre)', () => {
    expect(rangoDePeriodo('MES', '2026-12-14')).toEqual(['2026-12-01', '2026-12-31'])
  })

  it('MES respeta febrero bisiesto', () => {
    expect(rangoDePeriodo('MES', '2028-02-10')).toEqual(['2028-02-01', '2028-02-29'])
  })
})

describe('hoyEcuador', () => {
  it('a las 23:30 en Ecuador (04:30 UTC del día siguiente) sigue siendo el mismo día', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-15T04:30:00Z'))
    expect(hoyEcuador()).toBe('2026-12-14')
  })

  it('pasada la medianoche de Ecuador (05:00 UTC) cambia al día siguiente', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-15T05:00:00Z'))
    expect(hoyEcuador()).toBe('2026-12-15')
  })

  it('a las 00:30 UTC todavía es el día anterior en Ecuador', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-14T00:30:00Z'))
    expect(hoyEcuador()).toBe('2026-12-13')
  })
})
