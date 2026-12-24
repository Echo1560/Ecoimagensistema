import { clienteSupabase, llamarRpc, resolver } from '@/lib/supabase'
import { aMonto, type Monto } from '@/lib/dinero'

export type EstadoCaja = 'ABIERTA' | 'CERRADA' | 'REABIERTA'
export type TipoDenominacion = 'BILLETE' | 'MONEDA'

export interface CajaActual {
  sesion_id: number
  jornada: string
  fondo_inicial: Monto
  estado: EstadoCaja
  abierta_at: string
  puede_cobrar: boolean
}

export interface Cuadre {
  sesion_id: number
  cajero: string | null
  jornada: string
  estado: EstadoCaja
  abierta_at: string
  cerrada_at: string | null
  fondo_inicial: Monto
  pagos_efectivo: Monto
  pagos_transferencia: Monto
  devoluciones_efectivo: Monto
  devoluciones_transferencia: Monto
  egresos_efectivo: Monto
  ingresos_efectivo: Monto
  efectivo_esperado: Monto
  cantidad_pagos: number
  cantidad_devoluciones: number
}

export interface LineaConteo {
  tipo: TipoDenominacion
  denominacion: string
  cantidad: number
}

export interface Cierre {
  cierre_id: number
  numero: number
  fondo_inicial: Monto
  pagos_efectivo: Monto
  pagos_transferencia: Monto
  devoluciones_efectivo: Monto
  devoluciones_transferencia: Monto
  egresos_efectivo: Monto
  ingresos_efectivo: Monto
  efectivo_esperado: Monto
  efectivo_contado: Monto
  diferencia: Monto
  observacion: string | null
  cerrado_at: string
  conteo: (LineaConteo & { subtotal: Monto })[]
}

export interface SesionCaja {
  id: number
  jornada: string
  estado: EstadoCaja
  cajero: string | null
  fondo_inicial: Monto
  abierta_at: string
  cerrada_at: string | null
}

const CAMPOS_MONTO_CUADRE = [
  'fondo_inicial',
  'pagos_efectivo',
  'pagos_transferencia',
  'devoluciones_efectivo',
  'devoluciones_transferencia',
  'egresos_efectivo',
  'ingresos_efectivo',
  'efectivo_esperado',
] as const

export async function cajaActual(): Promise<CajaActual | null> {
  const r = (await llamarRpc('caja_actual')) as unknown as
    (Omit<CajaActual, 'fondo_inicial'> & { fondo_inicial: number }) | null
  return r ? { ...r, fondo_inicial: aMonto(r.fondo_inicial) } : null
}

export async function abrirCaja(fondoInicial: Monto): Promise<void> {
  await llamarRpc('abrir_caja', { p_fondo_inicial: Number(fondoInicial) })
}

export async function cuadreCaja(sesionId: number): Promise<Cuadre> {
  const r = (await llamarRpc('cuadre_caja', { p_sesion_id: sesionId })) as unknown as Record<
    string,
    unknown
  >
  const c: Record<string, unknown> = { ...r }
  for (const campo of CAMPOS_MONTO_CUADRE) c[campo] = aMonto(r[campo] as number)
  return c as unknown as Cuadre
}

export async function cerrarCaja(
  sesionId: number,
  conteo: LineaConteo[],
  observacion: string,
): Promise<void> {
  const args: Record<string, unknown> = { p_sesion_id: sesionId, p_conteo: conteo }
  if (observacion.trim()) args.p_observacion = observacion.trim()
  await llamarRpc('cerrar_caja', args as never)
}

export async function reabrirCaja(sesionId: number, motivo: string): Promise<void> {
  await llamarRpc('reabrir_caja', { p_sesion_id: sesionId, p_motivo: motivo })
}

/** Cierre vigente (el de mayor número) de la sesión con su arqueo, o null si no hay. */
export async function cierreVigente(sesionId: number): Promise<Cierre | null> {
  const filas = await resolver(
    clienteSupabase()
      .from('cierre_caja')
      .select('*')
      .eq('sesion_id', sesionId)
      .order('numero', { ascending: false })
      .limit(1),
  )
  const f = filas?.[0] as unknown as Record<string, unknown> | undefined
  if (!f) return null
  const conteo = await resolver(
    clienteSupabase()
      .from('conteo_denominacion')
      .select('tipo, denominacion, cantidad, subtotal')
      .eq('cierre_id', f.id as number)
      .order('id'),
  )
  const m = (campo: string) => aMonto(f[campo] as number)
  return {
    cierre_id: f.id as number,
    numero: f.numero as number,
    fondo_inicial: m('fondo_inicial'),
    pagos_efectivo: m('pagos_efectivo'),
    pagos_transferencia: m('pagos_transferencia'),
    devoluciones_efectivo: m('devoluciones_efectivo'),
    devoluciones_transferencia: m('devoluciones_transferencia'),
    egresos_efectivo: m('egresos_efectivo'),
    ingresos_efectivo: m('ingresos_efectivo'),
    efectivo_esperado: m('efectivo_esperado'),
    efectivo_contado: m('efectivo_contado'),
    diferencia: m('diferencia'),
    observacion: f.observacion as string | null,
    cerrado_at: f.created_at as string,
    conteo: (conteo ?? []).map((c) => ({
      tipo: c.tipo as TipoDenominacion,
      denominacion: aMonto(c.denominacion),
      cantidad: c.cantidad,
      subtotal: aMonto(c.subtotal ?? 0),
    })),
  }
}

