import { useEffect, useState, type FormEvent } from 'react'
import { esCero, formatearUSD, sumar } from '@/lib/dinero'
import { mensajeDeError } from '@/lib/errores'
import {
  anularOrden,
  consumoOrden,
  ordenesPaciente,
  type ConsumoEstudio,
  type OrdenResumen,
  type ResultadoAnulacion,
} from './api'
import { ArchivosEstudio } from '@/features/estudios/ArchivosEstudio'
import { ImprimirOrden } from './ImprimirOrden'
import { EnviarWhatsApp } from './EnviarWhatsApp'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Skeleton } from '@/components/ui/skeleton'

const MAX_MOTIVO = 300

const ETIQUETA_ESTADO: Record<string, string> = {
  PENDIENTE: 'Pendiente de pago',
  PAGADO: 'Pagada',
  ANULADO: 'Anulada',
}

const ETIQUETA_ESTUDIO: Record<string, string> = {
  PENDIENTE: 'Pendiente',
  EN_PROCESO: 'En proceso',
  POR_VALIDAR: 'Por validar',
  COMPLETADO: 'Completado',
  ENTREGADO: 'Entregado',
  ANULADO: 'Anulado',
}

function fechaHora(iso: string): string {
  return new Date(iso).toLocaleString('es-EC', {
    timeZone: 'America/Guayaquil',
    dateStyle: 'short',
    timeStyle: 'short',
  })
}

function resumenDevolucion(r: ResultadoAnulacion): string {
  if (r.devoluciones.length === 0)
    return `Orden ${r.codigo} anulada. No había pagos que devolver.${resumenInsumos(r)}`
  const efectivo = sumar(
    '0',
    ...r.devoluciones.filter((d) => d.metodo === 'EFECTIVO').map((d) => d.monto),
  )
  const transferencia = sumar(
    '0',
    ...r.devoluciones.filter((d) => d.metodo === 'TRANSFERENCIA').map((d) => d.monto),
  )
  const partes = [
    esCero(efectivo) ? null : `${formatearUSD(efectivo)} en efectivo`,
    esCero(transferencia) ? null : `${formatearUSD(transferencia)} por transferencia`,
  ].filter(Boolean)
  const recibo = r.recibo_anulado ? ` Recibo ${r.recibo_anulado} anulado.` : ''
  return `Orden ${r.codigo} anulada.${recibo} Devuelva ${partes.join(' y ')} al paciente.${resumenInsumos(r)}`
}

function resumenInsumos(r: ResultadoAnulacion): string {
  const revertidos = r.insumos.revertidos.length
  const mermas = r.insumos.mermas.length
  if (revertidos === 0 && mermas === 0) return ''
  const plural = (n: number) => `${n} ${n === 1 ? 'insumo' : 'insumos'}`
  const partes = [
    revertidos > 0
      ? `${plural(revertidos)} ${revertidos === 1 ? 'volvió' : 'volvieron'} al stock`
      : null,
    mermas > 0 ? `${plural(mermas)} ${mermas === 1 ? 'quedó' : 'quedaron'} como merma` : null,
  ].filter(Boolean)
  return ` Insumos: ${partes.join(' y ')}.`
}

const ESTADOS_SIN_INICIAR = ['PENDIENTE', 'ANULADO']

function claveConsumo(c: { estudio_id: number; insumo_id: number }): string {
  return `${c.estudio_id}:${c.insumo_id}`
}

