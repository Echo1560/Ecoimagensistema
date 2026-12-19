import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { mensajeDeError } from '@/lib/errores'
import { LeyendaConfidencial } from '@/lib/LeyendaConfidencial'
import { ArchivosEstudio } from '@/features/estudios/ArchivosEstudio'
import { cambiarEstado } from '@/features/estudios/api'
import { listarArchivosEstudios, type ArchivoEstudio } from '@/lib/almacenamiento'
import { historialPaciente, type EstudioHistorial, type OrdenHistorial } from './api'

const AREAS = [
  { codigo: 'LAB', nombre: 'Laboratorio' },
  { codigo: 'ECO', nombre: 'Ecografía' },
  { codigo: 'RX', nombre: 'Radiología Ósea' },
  { codigo: 'DEN', nombre: 'Radiología Dental' },
]

const ETIQUETA_ESTUDIO: Record<string, string> = {
  PENDIENTE: 'Pendiente',
  EN_PROCESO: 'En proceso',
  POR_VALIDAR: 'Por validar',
  COMPLETADO: 'Completado',
  ENTREGADO: 'Entregado',
  ANULADO: 'Anulado',
}

const ETIQUETA_PAGO: Record<string, string> = {
  PENDIENTE: 'Pendiente de pago',
  PAGADO: 'Pagada',
  ANULADO: 'Anulada',
}

function fechaHora(iso: string): string {
  return new Date(iso).toLocaleString('es-EC', {
    timeZone: 'America/Guayaquil',
    dateStyle: 'short',
    timeStyle: 'short',
  })
}

/** Hitos del estudio en orden cronológico. */
function hitos(e: EstudioHistorial): { texto: string; at: string }[] {
  const lista: { texto: string; at: string | null }[] = [
    { texto: 'Iniciado', at: e.iniciado_at },
    {
      texto: e.validado_nombre ? `Validado por ${e.validado_nombre}` : 'Validado',
      at: e.validado_at,
    },
    { texto: 'Entregado', at: e.entregado_at },
  ]
  return lista.filter((h): h is { texto: string; at: string } => h.at !== null)
}

/**
 * Historial clínico unificado: línea de tiempo de órdenes con sus estudios, estados,
 * resultados y archivos, filtrable por área y fecha. Cada apertura (y cada cambio de
 * filtros) consulta `historial_paciente`, que registra el acceso al expediente.
 */
