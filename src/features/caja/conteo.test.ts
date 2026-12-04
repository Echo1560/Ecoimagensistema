import { cantidadValida, diferencia, resultado, totalContado } from './conteo'

describe('cantidadValida', () => {
  it('cuenta el texto vacío como 0', () => {
    expect(cantidadValida('')).toBe(0)
  })

  it.each(['abc', '1.5', '100001'])('rechaza %j', (texto) => {
    expect(cantidadValida(texto)).toBeNull()
  })

  it('acepta el máximo de 100000', () => {
    expect(cantidadValida('100000')).toBe(100000)
  })
})

describe('totalContado', () => {
  it('suma céntimos sin error de coma flotante', () => {
    const cantidades = { 'MONEDA-0.10': 3, 'MONEDA-0.05': 1, 'MONEDA-0.01': 2 }

    expect(totalContado(cantidades)).toBe('0.37')
  })
})

describe('diferencia y resultado', () => {
  it.each([
    { contado: '148.00', dif: '-2.00', res: 'FALTANTE' },
    { contado: '153.25', dif: '3.25', res: 'SOBRANTE' },
    { contado: '150.00', dif: '0.00', res: 'CUADRA' },
  ])('esperado 150 y contado $contado da $dif $res', ({ contado, dif, res }) => {
    const obtenida = diferencia(contado, '150.00')

    expect([obtenida, resultado(obtenida)]).toEqual([dif, res])
  })
})
