import type { EstudioBandeja } from '@/features/estudios/api'
import { listosParaEntregar, resumirBandeja } from './resumen'

function est(estado: string, atrasado = false): EstudioBandeja {
  return { estado, atrasado } as EstudioBandeja
}

describe('resumen de bandeja', () => {
  const datos = [
    est('PENDIENTE'),
    est('EN_PROCESO'),
    est('EN_PROCESO', true),
    est('POR_VALIDAR'),
    est('COMPLETADO'),
    est('COMPLETADO', true),
    est('ANULADO'),
  ]

  it('cuenta igual que la bandeja: el atrasado solo en su columna y sin anulados', () => {
    expect(resumirBandeja(datos)).toEqual({
      pendientes: 1,
      enProceso: 1,
      porValidar: 1,
      completados: 1,
      atrasados: 2,
    })
  })

  it('cuenta como listos todos los completados, atrasados incluidos', () => {
    expect(listosParaEntregar(datos)).toBe(2)
  })
})
