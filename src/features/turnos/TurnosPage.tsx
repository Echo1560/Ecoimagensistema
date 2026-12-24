import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ListChecks, Printer, UserX } from 'lucide-react'
import { Aviso } from '@/components/ui/aviso'
import { BadgeEstado } from '@/components/ui/badge-estado'
import { BarraFiltros } from '@/components/ui/barra-filtros'
import { Button, buttonVariants } from '@/components/ui/button'
import { CabeceraPagina } from '@/components/ui/cabecera-pagina'
import { Campo } from '@/components/ui/campo'
import { EmptyState } from '@/components/ui/empty-state'
import { EstadoCarga } from '@/components/ui/estado-carga'
import { campoBase } from '@/components/ui/input'
import { MenuAcciones, type AccionMenu } from '@/components/ui/menu-acciones'
import { ListaPestanas, PanelPestana, Pestana, Pestanas } from '@/components/ui/pestanas'
import { Tabla, type ColumnaTabla } from '@/components/ui/tabla'
import { mensajeDeError } from '@/lib/errores'
import { useFiltroUrl } from '@/lib/useFiltroUrl'
import { cn } from '@/lib/utils'
import { CodigoTurno } from './AreaChip'
import {
  deshacerNoSePresento,
  listarTurnosDia,
  llamarTurno,
  marcarNoSePresento,
  type TurnoDia,
} from './api'
import {
  armarCola,
  AREAS_TURNO,
  AUSENTE,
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

type Accion = (t: TurnoDia, accion: 'llamar' | 'ausente' | 'deshacer') => void

/** «Llamar» y la acción que toca, a la vista; lo demás, en «⋯». Siempre en una sola fila. */
function AccionesTurno({ t, onLlamar }: { t: TurnoDia; onLlamar: Accion }) {
  const navegar = useNavigate()
  if (t.estado === 'ANULADO') return null
  if (t.no_se_presento_at) {
    return (
      <Button
        variant="contorno"
        size="sm"
        aria-label={`Deshacer «No se presentó» · ${t.turno}`}
        onClick={() => onLlamar(t, 'deshacer')}
      >
        Deshacer
      </Button>
    )
  }
  // La ficha del paciente en Recepción: ahí se cobra, se entrega y se reimprime.
  const ficha = { pacienteId: t.paciente_id }
  const paso =
    t.estado === 'POR_PAGAR' ? 'Cobrar' : t.estado === 'LISTO' ? 'Entregar resultado' : null
  const enCurso = t.estado !== 'ENTREGADO'
  const secundarias: AccionMenu[] = [
    {
      etiqueta: 'Reimprimir ticket',
      icono: <Printer />,
      alElegir: () => void navegar('/recepcion', { state: ficha }),
    },
  ]
  if (enCurso) {
    secundarias.unshift({
      etiqueta: 'No se presentó',
      icono: <UserX />,
      alElegir: () => onLlamar(t, 'ausente'),
    })
  }
  return (
    <>
      {enCurso && (
        <Button
          variant={paso ? 'contorno' : 'principal'}
          size="sm"
          className="px-2.5"
          aria-label={`${t.llamado_at ? 'Volver a llamar' : 'Llamar'} · ${t.turno}`}
          onClick={() => onLlamar(t, 'llamar')}
        >
          {t.llamado_at ? 'Volver a llamar' : 'Llamar'}
        </Button>
      )}
      {paso && (
        <Link
          to="/recepcion"
          state={ficha}
          aria-label={`${paso} · ${t.turno}`}
          className={cn(buttonVariants({ size: 'sm' }), 'px-2.5')}
        >
          {paso}
        </Link>
      )}
      <MenuAcciones registro={t.turno} acciones={secundarias} />
    </>
  )
}

function nombrePaciente(t: TurnoDia) {
  return `${t.paciente_apellidos} ${t.paciente_nombres}`
}

/**
 * Código, hora y espera en una línea; ninguno se parte. En una tarjeta estrecha, la espera baja
 * entera a la línea siguiente.
 */
function LineaTurno({ t, ahora, enTarjeta }: { t: TurnoDia; ahora: number; enTarjeta?: boolean }) {
  return (
    <span
      className={cn(
        'flex flex-wrap items-center gap-x-2 gap-y-1 whitespace-nowrap',
        !enTarjeta && 'sm:flex-nowrap',
      )}
    >
      <CodigoTurno turno={t.turno} area={t.area} />
      <span className="text-muted-foreground tabular-nums">{horaTurno(t.hora)}</span>
      <EsperaTurno t={t} ahora={ahora} />
    </span>
  )
}

/** Estado del turno y, debajo, hace cuánto se llamó. */
function EstadoTurno({ t, ahora }: { t: TurnoDia; ahora: number }) {
  const hace = t.no_se_presento_at || t.estado === 'ANULADO' ? null : llamadoHace(t, ahora)
  return (
    <span className="inline-flex flex-col items-start gap-0.5 max-sm:items-end">
      {t.no_se_presento_at ? (
        <BadgeEstado estado="por_validar" etiqueta="No se presentó" />
      ) : (
        <InsigniaTurno estado={t.estado} />
      )}
      {hace && (
        <span data-llamado="true" className="text-xs text-muted-foreground tabular-nums">
          {hace}
        </span>
      )}
    </span>
  )
}

/** Contador que filtra la lista al pulsarlo; la cifra no se anima. */
function Contador({
  etiqueta,
  valor,
  activo,
  alPulsar,
}: {
  etiqueta: string
  valor: number
  activo: boolean
  alPulsar: () => void
}) {
  return (
    <button
      type="button"
      aria-pressed={activo}
      onClick={alPulsar}
      className={cn(
        'flex flex-col rounded-lg border bg-card px-4 py-2 text-left shadow-xs transition-colors max-sm:px-3 max-sm:py-1 duration-rapido ease-estandar hover:bg-muted',
        activo && 'border-primary bg-primary/10 ring-1 ring-primary hover:bg-primary/10',
      )}
    >
      <span className="text-xs text-muted-foreground">{etiqueta}</span>
      <span className="text-2xl font-semibold tabular-nums">{valor}</span>
    </button>
  )
}

/** En tarjeta, la primera línea no lleva el nombre de la columna: ocupa todo el ancho. */
const SIN_ROTULO = 'max-sm:[&>span:first-child]:hidden'

/**
 * Entre 1024 y 1280 px, un turno con todo a la vista («Volver a llamar» y «Entregar resultado») no
 * cabe: la tabla se desplaza en su caja, y por eso ahí la cabecera no puede ser fija.
 */
const CAJA_ESTRECHA = 'lg:max-xl:overflow-x-auto! lg:max-xl:[&_th]:static!'

function Lista({
  turnos,
  hayFiltros,
  ahora,
  destello,
  onLlamar,
}: {
  turnos: TurnoDia[]
  hayFiltros: boolean
  ahora: number
  destello: number | null
  onLlamar: Accion
}) {
  const columnas: ColumnaTabla<TurnoDia>[] = [
    {
      clave: 'turno',
      titulo: 'Turno, hora y espera',
      className: SIN_ROTULO,
      celda: (t) => <LineaTurno t={t} ahora={ahora} />,
    },
    {
      clave: 'paciente',
      titulo: 'Paciente',
      celda: (t) => (
        <>
          {nombrePaciente(t)} <ConCita t={t} />
        </>
      ),
    },
    {
      clave: 'area',
      titulo: 'Área y servicios',
      celda: (t) => (
        <>
          <span className="block text-xs font-medium">
            {AREAS_TURNO.find((a) => a.codigo === t.area)?.nombre ?? t.area}
          </span>
          <span className="block text-muted-foreground">{(t.servicios ?? []).join(', ')}</span>
        </>
      ),
    },
    {
      clave: 'estado',
      titulo: 'Estado',
      className: 'whitespace-nowrap',
      celda: (t) => <EstadoTurno t={t} ahora={ahora} />,
    },
  ]
  return (
    <Tabla
      titulo="Turnos de hoy"
      columnas={columnas}
      filas={turnos}
      claveFila={(t) => t.id}
      datosFila={(t) => ({ 'data-turno': String(t.id) })}
      claseFila={(t) => (t.id === destello ? 'animate-resaltar' : undefined)}
      acciones={(t) => <AccionesTurno t={t} onLlamar={onLlamar} />}
      tarjetas
      className={CAJA_ESTRECHA}
      vacio={
        hayFiltros ? (
          <EmptyState
            icono={<ListChecks aria-hidden="true" />}
            titulo="Ningún turno coincide con estos filtros"
            descripcion="Pruebe con otra búsqueda o pulse «Limpiar»."
          />
        ) : (
          <EmptyState
            icono={<ListChecks aria-hidden="true" />}
            titulo="No hay turnos para mostrar"
            descripcion="Cuando se cobre una orden, sus turnos aparecerán aquí."
          />
        )
      }
    />
  )
}

interface PropsCola {
  ahora: number
  destello: number | null
  onLlamar: Accion
}

function TarjetaCola({
  t,
  ahora,
  siguiente,
  destello,
  onLlamar,
}: PropsCola & { t: TurnoDia; siguiente?: boolean }) {
  const conEstado =
    t.llamado_at ||
    t.no_se_presento_at ||
    ['LISTO', 'ENTREGADO', 'ANULADO'].includes(t.estado ?? '')
  return (
    <li
      className={cn(
        'rounded-lg border bg-card p-3 shadow-xs',
        siguiente && 'border-primary',
        t.id === destello && 'animate-resaltar',
      )}
      data-turno={t.id}
      data-siguiente={siguiente ? 'true' : undefined}
    >
      {siguiente && <p className="mb-1 text-xs font-medium text-primary">Siguiente</p>}
      <LineaTurno t={t} ahora={ahora} enTarjeta />
      <p className="mt-1 text-sm break-words">
        {nombrePaciente(t)} <ConCita t={t} />
      </p>
      <p className="text-xs break-words text-muted-foreground">{(t.servicios ?? []).join(', ')}</p>
      {conEstado && (
        <div className="mt-1">
          <EstadoTurno t={t} ahora={ahora} />
        </div>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-1 empty:hidden">
        <AccionesTurno t={t} onLlamar={onLlamar} />
      </div>
    </li>
  )
}

function Cola({ turnos, ...comunes }: PropsCola & { turnos: TurnoDia[] }) {
  const columnas = armarCola(turnos)
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
      {columnas.map((c) => (
        <section key={c.area} aria-label={c.nombre} className="min-w-0 space-y-3">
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
                  <TarjetaCola key={t.id} t={t} {...comunes} />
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
                  <TarjetaCola key={t.id} t={t} siguiente={i === 0} {...comunes} />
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
                  <TarjetaCola key={t.id} t={t} {...comunes} />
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
                  <TarjetaCola key={t.id} t={t} {...comunes} />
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
                  <TarjetaCola key={t.id} t={t} {...comunes} />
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

const FILTROS_ESTADO = [...ESTADOS_TURNO.map((e) => e.codigo), AUSENTE]

/** Un menú abierto en la pantalla: el sondeo espera para no moverlo ni cerrarlo. */
const hayMenuAbierto = () => document.querySelector('[role="menu"][data-state="open"]') !== null

/** Turno de la fila o tarjeta que tiene el foco. */
const turnoConFoco = () =>
  document.activeElement?.closest<HTMLElement>('[data-turno]')?.dataset.turno ?? null

/** Turnos del día de todas las áreas, en lista y en cola (TITA-239). Se actualiza por sondeo. */
export function TurnosPage() {
  const [turnos, setTurnos] = useState<TurnoDia[] | null>(null)
  const [errorCarga, setErrorCarga] = useState('')
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const [vista, setVista] = useState<Vista>('lista')
  const [area, setArea] = useState('')
  const [estado, setEstado] = useFiltroUrl('estado', FILTROS_ESTADO)
  const [texto, setTexto] = useState('')
  const [ahora, setAhora] = useState(() => Date.now())
  const [destello, setDestello] = useState<number | null>(null)
  const contenido = useRef<HTMLDivElement>(null)
  const focoEn = useRef<string | null>(null)
  const pedidos = useRef({ ultimo: 0, aplicado: 0 })
  const enCurso = useRef(new Set<number>())

  const cargar = useCallback(async (automatica = false) => {
    const pedido = ++pedidos.current.ultimo
    try {
      const lista = await listarTurnosDia()
      // Una respuesta atrasada no pisa a otra más nueva.
      if (pedido < pedidos.current.aplicado || (automatica && hayMenuAbierto())) return
      pedidos.current.aplicado = pedido
      focoEn.current = turnoConFoco()
      setTurnos(lista)
      setAhora(Date.now())
      setErrorCarga('')
    } catch (e) {
      if (pedido >= pedidos.current.aplicado) setErrorCarga(mensajeDeError(e))
    }
  }, [])

  // Si el turno con el foco cambió de sitio o perdió ese botón, el foco lo sigue.
  useLayoutEffect(() => {
    const id = focoEn.current
    focoEn.current = null
    if (id === null || (document.activeElement && document.activeElement !== document.body)) return
    const destino =
      contenido.current?.querySelector<HTMLElement>(
        `[data-turno="${id}"] :is(button, a):not(:disabled)`,
      ) ?? contenido.current
    destino?.focus({ preventScroll: true })
  }, [turnos])

  useEffect(() => {
    // La carga inicial y el sondeo salen del mismo callback asíncrono.
    const primera = setTimeout(() => void cargar(), 0)
    const id = setInterval(() => {
      if (!document.hidden && !hayMenuAbierto()) void cargar(true)
    }, INTERVALO_SONDEO_MS)
    // Los minutos de espera avanzan aunque no haya datos nuevos.
    const reloj = setInterval(() => setAhora(Date.now()), 30_000)
    return () => {
      clearTimeout(primera)
      clearInterval(id)
      clearInterval(reloj)
    }
  }, [cargar])

  const accionar = useCallback<Accion>(
    async (t, accion) => {
      if (enCurso.current.has(t.id)) return
      enCurso.current.add(t.id)
      setError('')
      try {
        if (accion === 'llamar') {
          await llamarTurno(t.id)
          setAviso(`Turno ${t.turno} llamado.`)
          setDestello(t.id)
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
      } finally {
        enCurso.current.delete(t.id)
      }
    },
    [cargar],
  )

  const c = contarTurnos(turnos ?? [])
  const contadores = [
    { codigo: '', etiqueta: 'Total', valor: c.total },
    { codigo: 'EN_ESPERA', etiqueta: 'En espera', valor: c.enEspera },
    { codigo: 'EN_ATENCION', etiqueta: 'En atención', valor: c.enAtencion },
    { codigo: 'LISTO', etiqueta: 'Listos para entregar', valor: c.listos },
    { codigo: 'ENTREGADO', etiqueta: 'Entregados', valor: c.entregados },
    { codigo: 'POR_PAGAR', etiqueta: 'Por pagar', valor: c.porPagar, soloSiHay: true },
    { codigo: AUSENTE, etiqueta: 'No se presentaron', valor: c.ausentes, soloSiHay: true },
  ].filter((k) => !k.soloSiHay || k.valor > 0 || k.codigo === estado)

  // La cola ya separa por estado: ese filtro es solo de la lista.
  const enLista = vista === 'lista'
  const visibles = filtrarTurnos(turnos ?? [], { area, estado: enLista ? estado : '', texto })
  const hayFiltros = texto !== '' || area !== '' || (enLista && estado !== '')

  function filtrarPor(codigo: string) {
    setEstado(enLista && estado === codigo ? '' : codigo)
    setVista('lista')
  }

  const comunes = { ahora, destello, onLlamar: accionar }
  const cuerpo = (dibujar: () => ReactNode) =>
    turnos !== null ? dibujar() : errorCarga ? null : <EstadoCarga etiqueta="Cargando turnos…" />

  return (
    <div className="space-y-4">
      <CabeceraPagina titulo="Turnos del día" ayuda="Se actualiza solo cada pocos segundos." />
      <div role="group" aria-label="Resumen de turnos de hoy" className="flex flex-wrap gap-2">
        {contadores.map((k) => (
          <Contador
            key={k.codigo}
            etiqueta={k.etiqueta}
            valor={k.valor}
            activo={enLista && estado === k.codigo}
            alPulsar={() => filtrarPor(k.codigo)}
          />
        ))}
      </div>
      <BarraFiltros
        busqueda={{
          etiqueta: 'Buscar',
          valor: texto,
          alCambiar: setTexto,
          placeholder: 'Paciente o turno (L-003)',
        }}
        activos={hayFiltros}
        alLimpiar={() => {
          setTexto('')
          setArea('')
          setEstado('')
        }}
        resultados={
          turnos === null
            ? undefined
            : `${visibles.length} ${visibles.length === 1 ? 'turno' : 'turnos'}`
        }
      >
        <Campo etiqueta="Área">
          {(p) => (
            <select
              {...p}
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
          )}
        </Campo>
        {enLista && (
          <Campo etiqueta="Estado">
            {(p) => (
              <select
                {...p}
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
                <option value={AUSENTE}>No se presentó</option>
              </select>
            )}
          </Campo>
        )}
      </BarraFiltros>
      <p role="status" className="text-sm font-medium empty:hidden">
        {aviso}
      </p>
      {error && <Aviso tipo="error">{error}</Aviso>}
      {errorCarga && (
        <Aviso
          tipo="error"
          accion={
            <Button variant="contorno" size="sm" onClick={() => void cargar()}>
              Reintentar
            </Button>
          }
        >
          {errorCarga}
        </Aviso>
      )}
      <Pestanas value={vista} onValueChange={(v) => setVista(v as Vista)}>
        <ListaPestanas aria-label="Vista de turnos">
          <Pestana value="lista">Lista</Pestana>
          <Pestana value="cola">Cola</Pestana>
        </ListaPestanas>
        <div
          ref={contenido}
          tabIndex={-1}
          className="outline-none"
          onAnimationEnd={(e) => {
            if (e.animationName === 'resaltar') setDestello(null)
          }}
        >
          <PanelPestana value="lista">
            {cuerpo(() => (
              <Lista turnos={visibles} hayFiltros={hayFiltros} {...comunes} />
            ))}
          </PanelPestana>
          <PanelPestana value="cola">
            {cuerpo(() => (
              <Cola turnos={visibles} {...comunes} />
            ))}
          </PanelPestana>
        </div>
      </Pestanas>
    </div>
  )
}
