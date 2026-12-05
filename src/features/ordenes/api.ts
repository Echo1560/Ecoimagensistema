import type { Json } from '@/types/db'
import { aMonto, type Monto } from '@/lib/dinero'
import { aErrorApp, ErrorApp } from '@/lib/errores'
import { clienteSupabase, clienteTemporal, llamarRpc, resolver } from '@/lib/supabase'
import { BUCKET_ADJUNTOS, errorAdjunto, rutaAdjunto } from './adjunto'

export interface CajaActual {
  sesion_id: number
  jornada: string
  fondo_inicial: number
  estado: string
  abierta_at: string
  puede_cobrar: boolean
}

export interface TurnoOrden {
  area: string
  numero: number
  codigo: string
}

export interface OrdenCreada {
  orden_id: number
  codigo: string
  fecha: string
  subtotal: number
  descuento: number
  total: number
  estado_pago: string
  turnos: TurnoOrden[]
}

export interface PagoEnviado {
  metodo: 'EFECTIVO' | 'TRANSFERENCIA'
  monto: Monto
  referencia?: string
}

export interface ResultadoCobro {
  orden_id: number
  codigo: string
  estado_pago: string
  total: number
  pagado: number
  saldo: number
  recibo: { recibo_id: number; numero: string; total: number; proveedor_fiscal: string } | null
}

/** Sesión de caja de hoy, o `null` si no la abrió. */
export async function cajaActual(): Promise<CajaActual | null> {
  return (await llamarRpc('caja_actual')) as unknown as CajaActual | null
}

export async function abrirCaja(fondo: Monto): Promise<void> {
  await llamarRpc('abrir_caja', { p_fondo_inicial: fondo as unknown as number })
}

export interface DatosOrden {
  pacienteId: number
  servicios: number[]
  origen: 'VENTANILLA' | 'EXTERNA'
  medico: string
  /** Ruta ya subida a Storage (ver `subirAdjunto`). */
  adjunto: string | null
  /** Token de `autorizarDescuento`; la orden nace con el descuento aplicado. */
  autorizacionDescuento?: string | null
}

export async function crearOrden(d: DatosOrden): Promise<OrdenCreada> {
  return (await llamarRpc('crear_orden', {
    p_paciente_id: d.pacienteId,
    p_servicios: d.servicios,
    p_origen: d.origen,
    p_medico_solicitante: d.medico.trim() || undefined,
    p_adjunto_orden: d.adjunto ?? undefined,
    p_autorizacion_descuento: d.autorizacionDescuento ?? undefined,
  })) as unknown as OrdenCreada
}

/**
 * Sube el adjunto al bucket privado con una ruta generada aquí (`<uid>/<uuid>.<ext>`),
 * nunca con el nombre del archivo. Devuelve la ruta para `crear_orden`.
 */
export async function subirAdjunto(archivo: File): Promise<string> {
  const error = errorAdjunto(archivo)
  if (error) throw new ErrorApp('DATO_INVALIDO', error)
  const cliente = clienteSupabase()
  const { data: sesion } = await cliente.auth.getUser()
  const uid = sesion.user?.id
  if (!uid) throw new ErrorApp('SESION_EXPIRADA')
  const ruta = rutaAdjunto(uid, archivo.type, crypto.randomUUID())
  try {
    const { error: e } = await cliente.storage
      .from(BUCKET_ADJUNTOS)
      .upload(ruta, archivo, { contentType: archivo.type, upsert: false })
    if (e) throw e
  } catch (e) {
    throw new ErrorApp(
      'DATO_INVALIDO',
      'No se pudo subir el adjunto. Verifique el archivo e intente de nuevo.',
      e,
    )
  }
  return ruta
}

/** URL firmada y temporal (el bucket es privado) para ver un adjunto. */
export async function urlAdjunto(ruta: string, segundos = 60): Promise<string> {
  const { data, error } = await clienteSupabase()
    .storage.from(BUCKET_ADJUNTOS)
    .createSignedUrl(ruta, segundos)
  if (error || !data) throw aErrorApp(error)
  return data.signedUrl
}

/** Usuario de la sesión actual (quien cobra), o error si la sesión expiró. */
export async function usuarioActual(): Promise<string> {
  const { data } = await clienteSupabase().auth.getUser()
  const uid = data.user?.id
  if (!uid) throw new ErrorApp('SESION_EXPIRADA')
  return uid
}