export function HistorialPaciente({
  pacienteId,
  puedeEntregar = false,
}: {
  pacienteId: number
  /** Recepción: ve los resultados completados y marca la entrega al paciente (solo lectura). */
  puedeEntregar?: boolean
}) {
  const [area, setArea] = useState('')
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')
  const [ordenes, setOrdenes] = useState<OrdenHistorial[] | null>(null)
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const [entregando, setEntregando] = useState<number | null>(null)
  const [version, setVersion] = useState(0)
  const [archivos, setArchivos] = useState<Record<number, ArchivoEstudio[]> | null>(null)

  async function entregar(e: EstudioHistorial) {
    setEntregando(e.id)
    setError('')
    setAviso('')
    try {
      await cambiarEstado(e.id, 'ENTREGADO')
      setAviso(`${e.servicio} marcado como entregado.`)
      setVersion((v) => v + 1)
    } catch (err) {
      setError(mensajeDeError(err))
    } finally {
      setEntregando(null)
    }
  }

  const rangoInvalido = desde !== '' && hasta !== '' && desde > hasta

  useEffect(() => {
    if (rangoInvalido) return
    let vigente = true
    historialPaciente(pacienteId, { area, desde, hasta })
      .then((lista) => {
        if (!vigente) return
        setOrdenes(lista)
        setArchivos(null) // hasta que lleguen los de esta lista: "Cargando archivos…"
        setError('')
      })
      .catch((e: unknown) => {
        if (vigente) setError(mensajeDeError(e))
      })
    return () => {
      vigente = false
    }
  }, [pacienteId, area, desde, hasta, rangoInvalido, version])

  // Los archivos de todos los estudios mostrados se piden en una sola consulta.
  useEffect(() => {
    if (ordenes === null) return
    const ids = ordenes.flatMap((o) =>
      o.estudios.filter((e) => e.archivos.length > 0).map((e) => e.id),
    )
    let vigente = true
    listarArchivosEstudios(ids)
      .then((porEstudio) => {
        if (vigente) setArchivos(porEstudio)
      })
      .catch((e: unknown) => {
        if (vigente) setError(mensajeDeError(e))
      })
    return () => {
      vigente = false
    }
  }, [ordenes])

  const hayFiltros = area !== '' || desde !== '' || hasta !== ''

  return (
    <section aria-label="Historial clínico" className="space-y-3">
      <LeyendaConfidencial className="hidden print:block" />
      <h3 className="text-lg font-semibold">Historial clínico</h3>
      <div className="flex flex-wrap items-end gap-3 text-sm">
        <label className="flex flex-col gap-1">
          Área
          <select
            value={area}
            onChange={(e) => setArea(e.target.value)}
            className="rounded border px-2 py-1"
          >
            <option value="">Todas</option>
            {AREAS.map((a) => (
              <option key={a.codigo} value={a.codigo}>
                {a.nombre}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          Desde
          <input
            type="date"
            value={desde}
            onChange={(e) => setDesde(e.target.value)}
            className="rounded border px-2 py-1"
          />
        </label>
        <label className="flex flex-col gap-1">
          Hasta
          <input
            type="date"
            value={hasta}
            onChange={(e) => setHasta(e.target.value)}
            className="rounded border px-2 py-1"
          />
        </label>
        {hayFiltros && (
          <button
            type="button"
            onClick={() => {
              setArea('')
              setDesde('')
              setHasta('')
            }}
            className="rounded border px-3 py-1 font-medium hover:bg-slate-100"
          >
            Quitar filtros
          </button>
        )}
      </div>
      {rangoInvalido && (
        <p role="alert" className="text-sm text-red-700">
          La fecha inicial no puede ser posterior a la final.
        </p>
      )}
      {aviso && (
        <p role="status" className="rounded border border-emerald-300 bg-emerald-50 p-2 text-sm">
          {aviso}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      {!rangoInvalido && ordenes === null && !error && (
        <p className="text-sm text-slate-600">Cargando historial…</p>
      )}
      {!rangoInvalido && ordenes?.length === 0 && (
        <p className="text-sm text-slate-600">
          {hayFiltros
            ? 'No hay registros con esos filtros.'
            : 'El paciente no tiene historial todavía.'}
        </p>
      )}
      {!rangoInvalido && (
        <ol className="space-y-3 border-l-2 border-slate-300 pl-4">
          {ordenes?.map((o) => (
            <li
              key={o.orden_id}
              aria-label={`Historial de la orden ${o.codigo}`}
              className={`space-y-2 text-sm ${o.estado_pago === 'ANULADO' ? 'text-slate-600' : ''}`}
            >
              <p className="font-medium">
                {o.fecha} · Orden {o.codigo} · {ETIQUETA_PAGO[o.estado_pago] ?? o.estado_pago}
                {o.anulada_at && ` el ${fechaHora(o.anulada_at)}`}
              </p>
              <ul className="space-y-2">
                {o.estudios.map((e) => (
                  <li key={e.id} className="rounded border bg-surface p-2">
                    <p>
                      <span className="font-medium">{e.servicio}</span>{' '}
                      <span className="text-slate-600">({e.area})</span> ·{' '}
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium">
                        {ETIQUETA_ESTUDIO[e.estado] ?? e.estado}
                      </span>
                    </p>
                    <ul className="mt-1 text-slate-600">
                      {hitos(e).map((h) => (
                        <li key={h.texto}>
                          {h.texto}: {fechaHora(h.at)}
                        </li>
                      ))}
                    </ul>
                    {e.tiene_resultados && (
                      <p className="mt-1">
                        <Link
                          to={`/laboratorio/${e.id}`}
                          className="font-medium text-emerald-800 underline"
                        >
                          Ver resultados de {e.servicio}
                        </Link>
                      </p>
                    )}
                    {e.archivos.length > 0 && (
                      <div className="mt-1">
                        <p className="font-medium">Archivos</p>
                        {archivos ? (
                          <ArchivosEstudio estudioId={e.id} archivos={archivos[e.id] ?? []} />
                        ) : (
                          <p className="text-sm text-slate-600">Cargando archivos…</p>
                        )}
                      </div>
                    )}
                    {puedeEntregar && e.estado === 'COMPLETADO' && (
                      <button
                        type="button"
                        disabled={entregando === e.id}
                        onClick={() => void entregar(e)}
                        aria-label={`Marcar entregado ${e.servicio}`}
                        className="mt-2 rounded border px-3 py-1 font-medium hover:bg-slate-100 disabled:opacity-50"
                      >
                        {entregando === e.id ? 'Guardando…' : 'Marcar entregado'}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
