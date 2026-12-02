import { llamarRpc } from '@/lib/supabase'
import { aMonto, type Monto } from '@/lib/dinero'

export type EstadoPago = 'PENDIENTE' | 'PAGADO' | 'ANULADO'

export interface EstudioResumen {
  id: number
  servicio: string
  area: string
  estado: string
}

export interface Anulacion {
  anulado_at: string
  motivo: string
  /** Nombre de quien anuló. */
  anulado_por: string | null
}

export interface OrdenResumen {
  orden_id: number
  codigo: string
  fecha: string
  created_at: string
  total: Monto
  estado_pago: EstadoPago
  pagado: Monto
  devuelto: Monto
  /** Número del recibo (el vigente o, si se anuló, el anulado). */
  recibo: string | null
  estudios: EstudioResumen[]
  anulacion: Anulacion | null
}

export interface Devolucion {
  id: number
  pago_id: number
  metodo: 'EFECTIVO' | 'TRANSFERENCIA'
  monto: Monto
}

export interface ResultadoAnulacion {
  orden_id: number
  codigo: string
  estado_pago: 'ANULADO'
  anulado_at: string
  motivo_anulacion: string
  recibo_anulado: string | null
  devoluciones: Devolucion[]
  total_devuelto: Monto
}

type Crudo<T> = Omit<T, 'total' | 'pagado' | 'devuelto'> & {
  total: number
  pagado: number
  devuelto: number
}

/** Órdenes más recientes del paciente, incluidas las anuladas (RNF-07). */
export async function ordenesPaciente(pacienteId: number): Promise<OrdenResumen[]> {
  const datos = (await llamarRpc('ordenes_paciente', { p_paciente_id: pacienteId })) as unknown as
    Crudo<OrdenResumen>[] | null
  return (datos ?? []).map((o) => ({
    ...o,
    total: aMonto(o.total),
    pagado: aMonto(o.pagado),
    devuelto: aMonto(o.devuelto),
  }))
}

/** Anula la orden con motivo; si tenía pagos, crea las devoluciones en la caja abierta. */
export async function anularOrden(ordenId: number, motivo: string): Promise<ResultadoAnulacion> {
  const r = (await llamarRpc('anular_orden', {
    p_orden_id: ordenId,
    p_motivo: motivo,
  })) as unknown as Omit<ResultadoAnulacion, 'total_devuelto' | 'devoluciones'> & {
    total_devuelto: number
    devoluciones: (Omit<Devolucion, 'monto'> & { monto: number })[]
  }
  return {
    ...r,
    total_devuelto: aMonto(r.total_devuelto),
    devoluciones: r.devoluciones.map((d) => ({ ...d, monto: aMonto(d.monto) })),
  }
}
