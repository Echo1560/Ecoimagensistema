import {
  diferencias,
  finDia,
  inicioDia,
  listarAccesos,
  listarAuditoria,
  valorATexto,
  type RegistroAuditoria,
} from './api'

const m = vi.hoisted(() => {
  const cadena: Record<string, ReturnType<typeof vi.fn>> = {}
  for (const n of ['select', 'order', 'limit', 'eq', 'ilike', 'gte', 'lte']) {
    cadena[n] = vi.fn(() => cadena)
  }
  return { cadena, from: vi.fn(() => cadena) }
})

vi.mock('@/lib/supabase', () => ({
  clienteSupabase: () => ({ from: m.from }),
  resolver: (x: unknown) => Promise.resolve(x),
}))

const VACIO = { tabla: '', usuarioId: '', desde: '', hasta: '' }

beforeEach(() => {
  vi.clearAllMocks()
})

describe('api de auditoría — consultas', () => {
  it('sin filtros consulta audit_log ordenado por fecha e id descendente con límite', async () => {
    await listarAuditoria(VACIO)
    expect(m.from).toHaveBeenCalledWith('audit_log')
    expect(m.cadena.order!.mock.calls).toEqual([
      ['fecha', { ascending: false }],
      ['id', { ascending: false }],
    ])
    expect(m.cadena.limit).toHaveBeenCalledWith(200)
    expect(m.cadena.ilike).not.toHaveBeenCalled()
    expect(m.cadena.eq).not.toHaveBeenCalled()
  })

  it('aplica filtros de tabla, usuario y rango de fechas en hora de Ecuador', async () => {
    await listarAuditoria({
      tabla: 'servicio',
      usuarioId: 'u1',
      desde: '2026-12-01',
      hasta: '2026-12-05',
    })
    expect(m.cadena.ilike).toHaveBeenCalledWith('tabla', '%servicio%')
    expect(m.cadena.eq).toHaveBeenCalledWith('usuario_id', 'u1')
    expect(m.cadena.gte).toHaveBeenCalledWith('fecha', '2026-12-01T00:00:00-05:00')
    expect(m.cadena.lte).toHaveBeenCalledWith('fecha', '2026-12-05T23:59:59.999-05:00')
  })

  it('quita comodines y separadores del filtro de tabla', async () => {
    await listarAuditoria({ ...VACIO, tabla: ' a%b_c*d,(e) ' })
    expect(m.cadena.ilike).toHaveBeenCalledWith('tabla', '%abcde%')
  })

  it('consulta acceso_expediente filtrando por paciente, usuario y fechas', async () => {
    await listarAccesos({
      pacienteId: '12',
      usuarioId: 'u2',
      desde: '2026-12-01',
      hasta: '2026-12-02',
    })
    expect(m.from).toHaveBeenCalledWith('acceso_expediente')
    expect(m.cadena.eq).toHaveBeenCalledWith('paciente_id', 12)
    expect(m.cadena.eq).toHaveBeenCalledWith('usuario_id', 'u2')
    expect(m.cadena.gte).toHaveBeenCalledWith('fecha', inicioDia('2026-12-01'))
    expect(m.cadena.lte).toHaveBeenCalledWith('fecha', finDia('2026-12-02'))
  })

  it.each(['abc', '0', '-3', '1.5'])('ignora el paciente inválido «%s»', async (p) => {
    await listarAccesos({ pacienteId: p, usuarioId: '', desde: '', hasta: '' })
    expect(m.cadena.eq).not.toHaveBeenCalled()
  })
})

function reg(
  r: Partial<RegistroAuditoria>,
): Pick<RegistroAuditoria, 'accion' | 'antes' | 'despues'> {
  return { accion: 'UPDATE', antes: null, despues: null, ...r }
}

describe('diferencias', () => {
  it('en UPDATE devuelve solo los campos que cambiaron', () => {
    const r = reg({ antes: { a: 1, b: 'x', c: true }, despues: { a: 2, b: 'x', c: true } })
    expect(diferencias(r)).toEqual([{ campo: 'a', antes: 1, despues: 2 }])
  })

  it('en INSERT devuelve todos los campos con antes indefinido', () => {
    const r = reg({ accion: 'INSERT', despues: { b: 2, a: 1 } })
    expect(diferencias(r)).toEqual([
      { campo: 'a', antes: undefined, despues: 1 },
      { campo: 'b', antes: undefined, despues: 2 },
    ])
  })

  it('en DELETE devuelve todos los campos con después indefinido', () => {
    const r = reg({ accion: 'DELETE', antes: { a: 1 } })
    expect(diferencias(r)).toEqual([{ campo: 'a', antes: 1, despues: undefined }])
  })

  it('en UPDATE detecta un campo que aparece o desaparece', () => {
    const r = reg({ antes: { a: 1 }, despues: { b: 2 } })
    expect(diferencias(r).map((c) => c.campo)).toEqual(['a', 'b'])
  })

  it('tolera antes/después nulos o que no son objetos', () => {
    expect(diferencias(reg({ antes: [1], despues: 'x' }))).toEqual([])
  })
})

describe('valorATexto', () => {
  it('muestra raya para nulo e indefinido', () => {
    expect(valorATexto(null)).toBe('—')
    expect(valorATexto(undefined)).toBe('—')
  })

  it('deja los textos tal cual y serializa el resto', () => {
    expect(valorATexto('hola')).toBe('hola')
    expect(valorATexto(5)).toBe('5')
    expect(valorATexto(false)).toBe('false')
    expect(valorATexto({ a: 1 })).toBe('{"a":1}')
  })
})