/** Órdenes del paciente en su ficha, con la anulación (M1-09). */
export function OrdenesPaciente({
  pacienteId,
  telefono,
}: {
  pacienteId: number
  /** Celular del paciente; con él se ofrece el envío por WhatsApp (M6-03). */
  telefono?: string
}) {
  const [ordenes, setOrdenes] = useState<OrdenResumen[] | null>(null)
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const [anulando, setAnulando] = useState<OrdenResumen | null>(null)

  // Sube con cada anulación para volver a pedir la lista.
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let vigente = true
    ordenesPaciente(pacienteId)
      .then((lista) => {
        if (!vigente) return
        setOrdenes(lista)
        setError('')
      })
      .catch((e: unknown) => {
        if (vigente) setError(mensajeDeError(e))
      })
    return () => {
      vigente = false
    }
  }, [pacienteId, version])

  function anulada(r: ResultadoAnulacion) {
    setAnulando(null)
    setAviso(resumenDevolucion(r))
    setVersion((v) => v + 1)
  }

  return (
    <section aria-label="Órdenes del paciente" className="space-y-3">
      <h3 className="text-lg font-semibold">Órdenes</h3>
      {aviso && (
        <p
          role="status"
          className="rounded border border-estado-completado-fg/40 bg-estado-completado p-2 text-sm"
        >
          {aviso}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-error-fg">
          {error}
        </p>
      )}
      {ordenes === null && !error && (
        <div role="status" className="space-y-2">
          <span className="sr-only">Cargando órdenes…</span>
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      )}
      {ordenes?.length === 0 && (
        <EmptyState
          titulo="El paciente no tiene órdenes."
          descripcion="Crea una con «Nueva orden» desde la ficha."
        />
      )}
      <ul className="space-y-2">
        {ordenes?.map((o) => (
          <li
            key={o.orden_id}
            aria-label={`Orden ${o.codigo}`}
            className={`rounded border p-3 text-sm ${o.estado_pago === 'ANULADO' ? 'bg-muted text-muted-foreground' : ''}`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium">
                {o.codigo} · {o.fecha} · {formatearUSD(o.total)}
              </span>
              <span
                className={`rounded px-2 py-0.5 text-xs font-medium ${
                  o.estado_pago === 'ANULADO'
                    ? 'bg-error text-error-fg'
                    : o.estado_pago === 'PAGADO'
                      ? 'bg-estado-completado text-estado-completado-fg'
                      : 'bg-estado-validar text-estado-validar-fg'
                }`}
              >
                {ETIQUETA_ESTADO[o.estado_pago] ?? o.estado_pago}
              </span>
            </div>
            <p>
              {o.estudios
                .map((e) => `${e.servicio} (${ETIQUETA_ESTUDIO[e.estado] ?? e.estado})`)
                .join(', ')}
            </p>
            {o.estudios
              .filter((e) => e.area !== 'LAB' && ['COMPLETADO', 'ENTREGADO'].includes(e.estado))
              .map((e) => (
                <div key={e.id} className="mt-1">
                  <p className="font-medium">Archivos de {e.servicio}</p>
                  <ArchivosEstudio estudioId={e.id} />
                </div>
              ))}
            {o.recibo && (
              <p>
                Recibo {o.recibo}
                {o.estado_pago === 'ANULADO' ? ' (anulado)' : ''}
              </p>
            )}
            {o.anulacion && (
              <p className="mt-1">
                Anulada el {fechaHora(o.anulacion.anulado_at)} por{' '}
                {o.anulacion.anulado_por ?? 'el sistema'}. Motivo: {o.anulacion.motivo}
                {!esCero(o.devuelto) && ` · Devuelto: ${formatearUSD(o.devuelto)}`}
              </p>
            )}
            {o.estado_pago !== 'ANULADO' && (
              <div className="mt-2">
                <ImprimirOrden ordenId={o.orden_id} conRecibo={o.recibo !== null} />
              </div>
            )}
            {o.estado_pago !== 'ANULADO' && telefono !== undefined && (
              <div className="mt-2">
                <EnviarWhatsApp
                  ordenId={o.orden_id}
                  telefono={telefono}
                  conResultados={o.estudios.some((e) =>
                    ['COMPLETADO', 'ENTREGADO'].includes(e.estado),
                  )}
                />
              </div>
            )}
            {o.estado_pago !== 'ANULADO' && anulando?.orden_id !== o.orden_id && (
              <Button
                variant="contorno"
                size="sm"
                className="border-error-fg/40 text-error-fg hover:bg-error"
                type="button"
                onClick={() => {
                  setAviso('')
                  setAnulando(o)
                }}
              >
                Anular
              </Button>
            )}
            {anulando?.orden_id === o.orden_id && (
              <FormAnular orden={o} onAnulada={anulada} onCancelar={() => setAnulando(null)} />
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

function FormAnular({
  orden,
  onAnulada,
  onCancelar,
}: {
  orden: OrdenResumen
  onAnulada: (r: ResultadoAnulacion) => void
  onCancelar: () => void
}) {
  const [motivo, setMotivo] = useState('')
  const [consumo, setConsumo] = useState<ConsumoEstudio[]>([])
  const [usados, setUsados] = useState<Set<string>>(new Set())
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState('')
  const [estadoConsumo, setEstadoConsumo] = useState<'cargando' | 'listo' | 'error'>('cargando')
  const [errorConsumo, setErrorConsumo] = useState('')
  const [intento, setIntento] = useState(0)
  const motivoLimpio = motivo.trim()
  const hayIniciados = orden.estudios.some((e) => !ESTADOS_SIN_INICIAR.includes(e.estado))
  // Con estudios iniciados no se puede anular sin saber qué insumos marcar como merma.
  const consumoPendiente = hayIniciados && estadoConsumo !== 'listo'

  useEffect(() => {
    if (!hayIniciados) return
    let vigente = true
    consumoOrden(orden.orden_id)
      .then((c) => {
        if (!vigente) return
        setConsumo(c)
        setEstadoConsumo('listo')
      })
      .catch((e: unknown) => {
        if (!vigente) return
        setErrorConsumo(mensajeDeError(e))
        setEstadoConsumo('error')
      })
    return () => {
      vigente = false
    }
  }, [hayIniciados, orden.orden_id, intento])

  function reintentarConsumo() {
    setEstadoConsumo('cargando')
    setErrorConsumo('')
    setIntento((n) => n + 1)
  }

  function marcar(c: ConsumoEstudio, marcado: boolean) {
    setUsados((previo) => {
      const nuevo = new Set(previo)
      if (marcado) nuevo.add(claveConsumo(c))
      else nuevo.delete(claveConsumo(c))
      return nuevo
    })
  }

  async function confirmar(e: FormEvent) {
    e.preventDefault()
    if (consumoPendiente) return
    if (!motivoLimpio) {
      setError('Indique el motivo de la anulación.')
      return
    }
    setEnviando(true)
    setError('')
    try {
      const insumosUsados = consumo
        .filter((c) => usados.has(claveConsumo(c)))
        .map((c) => ({ estudio_id: c.estudio_id, insumo_id: c.insumo_id }))
      onAnulada(await anularOrden(orden.orden_id, motivoLimpio, insumosUsados))
    } catch (err) {
      setError(mensajeDeError(err))
      setEnviando(false)
    }
  }

  return (
    <form
      onSubmit={confirmar}
      aria-label={`Anular orden ${orden.codigo}`}
      className="mt-2 space-y-2 rounded border border-error-fg/40 bg-error p-3"
    >
      <p className="font-medium text-error-fg">
        ¿Anular la orden {orden.codigo}? Esta acción no se puede deshacer.
        {!esCero(orden.pagado) &&
          ` Se registrará la devolución de ${formatearUSD(orden.pagado)} en su caja.`}
      </p>
      <label className="block">
        <span className="text-sm">Motivo de la anulación (obligatorio)</span>
        <textarea
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          maxLength={MAX_MOTIVO}
          rows={2}
          required
          autoFocus
          className="mt-1 block w-full rounded border bg-surface p-2"
        />
      </label>
      {consumo.length > 0 && (
        <fieldset className="space-y-1">
          <legend className="text-sm font-medium">
            Insumos consumidos: vuelven al stock salvo los que marque como usados
          </legend>
          {consumo.map((c) => {
            const estudio = orden.estudios.find((e) => e.id === c.estudio_id)
            return (
              <label key={claveConsumo(c)} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={usados.has(claveConsumo(c))}
                  onChange={(e) => marcar(c, e.target.checked)}
                  disabled={enviando}
                  aria-label={`Se usó (merma): ${c.insumo_nombre}${estudio ? ` de ${estudio.servicio}` : ''}`}
                />
                <span>
                  {estudio ? `${estudio.servicio}: ` : ''}
                  {c.insumo_nombre} · {c.cantidad} {c.unidad} · Se usó (merma)
                </span>
              </label>
            )
          })}
        </fieldset>
      )}
      {hayIniciados && estadoConsumo === 'cargando' && (
        <p role="status" className="text-sm text-foreground">
          Cargando los insumos consumidos…
        </p>
      )}
      {hayIniciados && estadoConsumo === 'error' && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-error-fg">
          <span>No se pudieron cargar los insumos consumidos: {errorConsumo}</span>
          <Button
            variant="contorno"
            size="sm"
            className="border-error-fg/40 text-error-fg hover:bg-error"
            type="button"
            onClick={reintentarConsumo}
          >
            Reintentar
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-error-fg">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button
          variant="peligro"
          size="sm"
          type="submit"
          disabled={enviando || !motivoLimpio || consumoPendiente}
        >
          {enviando ? 'Anulando…' : 'Confirmar anulación'}
        </Button>
        <Button variant="contorno" size="sm" type="button" onClick={onCancelar} disabled={enviando}>
          Cancelar
        </Button>
      </div>
    </form>
  )
}
