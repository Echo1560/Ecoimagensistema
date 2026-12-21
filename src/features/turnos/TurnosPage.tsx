import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ListChecks } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { BadgeEstado } from '@/components/ui/badge-estado'
import { EmptyState } from '@/components/ui/empty-state'
import { campoBase, Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { mensajeDeError } from '@/lib/errores'
import { cn } from '@/lib/utils'
import { CodigoTurno } from './AreaChip'
import { Button } from '@/components/ui/button'
import {
  deshacerNoSePresento,
  listarTurnosDia,
  llamarTurno,
  marcarNoSePresento,
  type TurnoDia,
} from './api'
import {
  armarCola,
  CLASE_AREA,
  AREAS_TURNO,
  contarTurnos,
  ESTADOS_TURNO,
  esperaDe,
  ESTILO_ESTADO_TURNO,
  ETIQUETA_ESTADO_TURNO,
  filtrarTurnos,
  horaTurno,
  llamadoHace,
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

/** Marca el turno de un paciente que vino con cita (TITA-254). El texto siempre lo dice. */
function ConCita({ t }: { t: TurnoDia }) {
  if (!t.con_cita) return null
  return (
    <span className="rounded-full bg-estado-proceso px-2 py-0.5 text-xs font-medium whitespace-nowrap text-estado-proceso-fg">
      Con cita
    </span>
  )
}

/** Minutos de espera; ámbar y rojo llevan además la palabra (el color no es la única señal). */
function EsperaTurno({ t, ahora }: { t: TurnoDia; ahora: number }) {
  const e = esperaDe(t, ahora)
  if (!e) return null
  const texto = e.nivel === 'rojo' ? 'Muy demorado' : e.nivel === 'ambar' ? 'Demorado' : ''
  return (
    <span
      data-espera={e.nivel}
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap tabular-nums',
        e.nivel === 'rojo' && 'bg-error text-error-fg',
        e.nivel === 'ambar' && 'bg-estado-validar text-estado-validar-fg',
        e.nivel === 'normal' && 'bg-estado-pendiente text-estado-pendiente-fg',
      )}
    >
      {e.minutos} min{texto && ` · ${texto}`}
    </span>
  )
}

/** Acciones que llevan a la ficha del paciente en Recepción (cobro, impresión y entrega). */
function AccionesTurno({
  t,
  ahora,
  onLlamar,
}: {
  t: TurnoDia
  ahora: number
  onLlamar: (t: TurnoDia, accion: 'llamar' | 'ausente' | 'deshacer') => void
}) {
  if (t.estado === 'ANULADO') return null
  const ausente = Boolean(t.no_se_presento_at)
  const hace = llamadoHace(t, ahora)
  if (ausente) {
    return (
      <span className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium">No se presentó</span>
        <Button
          variant="contorno"
          size="sm"
          aria-label={`Deshacer «No se presentó» · ${t.turno}`}
          onClick={() => onLlamar(t, 'deshacer')}
        >
          Deshacer
        </Button>
      </span>
    )
  }
  const abrir = (etiqueta: string, visible: boolean, variante: 'principal' | 'contorno') =>
    visible && (
      <Link
        to="/recepcion"
        state={{ pacienteId: t.paciente_id }}
        aria-label={`${etiqueta} · ${t.turno}`}
        className={buttonVariants({ variant: variante, size: 'sm' })}
      >
        {etiqueta}
      </Link>
    )
  return (
    <span className="flex flex-wrap items-center gap-1">
      {hace && (
        <span data-llamado="true" className="text-xs font-medium text-muted-foreground">
          {hace}
        </span>
      )}
      {t.estado !== 'ENTREGADO' && (
        <>
          <Button
            variant="principal"
            size="sm"
            aria-label={`Llamar · ${t.turno}`}
            onClick={() => onLlamar(t, 'llamar')}
          >
            {t.llamado_at ? 'Volver a llamar' : 'Llamar'}
          </Button>
          <Button
            variant="contorno"
            size="sm"
            aria-label={`No se presentó · ${t.turno}`}
            onClick={() => onLlamar(t, 'ausente')}
          >
            No se presentó
          </Button>
        </>
      )}
      {abrir('Cobrar', t.estado === 'POR_PAGAR', 'principal')}
      {abrir('Entregar resultado', t.estado === 'LISTO', 'principal')}
      {abrir('Reimprimir ticket', true, 'contorno')}
    </span>
  )
}

type Accion = (t: TurnoDia, accion: 'llamar' | 'ausente' | 'deshacer') => void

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