/**
 * Descuento autorizado (P-12): solo un Admin puede autorizarlo. Se valida con el
 * usuario y la clave del Admin en un cliente aparte (la sesión de Recepción no
 * cambia). Se hace ANTES de crear la orden: devuelve un token de un solo uso
 * (10 minutos) para `crearOrden`, que aplica el descuento en la misma
 * transacción. Si la clave es incorrecta no se crea nada.
 */
export async function autorizarDescuento(d: {
  descuento: Monto
  motivo: string
  correoAdmin: string
  claveAdmin: string
  /** Usuario que va a crear la orden (ver `usuarioActual`). */
  paraUsuario: string
}): Promise<string> {
  const admin = clienteTemporal()
  try {
    const { error } = await admin.auth.signInWithPassword({
      email: d.correoAdmin.trim(),
      password: d.claveAdmin,
    })
    if (error) throw aErrorApp(error)
    const r = (await resolver(
      admin.rpc('autorizar_descuento', {
        p_descuento: d.descuento as unknown as number,
        p_motivo: d.motivo.trim(),
        p_para_usuario: d.paraUsuario,
      }),
    )) as unknown as { autorizacion: string }
    return r.autorizacion
  } finally {
    await admin.auth.signOut({ scope: 'local' }).catch(() => undefined)
  }
}

export async function registrarPagos(
  ordenId: number,
  pagos: PagoEnviado[],
): Promise<ResultadoCobro> {
  return (await llamarRpc('registrar_pagos', {
    p_orden_id: ordenId,
    p_pagos: pagos as unknown as Json,
  })) as unknown as ResultadoCobro
}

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

export interface ImpresionOrden {
  codigo: string
  creada_at: string
  paciente: { nombre: string; identificacion: string }
  subtotal: Monto
  descuento: Monto
  total: Monto
  /** `null` mientras la orden no esté pagada por completo. */
  recibo: { numero: string; emitido_at: string } | null
  servicios: { id: number; area: string; nombre: string; precio: Monto }[]
  turnos: { codigo: string; area: string; nombreArea: string }[]
  pagos: { id: number; metodo: string; monto: Monto; referencia: string | null }[]
}

/** Datos del recibo y de los turnos de una orden, para imprimir o reimprimir (M1-08). */
export async function datosImpresion(ordenId: number): Promise<ImpresionOrden> {
  // En una variable aparte: en línea, TypeScript infiere el resultado como `null`.
  const consulta = clienteSupabase()
    .from('orden')
    .select(
      `codigo, created_at, estado_pago, subtotal, descuento, total,
         paciente_basico(nombres, apellidos, identificacion),
         estudio(id, area, precio_unitario, servicio(nombre)),
         turno(codigo, area, datos_area:area!turno_area_fkey(nombre)),
         pago(id, metodo, monto, referencia, anulado_at),
         recibo(numero, emitido_at, anulado_at)`,
    )
    .eq('id', ordenId)
    .single()
  const o = await resolver(consulta)
  if (!o) throw new ErrorApp('NO_ENCONTRADO')
  if (o.estado_pago === 'ANULADO') {
    throw new ErrorApp('ORDEN_ANULADA', 'La orden está anulada.')
  }
  const p = o.paciente_basico
  return {
    codigo: o.codigo,
    creada_at: o.created_at,
    paciente: {
      nombre: `${p?.apellidos ?? ''} ${p?.nombres ?? ''}`.trim(),
      identificacion: p?.identificacion ?? '',
    },
    subtotal: aMonto(o.subtotal),
    descuento: aMonto(o.descuento),
    total: aMonto(o.total ?? 0),
    recibo: o.recibo.find((r) => r.anulado_at === null) ?? null,
    servicios: [...o.estudio]
      .sort((a, b) => a.id - b.id)
      .map((e) => ({
        id: e.id,
        area: e.area,
        nombre: e.servicio.nombre,
        precio: aMonto(e.precio_unitario),
      })),
    turnos: [...o.turno]
      .sort((a, b) => a.area.localeCompare(b.area))
      .map((t) => ({
        codigo: t.codigo,
        area: t.area,
        nombreArea: t.datos_area.nombre,
      })),
    pagos: o.pago
      .filter((x) => x.anulado_at === null)
      .sort((a, b) => a.id - b.id)
      .map((x) => ({
        id: x.id,
        metodo: x.metodo,
        monto: aMonto(x.monto),
        referencia: x.referencia,
      })),
  }
}
