import type { FilaReposicion } from './api'
import { formatearCantidad } from './formato'

/** Impreso de la lista de reposición (A4). En pantalla no se ve: ahí está la tabla de Alertas. */
export function ListaReposicionImpresa({ filas }: { filas: FilaReposicion[] }) {
  const fecha = new Date().toLocaleDateString('es-EC', { timeZone: 'America/Guayaquil' })
  return (
    <div className="informe-a4 a-imprimir hidden rounded-lg border bg-surface print:block print:overflow-visible">
      <p className="p-2 text-lg font-semibold">
        Ecoimagen Rocafuerte — Lista de reposición ({fecha})
      </p>
      <table className="w-full text-left text-sm">
        <thead className="border-b bg-muted">
          <tr>
            <th className="p-2">Insumo</th>
            <th className="p-2 text-right">Stock</th>
            <th className="p-2 text-right">Mínimo</th>
            <th className="p-2 text-right">A reponer</th>
            <th className="p-2">Estado</th>
          </tr>
        </thead>
        <tbody>
          {filas.map((r) => (
            <tr key={r.id} className="border-b last:border-0">
              <td className="p-2">
                {r.nombre} <span className="text-muted-foreground">({r.codigo})</span>
              </td>
              <td className="p-2 text-right">
                {formatearCantidad(r.stock_actual)} {r.unidad}
              </td>
              <td className="p-2 text-right">{formatearCantidad(r.stock_minimo_actual)}</td>
              <td className="p-2 text-right">{formatearCantidad(r.faltante)}</td>
              <td className="p-2">{r.estado === 'PEDIDO' ? 'Pedido' : 'Por pedir'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