/** Últimas sesiones de caja (el admin ve todas; Recepción solo las suyas). */
export async function listarSesiones(): Promise<SesionCaja[]> {
  const filas = await resolver(
    clienteSupabase()
      .from('sesion_caja')
      .select(
        'id, jornada, estado, fondo_inicial, abierta_at, cerrada_at, cajero:perfil_usuario(nombre)',
      )
      .order('jornada', { ascending: false })
      .order('id', { ascending: false })
      .limit(60),
  )
  return (
    (filas ?? []) as unknown as (Omit<SesionCaja, 'cajero' | 'fondo_inicial'> & {
      fondo_inicial: number
      cajero: { nombre: string } | null
    })[]
  ).map((s) => ({
    ...s,
    fondo_inicial: aMonto(s.fondo_inicial),
    cajero: s.cajero?.nombre ?? null,
  }))
}

export interface MovimientoCaja {
  fecha: string
  jornada: string
  cajero: string | null
  tipo: 'Cobro' | 'Devolución' | 'Egreso' | 'Ingreso extraordinario'
  medio: string
  detalle: string | null
  /** Con signo: las devoluciones y los egresos restan. */
  monto: Monto
  anulado: boolean
}

export interface DatosCajaRango {
  cuadres: Cuadre[]
  movimientos: MovimientoCaja[]
}

/**
 * Sesiones de caja de un rango de jornadas con su cuadre y sus movimientos
 * (cobros, devoluciones, egresos e ingresos). Usa las mismas consultas y RLS que
 * la pantalla: Recepción solo obtiene sus propias sesiones.
 */
export async function datosCajaRango(desde: string, hasta: string): Promise<DatosCajaRango> {
  const sesiones = (await resolver(
    clienteSupabase()
      .from('sesion_caja')
      .select('id, jornada, cajero:perfil_usuario(nombre)')
      .gte('jornada', desde)
      .lte('jornada', hasta)
      .order('jornada')
      .order('id')
      .limit(1000),
  )) as unknown as { id: number; jornada: string; cajero: { nombre: string } | null }[]
  if (sesiones.length === 0) return { cuadres: [], movimientos: [] }

  const ids = sesiones.map((s) => s.id)
  const porId = new Map(sesiones.map((s) => [s.id, s]))
  const db = clienteSupabase()
  const [cuadres, pagos, devoluciones, egresos, ingresos] = await Promise.all([
    Promise.all(ids.map((id) => cuadreCaja(id))),
    resolver(
      db
        .from('pago')
        .select('sesion_id, created_at, metodo, monto, referencia, orden_id, anulado_at')
        .in('sesion_id', ids)
        .order('id'),
    ),
    resolver(
      db
        .from('devolucion')
        .select('sesion_id, created_at, metodo, monto, motivo, orden_id')
        .in('sesion_id', ids)
        .order('id'),
    ),
    resolver(
      db
        .from('egreso')
        .select('sesion_id, created_at, forma_pago, monto, concepto, anulado_at')
        .in('sesion_id', ids)
        .order('id'),
    ),
    resolver(
      db
        .from('ingreso_extraordinario')
        .select('sesion_id, created_at, forma_pago, monto, concepto, anulado_at')
        .in('sesion_id', ids)
        .order('id'),
    ),
  ])

  const base = (sesionId: number | null) => {
    const s = sesionId === null ? undefined : porId.get(sesionId)
    return { jornada: s?.jornada ?? '', cajero: s?.cajero?.nombre ?? null }
  }
  const negativo = (monto: number) => aMonto(-monto)
  const movimientos: MovimientoCaja[] = [
    ...pagos.map((p) => ({
      ...base(p.sesion_id),
      fecha: p.created_at,
      tipo: 'Cobro' as const,
      medio: p.metodo,
      detalle: `Orden ${p.orden_id}${p.referencia ? ` · ${p.referencia}` : ''}`,
      monto: aMonto(p.monto),
      anulado: p.anulado_at !== null,
    })),
    ...devoluciones.map((d) => ({
      ...base(d.sesion_id),
      fecha: d.created_at,
      tipo: 'Devolución' as const,
      medio: d.metodo,
      detalle: `Orden ${d.orden_id} · ${d.motivo}`,
      monto: negativo(d.monto),
      anulado: false,
    })),
    ...egresos.map((g) => ({
      ...base(g.sesion_id),
      fecha: g.created_at,
      tipo: 'Egreso' as const,
      medio: g.forma_pago,
      detalle: g.concepto,
      monto: negativo(g.monto),
      anulado: g.anulado_at !== null,
    })),
    ...ingresos.map((i) => ({
      ...base(i.sesion_id),
      fecha: i.created_at,
      tipo: 'Ingreso extraordinario' as const,
      medio: i.forma_pago,
      detalle: i.concepto,
      monto: aMonto(i.monto),
      anulado: i.anulado_at !== null,
    })),
  ].sort((a, b) => a.fecha.localeCompare(b.fecha))

  return { cuadres, movimientos }
}
