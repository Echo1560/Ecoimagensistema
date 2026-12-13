import {
  listarFaltantesPendientes,
  listarLotesEnAlerta,
  listarReposicionAbierta,
  listarStock,
  revisarListaReposicion,
  type FaltanteConsumo,
  type FilaReposicion,
  type LoteSemaforo,
  type StockInsumo,
} from './api'

export interface Alertas {
  lotes: LoteSemaforo[]
  reposicion: FilaReposicion[]
  faltantes: FaltanteConsumo[]
}

/**
 * Filas de reposición que aún cuentan: solo de insumos activos, y una fila
 * PENDIENTE desaparece si el stock actual ya alcanza el mínimo (una reversión
 * no la cierra; solo una entrada). Las PEDIDO se muestran hasta que llegue la entrada.
 */
export function reposicionVigente(
  filas: FilaReposicion[],
  stock: Pick<StockInsumo, 'insumo_id' | 'activo'>[],
): FilaReposicion[] {
  const activos = new Set(stock.filter((s) => s.activo).map((s) => s.insumo_id))
  return filas.filter(
    (f) =>
      activos.has(f.insumo_id) &&
      (f.estado !== 'PENDIENTE' || (f.stock_actual ?? 0) < f.stock_minimo_actual),
  )
}

export function contarAlertas(a: Alertas): number {
  return a.lotes.length + a.reposicion.length + a.faltantes.length
}

/** Claves estables de cada alerta, para saber cuáles son nuevas desde la última vez. */
export function clavesDeAlertas(a: Alertas): string[] {
  return [
    ...a.lotes.map((l) => `lote:${l.lote_id}:${l.semaforo}`),
    ...a.reposicion.map((r) => `rep:${r.id}`),
    ...a.faltantes.map((f) => `falt:${f.faltante_id}`),
  ]
}

/** Carga las alertas. Con `revisar` (solo Admin) primero recoge insumos bajo mínimo sin fila abierta. */
export async function cargarAlertas(revisar: boolean): Promise<Alertas> {
  if (revisar) await revisarListaReposicion()
  const [lotes, filas, faltantes, stock] = await Promise.all([
    listarLotesEnAlerta(),
    listarReposicionAbierta(),
    listarFaltantesPendientes(),
    listarStock(),
  ])
  const activos = new Set(stock.filter((s) => s.activo).map((s) => s.insumo_id))
  return {
    lotes: lotes.filter((l) => activos.has(l.insumo_id)),
    reposicion: reposicionVigente(filas, stock),
    faltantes: faltantes.filter((f) => activos.has(f.insumo_id)),
  }
}
