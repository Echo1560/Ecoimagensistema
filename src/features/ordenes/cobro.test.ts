import { calcularCobro } from './cobro'

describe('calcularCobro', () => {
  it('CA: $20 efectivo + $25 transferencia = $45 y saldo 0', () => {
    const r = calcularCobro({ total: '45.00', efectivo: '20', transferencia: '25' })
    expect(r).toMatchObject({
      valido: true,
      efectivoAplicado: '20.00',
      transferencia: '25.00',
      vuelto: '0.00',
      saldo: '0.00',
      error: null,
    })
  })

  it('calcula el vuelto cuando el efectivo recibido supera lo que falta', () => {
    const r = calcularCobro({ total: '45.00', efectivo: '30', transferencia: '25' })
    expect(r.valido).toBe(true)
    expect(r.efectivoAplicado).toBe('20.00')
    expect(r.vuelto).toBe('10.00')
    expect(r.saldo).toBe('0.00')
  })

  it('deja saldo cuando lo cobrado no alcanza el total', () => {
    const r = calcularCobro({ total: '45.00', efectivo: '10', transferencia: '' })
    expect(r.valido).toBe(true)
    expect(r.saldo).toBe('35.00')
    expect(r.vuelto).toBe('0.00')
  })

  it('trata los campos vacíos como 0 y acepta coma decimal', () => {
    const r = calcularCobro({ total: '12.50', efectivo: '12,50', transferencia: '' })
    expect(r).toMatchObject({ valido: true, efectivoAplicado: '12.50', saldo: '0.00' })
  })

  it('rechaza una transferencia mayor que el total', () => {
    const r = calcularCobro({ total: '45.00', efectivo: '', transferencia: '45.01' })
    expect(r.valido).toBe(false)
    expect(r.error).toMatch(/transferencia/i)
    expect(r.saldo).toBe('45.00')
  })

  it.each(['abc', '-5', '1.234', '1e3'])('rechaza el monto inválido %s', (txt) => {
    expect(calcularCobro({ total: '45.00', efectivo: txt, transferencia: '' }).valido).toBe(false)
    expect(calcularCobro({ total: '45.00', efectivo: '', transferencia: txt }).valido).toBe(false)
  })
})
