import type { Json } from '@/types/db'
import { type Monto } from '@/lib/dinero'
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
}

export async function crearOrden(d: DatosOrden): Promise<OrdenCreada> {
  return (await llamarRpc('crear_orden', {
    p_paciente_id: d.pacienteId,
    p_servicios: d.servicios,
    p_origen: d.origen,
    p_medico_solicitante: d.medico.trim() || undefined,
    p_adjunto_orden: d.adjunto ?? undefined,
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

/**
 * Descuento autorizado (P-12): solo un Admin puede aplicarlo. Se valida con el
 * usuario y la clave del Admin en un cliente aparte (la sesión de Recepción no
 * cambia) y el Admin queda como autorizador en la auditoría.
 */
export async function aplicarDescuentoAutorizado(d: {
  ordenId: number
  descuento: Monto
  motivo: string
  correoAdmin: string
  claveAdmin: string
}): Promise<void> {
  const admin = clienteTemporal()
  try {
    const { error } = await admin.auth.signInWithPassword({
      email: d.correoAdmin.trim(),
      password: d.claveAdmin,
    })
    if (error) throw aErrorApp(error)
    await resolver(
      admin.rpc('aplicar_descuento', {
        p_orden_id: d.ordenId,
        p_descuento: d.descuento as unknown as number,
        p_motivo: d.motivo.trim(),
      }),
    )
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
