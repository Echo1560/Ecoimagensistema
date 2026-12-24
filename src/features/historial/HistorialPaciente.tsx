import { Aviso } from '@/components/ui/aviso'
import { EstadoCarga } from '@/components/ui/estado-carga'
import { campoBase } from '@/components/ui/input'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { BadgeEstudio } from '@/components/ui/badge-estado'
import { EstadoCarga } from '@/components/ui/estado-carga'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { mensajeDeError } from '@/lib/errores'
import { formatearFecha, formatearFechaHora } from '@/lib/fechas'
import { Membrete } from '@/features/centro/Membrete'
import { useDatosCentro } from '@/features/centro/useDatosCentro'
import { LeyendaConfidencial } from '@/lib/LeyendaConfidencial'
import { ArchivosEstudio } from '@/features/estudios/ArchivosEstudio'
import { cambiarEstado } from '@/features/estudios/api'
import { listarArchivosEstudios, type ArchivoEstudio } from '@/lib/almacenamiento'
import { TendenciaLab } from './TendenciaLab'
import { historialPaciente, type EstudioHistorial, type OrdenHistorial } from './api'

const AREAS = [
  { codigo: 'LAB', nombre: 'Laboratorio' },
  { codigo: 'ECO', nombre: 'Ecografía' },
  { codigo: 'RX', nombre: 'Radiología Ósea' },
  { codigo: 'DEN', nombre: 'Radiología Dental' },
]

const ETIQUETA_PAGO: Record<string, string> = {
  PENDIENTE: 'Pendiente de pago',
  PAGADO: 'Pagada',
  ANULADO: 'Anulada',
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
  const centro = useDatosCentro()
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
      <div className="hidden print:block">
        <Membrete datos={centro} variante="a4" />
      </div>
      <h3 className="text-lg font-semibold">Historial clínico</h3>
      <div className="flex flex-wrap items-end gap-3 text-sm">
        <label className="flex flex-col gap-1">
          Área
          <select
            value={area}
            onChange={(e) => setArea(e.target.value)}
            className={`${campoBase} min-h-10 w-auto`}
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
            className={`${campoBase} min-h-10 w-auto`}
          />
        </label>
        <label className="flex flex-col gap-1">
          Hasta
          <input
            type="date"
            value={hasta}
            onChange={(e) => setHasta(e.target.value)}
            className={`${campoBase} min-h-10 w-auto`}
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
            className={buttonVariants({ variant: 'contorno', size: 'sm' })}
          >
            Quitar filtros
          </button>
        )}
      </div>
      <TendenciaLab pacienteId={pacienteId} />
      {rangoInvalido && (
        <Aviso tipo="error">La fecha inicial no puede ser posterior a la final.</Aviso>
      )}
      {aviso && <Aviso tipo="exito">{aviso}</Aviso>}
      {error && (
        <Aviso
          tipo="error"
          accion={
            ordenes === null && (
              <button
                type="button"
                className={buttonVariants({ variant: 'contorno', size: 'sm' })}
                onClick={() => setVersion((v) => v + 1)}
              >
                Reintentar
              </button>
            )
          }
        >
          {error}
        </Aviso>
      )}
      {!rangoInvalido && ordenes === null && !error && (
        <EstadoCarga forma="ficha" filas={3} etiqueta="Cargando historial…" />
      )}
      {!rangoInvalido && ordenes?.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {hayFiltros
            ? 'No hay registros con esos filtros.'
            : 'El paciente no tiene historial todavía.'}
        </p>
      )}
      {!rangoInvalido && (
        <ol className="space-y-3 border-l-2 border-border pl-4">
          {ordenes?.map((o) => (
            <li
              key={o.orden_id}
              aria-label={`Historial de la orden ${o.codigo}`}
              className={`space-y-2 text-sm ${o.estado_pago === 'ANULADO' ? 'text-muted-foreground' : ''}`}
            >
              <p className="font-medium">
                {formatearFecha(o.fecha)} · Orden {o.codigo} ·{' '}
                {ETIQUETA_PAGO[o.estado_pago] ?? o.estado_pago}
                {o.anulada_at && ` el ${formatearFechaHora(o.anulada_at)}`}
              </p>
              <ul className="space-y-2">
                {o.estudios.map((e) => (
                  <li key={e.id} className="rounded-lg border bg-card p-3">
                    <p>
                      <span className="font-medium">{e.servicio}</span>{' '}
                      <span className="text-muted-foreground">({e.area})</span> ·{' '}
                      <BadgeEstudio estado={e.estado} />
                    </p>
                    <ul className="mt-1 text-muted-foreground">
                      {hitos(e).map((h) => (
                        <li key={h.texto}>
                          {h.texto}: {formatearFechaHora(h.at)}
                        </li>
                      ))}
                    </ul>
                    {e.tiene_resultados && (
                      <p className="mt-1">
                        <Link
                          to={`/laboratorio/${e.id}`}
                          className="font-medium text-primary underline"
                        >
                          Ver resultados de {e.servicio}
                        </Link>
                      </p>
                    )}
                    {e.tiene_informe && (
                      <p className="mt-1">
                        <Link
                          to={`/informe/${e.id}`}
                          className="font-medium text-primary underline"
                        >
                          Ver informe de {e.servicio}
                        </Link>
                      </p>
                    )}
                    {e.archivos.length > 0 && (
                      <div className="mt-1">
                        <p className="font-medium">Archivos</p>
                        {archivos ? (
                          <ArchivosEstudio estudioId={e.id} archivos={archivos[e.id] ?? []} />
                        ) : (
                          <p className="text-sm text-muted-foreground">Cargando archivos…</p>
                        )}
                      </div>
                    )}
                    {puedeEntregar && e.estado === 'COMPLETADO' && (
                      <button
                        type="button"
                        disabled={entregando === e.id}
                        onClick={() => void entregar(e)}
                        aria-label={`Marcar entregado ${e.servicio}`}
                        className={cn(buttonVariants({ variant: 'contorno', size: 'sm' }), 'mt-2')}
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
