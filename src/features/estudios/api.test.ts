import { listarBandeja } from './api'

const sb = vi.hoisted(() => {
  const consulta = {
    select: vi.fn(),
    or: vi.fn(),
    eq: vi.fn(),
    order: vi.fn(),
  }
  return { consulta, from: vi.fn() }
})

vi.mock('@/lib/supabase', () => ({
  clienteSupabase: () => ({ from: sb.from }),
  llamarRpc: vi.fn(),
  resolver: (c: unknown) => Promise.resolve(c),
}))

describe('listarBandeja', () => {
  beforeEach(() => {
    for (const f of Object.values(sb.consulta)) f.mockReset().mockReturnValue(sb.consulta)
    sb.from.mockReset().mockReturnValue(sb.consulta)
  })

  it('filtra en el servidor: atrasados más los de la fecha elegida', async () => {
    await listarBandeja({ fecha: '2026-12-10' })
    expect(sb.from).toHaveBeenCalledWith('bandeja_estudio')
    expect(sb.consulta.or).toHaveBeenCalledWith('atrasado.eq.true,fecha.eq.2026-12-10')
  })

  it('no aplica filtro de fecha si no se indica', async () => {
    await listarBandeja({})
    expect(sb.consulta.or).not.toHaveBeenCalled()
  })

  it('filtra por área cuando se indica', async () => {
    await listarBandeja({ area: 'LAB' })
    expect(sb.consulta.eq).toHaveBeenCalledWith('area', 'LAB')
  })
})
