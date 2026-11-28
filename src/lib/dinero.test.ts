import {
  aCentavos,
  aMonto,
  comparar,
  desdeCentavos,
  esCero,
  esMontoValido,
  formatearUSD,
  multiplicar,
  restar,
  sumar,
} from './dinero'
import { ErrorApp } from './errores'

describe('dinero', () => {
  it('suma 0.1 + 0.2 exactamente en 0.30', () => {
    expect(sumar('0.1', '0.2')).toBe('0.30')
  })

  it('suma muchos montos sin error acumulado', () => {
    const diez = Array.from({ length: 10 }, () => '0.10')
    expect(sumar(...diez)).toBe('1.00')
    expect(sumar()).toBe('0.00')
  })

  it('acepta number solo en la frontera y lo convierte a texto', () => {
    expect(aMonto(0.1)).toBe('0.10')
    expect(aMonto(9999999999.99)).toBe('9999999999.99')
    expect(sumar(0.1, 0.2)).toBe('0.30')
  })

  it('resta y maneja negativos', () => {
    expect(restar('10', '10.01')).toBe('-0.01')
    expect(restar('-1.5', '-1.5')).toBe('0.00')
  })

  it('convierte entre centavos y monto', () => {
    expect(aCentavos('12.5')).toBe(1250n)
    expect(aCentavos('-0.07')).toBe(-7n)
    expect(desdeCentavos(5n)).toBe('0.05')
    expect(desdeCentavos(-123456n)).toBe('-1234.56')
  })

  it('multiplica por cantidades de hasta 3 decimales redondeando como Postgres', () => {
    expect(multiplicar('2.50', '3')).toBe('7.50')
    expect(multiplicar('1.99', '0.333')).toBe('0.66') // 0.66267
    expect(multiplicar('0.01', '0.5')).toBe('0.01') // 0.005 → 0.01 (medio, lejos de cero)
    expect(multiplicar('-0.01', '0.5')).toBe('-0.01')
    expect(multiplicar('0.01', '0.499')).toBe('0.00')
  })

  it('compara montos', () => {
    expect(comparar('1.10', '1.1')).toBe(0)
    expect(comparar('1.09', '1.1')).toBe(-1)
    expect(comparar('2', '1.99')).toBe(1)
    expect(esCero('0.00')).toBe(true)
    expect(esCero('-0')).toBe(true)
  })

  it('rechaza montos inválidos con ErrorApp en español', () => {
    for (const malo of ['', 'abc', '1,50', '1.234', '1e3', '.5', '1.']) {
      expect(() => aCentavos(malo)).toThrow(ErrorApp)
    }
    expect(() => aCentavos(Number.NaN)).toThrow(/no es válido/)
    expect(() => aCentavos(1e21)).toThrow(ErrorApp)
    expect(() => multiplicar('1', '0.0001')).toThrow(/cantidad/)
    expect(esMontoValido(' 12.30 ')).toBe(true)
    expect(esMontoValido('12.345')).toBe(false)
  })

  it('formatea en USD con formato es-EC', () => {
    expect(formatearUSD('1234567.5')).toBe('$1.234.567,50')
    expect(formatearUSD('0.3')).toBe('$0,30')
    expect(formatearUSD('-0.30')).toBe('-$0,30')
    expect(formatearUSD(0)).toBe('$0,00')
  })
})
