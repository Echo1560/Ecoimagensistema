import { describe, expect, it } from 'vitest'
import { formatearFecha, formatearFechaHora, formatearFechaLarga } from './fechas'

describe('fechas en pantalla', () => {
  it('usa los tres formatos', () => {
    const instante = '2026-12-24T19:05:00+00:00'
    expect(formatearFecha(instante)).toBe('24/12/2026')
    expect(formatearFechaHora(instante)).toBe('24/12/2026 14:05')
    expect(formatearFechaLarga(instante)).toBe('jueves, 24 de diciembre de 2026')
  })

  it('muestra la hora de Ecuador: a las 02:30 UTC todavía es el día anterior', () => {
    const instante = '2027-01-01T02:30:00Z'
    expect(formatearFecha(instante)).toBe('31/12/2026')
    expect(formatearFechaHora(instante)).toBe('31/12/2026 21:30')
    expect(formatearFechaLarga(instante)).toBe('jueves, 31 de diciembre de 2026')
    expect(formatearFecha(new Date(instante))).toBe('31/12/2026')
  })

  it('un día sin hora no se corre por la zona', () => {
    expect(formatearFecha('2026-01-01')).toBe('01/01/2026')
    expect(formatearFechaLarga('2026-01-01')).toBe('jueves, 1 de enero de 2026')
  })

  it('la medianoche es 00:00, no 24:00', () => {
    expect(formatearFechaHora('2026-12-24T05:00:00Z')).toBe('24/12/2026 00:00')
  })

  it('sin fecha, o con una que no se entiende, muestra una raya', () => {
    for (const v of [null, undefined, '', 'ayer']) {
      expect(formatearFecha(v)).toBe('—')
      expect(formatearFechaHora(v)).toBe('—')
      expect(formatearFechaLarga(v)).toBe('—')
    }
  })
})