function Lista({
  turnos,
  ahora,
  onLlamar,
}: {
  turnos: TurnoDia[]
  ahora: number
  onLlamar: Accion
}) {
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
            <th scope="col" className="px-3 py-2">
              Espera
            </th>
            <th scope="col" className="px-3 py-2">
              Acciones
            </th>
          </tr>
        </thead>
        <tbody>
          {turnos.map((t) => (
            <tr key={t.id} className="border-t align-top">
              <th scope="row" className="px-3 py-2 text-left">
                <CodigoTurno turno={t.turno} area={t.area} />
              </th>
              <td className="px-3 py-2 tabular-nums">{horaTurno(t.hora)}</td>
              <td className="px-3 py-2">
                {nombrePaciente(t)} <ConCita t={t} />
              </td>
              <td className="px-3 py-2">
                <span
                  className={cn('rounded px-1.5 py-0.5 text-xs font-medium', CLASE_AREA[t.area])}
                >
                  {AREAS_TURNO.find((a) => a.codigo === t.area)?.nombre ?? t.area}
                </span>
              </td>
              <td className="px-3 py-2">{(t.servicios ?? []).join(', ')}</td>
              <td className="px-3 py-2">
                <InsigniaTurno estado={t.estado} />
              </td>
              <td className="px-3 py-2">
                <EsperaTurno t={t} ahora={ahora} />
              </td>
              <td className="px-3 py-2">
                <AccionesTurno t={t} ahora={ahora} onLlamar={onLlamar} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function TarjetaCola({
  t,
  ahora,
  siguiente,
  onLlamar,
}: {
  t: TurnoDia
  ahora: number
  siguiente?: boolean
  onLlamar: Accion
}) {
  return (
    <li
      className={cn('rounded-lg border bg-card p-3 shadow-xs', siguiente && 'border-primary')}
      data-siguiente={siguiente ? 'true' : undefined}
    >
      <p className="flex flex-wrap items-center gap-2 font-semibold">
        <CodigoTurno turno={t.turno} area={t.area} />
        {siguiente && <span className="text-xs font-medium text-primary">Siguiente</span>}
        <span className="ml-auto text-xs font-normal text-muted-foreground tabular-nums">
          {horaTurno(t.hora)}
        </span>
      </p>
      <p className="text-sm">
        {nombrePaciente(t)} <ConCita t={t} />
      </p>
      <p className="text-xs text-muted-foreground">{(t.servicios ?? []).join(', ')}</p>
      <p className="mt-1 flex flex-wrap items-center gap-2">
        <EsperaTurno t={t} ahora={ahora} />
        <AccionesTurno t={t} ahora={ahora} onLlamar={onLlamar} />
      </p>
      {(t.estado === 'LISTO' || t.estado === 'ENTREGADO' || t.estado === 'ANULADO') && (
        <p className="mt-1">
          <InsigniaTurno estado={t.estado} />
        </p>
      )}
    </li>
  )
}

function Cola({
  turnos,
  ahora,
  onLlamar,
}: {
  turnos: TurnoDia[]
  ahora: number
  onLlamar: Accion
}) {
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
                  <TarjetaCola key={t.id} t={t} ahora={ahora} onLlamar={onLlamar} />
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
                  <TarjetaCola
                    key={t.id}
                    t={t}
                    ahora={ahora}
                    siguiente={i === 0}
                    onLlamar={onLlamar}
                  />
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
                  <TarjetaCola key={t.id} t={t} ahora={ahora} onLlamar={onLlamar} />
                ))}
              </ul>
            </div>
          )}
          {c.ausentes.length > 0 && (
            <details className="rounded-lg border bg-surface p-2">
              <summary className="cursor-pointer text-sm font-medium">
                No se presentaron ({c.ausentes.length})
              </summary>
              <ul className="mt-2 space-y-2">
                {c.ausentes.map((t) => (
                  <TarjetaCola key={t.id} t={t} ahora={ahora} onLlamar={onLlamar} />
                ))}
              </ul>
            </details>
          )}
          {c.atendidos.length > 0 && (
            <details className="rounded-lg border bg-surface p-2">
              <summary className="cursor-pointer text-sm font-medium">
                Ya atendidos ({c.atendidos.length})
              </summary>
              <ul className="mt-2 space-y-2">
                {c.atendidos.map((t) => (
                  <TarjetaCola key={t.id} t={t} ahora={ahora} onLlamar={onLlamar} />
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
  const [ahora, setAhora] = useState(() => Date.now())

  const cargar = useCallback(async () => {
    try {
      setTurnos(await listarTurnosDia())
      setAhora(Date.now())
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
    // Los minutos de espera avanzan aunque no haya datos nuevos.
    const reloj = setInterval(() => setAhora(Date.now()), 30_000)
    return () => {
      clearTimeout(primera)
      clearInterval(id)
      clearInterval(reloj)
    }
  }, [cargar])

  const [aviso, setAviso] = useState('')
  const accionar = useCallback<Accion>(
    async (t, accion) => {
      setError('')
      try {
        if (accion === 'llamar') {
          await llamarTurno(t.id)
          setAviso(`Turno ${t.turno} llamado.`)
        } else if (accion === 'ausente') {
          await marcarNoSePresento(t.id)
          setAviso(`Turno ${t.turno}: no se presentó.`)
        } else {
          await deshacerNoSePresento(t.id)
          setAviso(`Turno ${t.turno} vuelve a la cola.`)
        }
        await cargar()
      } catch (e) {
        setError(mensajeDeError(e))
      }
    },
    [cargar],
  )

  const c = contarTurnos((turnos ?? []).filter((t) => !t.no_se_presento_at))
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
        {vista === 'lista' && (
          <div className="self-end">
            <button
              type="button"
              aria-pressed={estado === 'LISTO'}
              onClick={() => setEstado(estado === 'LISTO' ? '' : 'LISTO')}
              className={cn(
                'min-h-10 rounded-md border px-3 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none',
                estado === 'LISTO'
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-surface hover:bg-muted',
              )}
            >
              Listos para entregar ({c.listos})
            </button>
          </div>
        )}
      </div>
      <p role="status" className="text-sm font-medium empty:hidden">
        {aviso}
      </p>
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
          <Lista turnos={visibles} ahora={ahora} onLlamar={accionar} />
        ) : (
          <Cola
            turnos={filtrarTurnos(turnos, { area, estado: '', texto })}
            ahora={ahora}
            onLlamar={accionar}
          />
        )}
      </div>
      <p className="text-xs text-muted-foreground">Se actualiza solo cada pocos segundos.</p>
    </div>
  )
}
