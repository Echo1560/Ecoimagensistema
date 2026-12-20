import { useCallback, useEffect, useState } from 'react'
import { ListChecks } from 'lucide-react'
import { BadgeEstado } from '@/components/ui/badge-estado'
import { EmptyState } from '@/components/ui/empty-state'
import { campoBase, Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { mensajeDeError } from '@/lib/errores'
import { cn } from '@/lib/utils'
import { listarTurnosDia, type TurnoDia } from './api'
import {
  armarCola,
  AREAS_TURNO,
  contarTurnos,
  ESTADOS_TURNO,
  ESTILO_ESTADO_TURNO,
  ETIQUETA_ESTADO_TURNO,
  filtrarTurnos,
  horaTurno,
} from './turnos'

/** Cada cuántos milisegundos se vuelve a consultar. Sin Realtime: la instalación local no lo incluye. */
export const INTERVALO_SONDEO_MS = 12_000

function InsigniaTurno({ estado }: { estado: string | null }) {
  const e = estado ?? ''
  return (
    <BadgeEstado
      estado={ESTILO_ESTADO_TURNO[e] ?? 'pendiente'}
      etiqueta={ETIQUETA_ESTADO_TURNO[e] ?? e}
    />
  )
}

function nombrePaciente(t: TurnoDia) {
  return `${t.paciente_apellidos} ${t.paciente_nombres}`
}

function Contador({ etiqueta, valor }: { etiqueta: string; valor: number }) {
  return (
    <div className="rounded-lg border bg-card px-4 py-2 shadow-xs">
      <dt className="text-xs text-muted-foreground">{etiqueta}</dt>
      <dd className="text-2xl font-semibold tabular-nums">{valor}</dd>
    </div>
  )
}

function Lista({ turnos }: { turnos: TurnoDia[] }) {
  if (turnos.length === 0) {
    return (
      <EmptyState
        icono={<ListChecks aria-hidden="true" />}
        titulo="No hay turnos para mostrar"
        descripcion="Cuando se cobre una orden, sus turnos aparecerán aquí."
      />
    )
  }
  return (
    <div className="overflow-x-auto rounded-lg border bg-card">
      <table className="w-full text-sm">
        <caption className="sr-only">Turnos de hoy</caption>
        <thead className="bg-muted text-left">
          <tr>
            <th scope="col" className="px-3 py-2">
              Turno
            </th>
            <th scope="col" className="px-3 py-2">
              Hora
            </th>
            <th scope="col" className="px-3 py-2">
              Paciente
            </th>
            <th scope="col" className="px-3 py-2">
              Área
            </th>
            <th scope="col" className="px-3 py-2">
              Servicios
            </th>
            <th scope="col" className="px-3 py-2">
              Estado
            </th>
          </tr>
        </thead>
        <tbody>
          {turnos.map((t) => (
            <tr key={t.id} className="border-t align-top">
              <th scope="row" className="px-3 py-2 text-left font-semibold">
                {t.turno}
              </th>
              <td className="px-3 py-2 tabular-nums">{horaTurno(t.hora)}</td>
              <td className="px-3 py-2">{nombrePaciente(t)}</td>
              <td className="px-3 py-2">
                {AREAS_TURNO.find((a) => a.codigo === t.area)?.nombre ?? t.area}
              </td>
              <td className="px-3 py-2">{(t.servicios ?? []).join(', ')}</td>
              <td className="px-3 py-2">
                <InsigniaTurno estado={t.estado} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function TarjetaCola({ t, siguiente }: { t: TurnoDia; siguiente?: boolean }) {
  return (
    <li
      className={cn('rounded-lg border bg-card p-3 shadow-xs', siguiente && 'border-primary')}
      data-siguiente={siguiente ? 'true' : undefined}
    >
      <p className="flex flex-wrap items-center gap-2 font-semibold">
        {t.turno}
        {siguiente && <span className="text-xs font-medium text-primary">Siguiente</span>}
        <span className="ml-auto text-xs font-normal text-muted-foreground tabular-nums">
          {horaTurno(t.hora)}
        </span>
      </p>
      <p className="text-sm">{nombrePaciente(t)}</p>
      <p className="text-xs text-muted-foreground">{(t.servicios ?? []).join(', ')}</p>
      {(t.estado === 'LISTO' || t.estado === 'ENTREGADO' || t.estado === 'ANULADO') && (
        <p className="mt-1">
          <InsigniaTurno estado={t.estado} />
        </p>
      )}
    </li>
  )
}

function Cola({ turnos }: { turnos: TurnoDia[] }) {
  const columnas = armarCola(turnos)
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
      {columnas.map((c) => (
        <section key={c.area} aria-label={c.nombre} className="space-y-3">
          <h2 className="font-semibold">
            {c.nombre} <span className="text-xs text-muted-foreground">({c.area})</span>
          </h2>
          <div className="space-y-1">
            <h3 className="text-sm font-medium">En atención ({c.enAtencion.length})</h3>
            {c.enAtencion.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nadie en atención.</p>
            ) : (
              <ul className="space-y-2">
                {c.enAtencion.map((t) => (
                  <TarjetaCola key={t.id} t={t} />
                ))}
              </ul>
            )}
          </div>
          <div className="space-y-1">
            <h3 className="text-sm font-medium">En espera ({c.enEspera.length})</h3>
            {c.enEspera.length === 0 ? (
              <p className="text-sm text-muted-foreground">Sin turnos en espera.</p>
            ) : (
              <ul className="space-y-2">
                {c.enEspera.map((t, i) => (
                  <TarjetaCola key={t.id} t={t} siguiente={i === 0} />
                ))}
              </ul>
            )}
          </div>
          {c.porPagar.length > 0 && (
            <div className="space-y-1">
              <h3 className="text-sm font-medium">Por pagar ({c.porPagar.length})</h3>
              <p className="text-xs font-medium text-estado-validar-fg">
                No se atienden hasta cobrar la orden completa.
              </p>
              <ul className="space-y-2">
                {c.porPagar.map((t) => (
                  <TarjetaCola key={t.id} t={t} />
                ))}
              </ul>
            </div>
          )}
          {c.atendidos.length > 0 && (
            <details className="rounded-lg border bg-surface p-2">
              <summary className="cursor-pointer text-sm font-medium">
                Ya atendidos ({c.atendidos.length})
              </summary>
              <ul className="mt-2 space-y-2">
                {c.atendidos.map((t) => (
                  <TarjetaCola key={t.id} t={t} />
                ))}
              </ul>
            </details>
          )}
        </section>
      ))}
    </div>
  )
}

type Vista = 'lista' | 'cola'

/** Turnos del día de todas las áreas, en lista y en cola (TITA-239). Se actualiza por sondeo. */
export function TurnosPage() {
  const [turnos, setTurnos] = useState<TurnoDia[] | null>(null)
  const [error, setError] = useState('')
  const [vista, setVista] = useState<Vista>('lista')
  const [area, setArea] = useState('')
  const [estado, setEstado] = useState('')
  const [texto, setTexto] = useState('')

  const cargar = useCallback(async () => {
    try {
      setTurnos(await listarTurnosDia())
      setError('')
    } catch (e) {
      setError(mensajeDeError(e))
    }
  }, [])

  useEffect(() => {
    // La carga inicial y el sondeo salen del mismo callback asíncrono.
    const primera = setTimeout(() => void cargar(), 0)
    const id = setInterval(() => {
      if (!document.hidden) void cargar()
    }, INTERVALO_SONDEO_MS)
    return () => {
      clearTimeout(primera)
      clearInterval(id)
    }
  }, [cargar])

  const c = contarTurnos(turnos ?? [])
  const visibles = filtrarTurnos(turnos ?? [], { area, estado, texto })

  const pestana = (v: Vista, etiqueta: string) => (
    <button
      type="button"
      role="tab"
      id={`turnos-tab-${v}`}
      aria-selected={vista === v}
      aria-controls="turnos-panel"
      tabIndex={vista === v ? 0 : -1}
      onClick={() => setVista(v)}
      className={cn(
        'min-h-10 rounded-md px-4 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none',
        vista === v ? 'bg-primary text-primary-foreground' : 'hover:bg-muted',
      )}
    >
      {etiqueta}
    </button>
  )

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Turnos del día</h1>
      <dl className="flex flex-wrap gap-3" aria-label="Resumen de turnos de hoy">
        <Contador etiqueta="Total" valor={c.total} />
        <Contador etiqueta="En espera" valor={c.enEspera} />
        <Contador etiqueta="En atención" valor={c.enAtencion} />
        <Contador etiqueta="Listos" valor={c.listos} />
        <Contador etiqueta="Entregados" valor={c.entregados} />
        {c.porPagar > 0 && <Contador etiqueta="Por pagar" valor={c.porPagar} />}
      </dl>
      <div role="tablist" aria-label="Vista de turnos" className="flex gap-2">
        {pestana('lista', 'Lista')}
        {pestana('cola', 'Cola')}
      </div>
      <div className="flex flex-wrap gap-3">
        <div>
          <label htmlFor="turnos-buscar" className="block text-sm font-medium">
            Buscar
          </label>
          <Input
            id="turnos-buscar"
            type="search"
            value={texto}
            onChange={(ev) => setTexto(ev.target.value)}
            placeholder="Paciente o turno (L-003)"
            className="w-64"
          />
        </div>
        <div>
          <label htmlFor="turnos-area" className="block text-sm font-medium">
            Área
          </label>
          <select
            id="turnos-area"
            value={area}
            onChange={(ev) => setArea(ev.target.value)}
            className={`${campoBase} min-h-10 w-auto`}
          >
            <option value="">Todas las áreas</option>
            {AREAS_TURNO.map((a) => (
              <option key={a.codigo} value={a.codigo}>
                {a.nombre}
              </option>
            ))}
          </select>
        </div>
        {vista === 'lista' && (
          <div>
            <label htmlFor="turnos-estado" className="block text-sm font-medium">
              Estado
            </label>
            <select
              id="turnos-estado"
              value={estado}
              onChange={(ev) => setEstado(ev.target.value)}
              className={`${campoBase} min-h-10 w-auto`}
            >
              <option value="">Todos los estados</option>
              {ESTADOS_TURNO.map((e) => (
                <option key={e.codigo} value={e.codigo}>
                  {e.etiqueta}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
      {error && (
        <p role="alert" className="rounded-md bg-error p-3 text-error-fg">
          {error}
        </p>
      )}
      <div role="tabpanel" id="turnos-panel" aria-labelledby={`turnos-tab-${vista}`}>
        {turnos === null && !error ? (
          <div role="status" aria-label="Cargando turnos" className="space-y-2">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </div>
        ) : turnos === null ? null : vista === 'lista' ? (
          <Lista turnos={visibles} />
        ) : (
          <Cola turnos={filtrarTurnos(turnos, { area, estado: '', texto })} />
        )}
      </div>
      <p className="text-xs text-muted-foreground">Se actualiza solo cada pocos segundos.</p>
    </div>
  )
}
