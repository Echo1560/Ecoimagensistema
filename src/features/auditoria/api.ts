import { formatearFecha } from '@/lib/fechas'
import { clienteSupabase, resolver } from '@/lib/supabase'
import type { Json, Tables } from '@/types/db'

export type RegistroAuditoria = Tables<'audit_log'>
export type AccesoExpediente = Tables<'acceso_expediente'>

/** Máximo de filas por consulta; el filtro permite acotar más. */
export const LIMITE_FILAS = 200

export interface FiltroAuditoria {
  tabla: string
  usuarioId: string
  desde: string
  hasta: string
}

export interface FiltroAccesos {
  pacienteId: string
  usuarioId: string
  desde: string
  hasta: string
}

/** Inicio del día `AAAA-MM-DD` en hora de Ecuador (UTC−5, sin horario de verano). */
export function inicioDia(fecha: string): string {
  return `${fecha}T00:00:00-05:00`
}

/** Fin del día `AAAA-MM-DD` en hora de Ecuador. */
export function finDia(fecha: string): string {
  return `${fecha}T23:59:59.999-05:00`
}

export function listarAuditoria(f: FiltroAuditoria): Promise<RegistroAuditoria[]> {
  let q = clienteSupabase().from('audit_log').select('*')
  if (f.tabla.trim() !== '') q = q.ilike('tabla', `%${f.tabla.trim().replace(/[%_*,()]/g, '')}%`)
  if (f.usuarioId !== '') q = q.eq('usuario_id', f.usuarioId)
  if (f.desde !== '') q = q.gte('fecha', inicioDia(f.desde))
  if (f.hasta !== '') q = q.lte('fecha', finDia(f.hasta))
  return resolver(
    q.order('fecha', { ascending: false }).order('id', { ascending: false }).limit(LIMITE_FILAS),
  )
}

export function listarAccesos(f: FiltroAccesos): Promise<AccesoExpediente[]> {
  let q = clienteSupabase().from('acceso_expediente').select('*')
  const paciente = Number(f.pacienteId)
  if (f.pacienteId.trim() !== '' && Number.isInteger(paciente) && paciente > 0) {
    q = q.eq('paciente_id', paciente)
  }
  if (f.usuarioId !== '') q = q.eq('usuario_id', f.usuarioId)
  if (f.desde !== '') q = q.gte('fecha', inicioDia(f.desde))
  if (f.hasta !== '') q = q.lte('fecha', finDia(f.hasta))
  return resolver(
    q.order('fecha', { ascending: false }).order('id', { ascending: false }).limit(LIMITE_FILAS),
  )
}

export interface CambioCampo {
  campo: string
  antes: Json | undefined
  despues: Json | undefined
}

function comoObjeto(valor: Json | null): Record<string, Json | undefined> {
  return valor !== null && typeof valor === 'object' && !Array.isArray(valor) ? valor : {}
}

/**
 * Compara antes/después campo a campo. En UPDATE solo devuelve los campos que
 * cambiaron; en INSERT/DELETE devuelve todos los de la fila existente.
 */
export function diferencias(
  r: Pick<RegistroAuditoria, 'accion' | 'antes' | 'despues'>,
): CambioCampo[] {
  const antes = comoObjeto(r.antes)
  const despues = comoObjeto(r.despues)
  const campos = [...new Set([...Object.keys(antes), ...Object.keys(despues)])].sort()
  return campos
    .map((campo) => ({ campo, antes: antes[campo], despues: despues[campo] }))
    .filter((c) => r.accion !== 'UPDATE' || JSON.stringify(c.antes) !== JSON.stringify(c.despues))
}

export function valorATexto(v: Json | undefined): string {
  if (v === undefined || v === null) return '—'
  return typeof v === 'string' ? v : JSON.stringify(v)
}

const HORA_CON_SEGUNDOS = new Intl.DateTimeFormat('es-EC', {
  timeZone: 'America/Guayaquil',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

/** Fecha y hora en Ecuador, `dd/mm/aaaa hh:mm:ss`: en auditoría los segundos cuentan. */
export function formatearFechaHora(iso: string): string {
  return `${formatearFecha(iso)} ${HORA_CON_SEGUNDOS.format(new Date(iso))}`
}
