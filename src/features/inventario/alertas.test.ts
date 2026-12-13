import { describe, expect, it, vi } from 'vitest'

vi.mock('./api', () => ({
  listarFaltantesPendientes: vi.fn(),
  listarLotesEnAlerta: vi.fn(),
  listarReposicionAbierta: vi.fn(),
  listarStock: vi.fn(),
  revisarListaReposicion: vi.fn(),
}))

import * as api from './api'
import {
  cargarAlertas,
  clavesDeAlertas,
  contarAlertas,
  reposicionVigente,
  type Alertas,
} from './alertas'

type Fila = Parameters<typeof reposicionVigente>[0][number]

const fila = (o: Partial<Fila>): Fila =>
  ({
    id: 1,
    insumo_id: 1,
    estado: 'PENDIENTE',
    stock_actual: 0,
    stock_minimo_actual: 10,
    ...o,
  }) as Fila
const stock = (insumo_id: number, activo = true) => ({ insumo_id, activo })

describe('reposicionVigente', () => {
  it('excluye filas de insumos inactivos', () => {
    expect(reposicionVigente([fila({ insumo_id: 2 })], [stock(2, false)])).toEqual([])
  })

  it('excluye filas de insumos que no están en el stock', () => {
    expect(reposicionVigente([fila({ insumo_id: 9 })], [stock(1)])).toEqual([])
  })

  it('oculta una fila PENDIENTE con stock igual al mínimo', () => {
    expect(reposicionVigente([fila({ stock_actual: 10 })], [stock(1)])).toEqual([])
  })

  it('oculta una fila PENDIENTE con stock sobre el mínimo', () => {
    expect(reposicionVigente([fila({ stock_actual: 15 })], [stock(1)])).toEqual([])
  })

  it('mantiene una fila PENDIENTE con stock bajo el mínimo', () => {
    const f = fila({ stock_actual: 3 })
    expect(reposicionVigente([f], [stock(1)])).toEqual([f])
  })

  it('mantiene una fila PEDIDO aunque el stock alcance el mínimo', () => {
    const f = fila({ estado: 'PEDIDO', stock_actual: 20 })
    expect(reposicionVigente([f], [stock(1)])).toEqual([f])
  })

  it('trata stock_actual nulo como 0 en una fila PENDIENTE', () => {
    const f = fila({ stock_actual: null })
    expect(reposicionVigente([f], [stock(1)])).toEqual([f])
  })
})

const alertas = (o: Partial<Alertas> = {}): Alertas => ({
  lotes: [],
  reposicion: [],
  faltantes: [],
  ...o,
})
const lote = (lote_id: number, semaforo: string) => ({ lote_id, semaforo, insumo_id: 1 }) as never

describe('contarAlertas', () => {
  it('suma lotes, reposición y faltantes', () => {
    const a = alertas({
      lotes: [lote(1, 'ROJO')],
      reposicion: [fila({})],
      faltantes: [{ faltante_id: 1 } as never],
    })
    expect(contarAlertas(a)).toBe(3)
  })
})

describe('clavesDeAlertas', () => {
  it('genera una clave por alerta con su prefijo', () => {
    const a = alertas({
      lotes: [lote(5, 'AMARILLO')],
      reposicion: [fila({ id: 7 })],
      faltantes: [{ faltante_id: 9 } as never],
    })
    expect(clavesDeAlertas(a)).toEqual(['lote:5:AMARILLO', 'rep:7', 'falt:9'])
  })

  it('cambia la clave de un lote que pasa de AMARILLO a ROJO', () => {
    const antes = clavesDeAlertas(alertas({ lotes: [lote(5, 'AMARILLO')] }))
    const despues = clavesDeAlertas(alertas({ lotes: [lote(5, 'ROJO')] }))
    expect(despues.filter((c) => !antes.includes(c))).toEqual(['lote:5:ROJO'])
  })
})

describe('cargarAlertas', () => {
  function preparar() {
    vi.mocked(api.listarLotesEnAlerta).mockResolvedValue([
      { lote_id: 1, semaforo: 'ROJO', insumo_id: 1 },
      { lote_id: 2, semaforo: 'ROJO', insumo_id: 2 },
    ] as never)
    vi.mocked(api.listarReposicionAbierta).mockResolvedValue([fila({ id: 3, insumo_id: 2 })])
    vi.mocked(api.listarFaltantesPendientes).mockResolvedValue([
      { faltante_id: 4, insumo_id: 1 },
      { faltante_id: 5, insumo_id: 2 },
    ] as never)
    vi.mocked(api.listarStock).mockResolvedValue([stock(1), stock(2, false)] as never)
  }

  it('filtra lotes, reposición y faltantes de insumos inactivos', async () => {
    preparar()
    const a = await cargarAlertas(false)
    expect(a.lotes.map((l) => l.lote_id)).toEqual([1])
    expect(a.reposicion).toEqual([])
    expect(a.faltantes.map((f) => f.faltante_id)).toEqual([4])
  })

  it('revisa la lista de reposición solo cuando se pide', async () => {
    preparar()
    vi.mocked(api.revisarListaReposicion).mockClear()
    await cargarAlertas(false)
    expect(api.revisarListaReposicion).not.toHaveBeenCalled()
    await cargarAlertas(true)
    expect(api.revisarListaReposicion).toHaveBeenCalledTimes(1)
  })
})
