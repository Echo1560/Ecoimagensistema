import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CircleX,
  MessageCircle,
  UserX,
} from 'lucide-react'
import { Aviso } from '@/components/ui/aviso'
import { Button } from '@/components/ui/button'
import { CabeceraPagina } from '@/components/ui/cabecera-pagina'
import { Campo } from '@/components/ui/campo'
import { BadgeEstado, type EstadoEstudio } from '@/components/ui/badge-estado'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { DialogoConfirmar } from '@/components/ui/dialogo-confirmar'
import { EmptyState } from '@/components/ui/empty-state'
import { EstadoCarga } from '@/components/ui/estado-carga'
import { campoBase, Input } from '@/components/ui/input'
import { MenuAcciones, type AccionMenu } from '@/components/ui/menu-acciones'
import { ListaPestanas, PanelPestana, Pestana, Pestanas } from '@/components/ui/pestanas'
import { Tabla, type ColumnaTabla } from '@/components/ui/tabla'
import { useAuth } from '@/features/auth/auth-context'
import type { OrdenCreada } from '@/features/ordenes/api'
import { listarServicios, type Servicio } from '@/features/catalogo/api'
import { PacienteForm } from '@/features/pacientes/PacienteForm'
import { hoyEcuador, valoresVacios } from '@/features/pacientes/valores'
import { mensajeDeError } from '@/lib/errores'
import { formatearFechaLarga } from '@/lib/fechas'
import { urlWhatsApp } from '@/lib/whatsapp'
import { cn } from '@/lib/utils'
import {
  cambiarEstadoCita,
  crearOrdenDeCita,
  cuposDelDia,
  listarCitas,
  listarPacientesCitas,
  telefonoPaciente,
  type Cita,
  type Cupo,
} from './api'
import {
  AREAS_AGENDA,
  citaActiva,
  citasPorFecha,
  diasDeSemana,
  ETIQUETA_ESTADO_CITA,
  fechaCorta,
  horaCorta,
  mensajeCita,
  puedeCrearOrden,
  siguientesEstados,
  sumarDias,
} from './agenda'
import { ConfigAgenda } from './ConfigAgenda'
import { FormularioCita } from './FormularioCita'

const ESTILO_ESTADO: Record<string, EstadoEstudio> = {
  AGENDADA: 'pendiente',
  CONFIRMADA: 'en_proceso',
  LLEGO: 'completado',
  NO_ASISTIO: 'por_validar',
  CANCELADA: 'anulado',
}

type Vista = 'dia' | 'semana'

interface Formulario {
  hora: string
  requiereForzar: boolean
  aviso: string
}

interface Datos {
  /** Área, vista y fecha a las que corresponden: nunca se muestran bajo otra fecha. */
  clave: string
  citas: Cita[]
  cupos: Cupo[]
  nombres: Record<number, string>
}

interface Fila {
  hora: string
  cupo: Cupo | null
}

/** Lleva a «Horario y bloqueos», al pie, y lo abre. */
function abrirConfiguracion() {
  const panel = document.getElementById('config-agenda')
  if (!(panel instanceof HTMLDetailsElement)) return
  panel.open = true
  panel.querySelector('summary')?.focus()
}

/** Agenda de citas de Ecografía y Rayos X, por día y por semana (TITA-254). */
export function AgendaPage() {
  const { perfil } = useAuth()
  const navegar = useNavigate()
  const rol = perfil?.rol
  const puedeGestionar = rol === 'admin' || rol === 'dueno' || rol === 'recepcion'
  const puedeConfigurar = rol === 'admin' || rol === 'dueno'

  const [area, setArea] = useState<string>('ECO')
  const [fecha, setFecha] = useState(hoyEcuador)
  const [vista, setVista] = useState<Vista>('dia')
  const [datos, setDatos] = useState<Datos | null>(null)
  const [servicios, setServicios] = useState<Servicio[]>([])
  const [error, setError] = useState('')
  const [formulario, setFormulario] = useState<Formulario | null>(null)
  const [cancelando, setCancelando] = useState<Cita | null>(null)
  const [motivo, setMotivo] = useState('')
  const [registrando, setRegistrando] = useState<Cita | null>(null)

  const dias = useMemo(() => diasDeSemana(fecha), [fecha])
  const desde = vista === 'dia' ? fecha : dias[0]!
  const hasta = vista === 'dia' ? fecha : dias[6]!

  const clave = `${area}|${vista}|${desde}`
  const pedido = useRef(0)

  const cargar = useCallback(async () => {
    const actual = ++pedido.current
    try {
      const [citas, cupos] = await Promise.all([
        listarCitas(area, desde, hasta),
        vista === 'dia' ? cuposDelDia(area, desde) : Promise.resolve<Cupo[]>([]),
      ])
      const ids = [
        ...new Set(citas.map((c) => c.paciente_id).filter((i): i is number => i !== null)),
      ]
      const pacientes = await listarPacientesCitas(ids)
      // Con las flechas se cambia rápido de día: solo vale la última consulta.
      if (actual !== pedido.current) return
      setDatos({
        clave,
        citas,
        cupos,
        nombres: Object.fromEntries(pacientes.map((p) => [p.id, `${p.apellidos} ${p.nombres}`])),
      })
      setError('')
    } catch (e) {
      if (actual === pedido.current) setError(mensajeDeError(e))
    }
  }, [area, desde, hasta, vista, clave])

  useEffect(() => {
    const t = setTimeout(() => void cargar(), 0)
    return () => clearTimeout(t)
  }, [cargar])

  useEffect(() => {
    let vigente = true
    listarServicios()
      .then((s) => vigente && setServicios(s))
      .catch(() => undefined)
    return () => {
      vigente = false
    }
  }, [])

  const vigentes = datos?.clave === clave ? datos : null
  const nombres = vigentes?.nombres ?? {}

  const serviciosArea = servicios.filter((s) => s.area === area && s.activo)
  const nombreServicio = (id: number) => servicios.find((s) => s.id === id)?.nombre ?? 'Servicio'
  const nombreArea = AREAS_AGENDA.find((a) => a.codigo === area)?.nombre ?? area
  const nombreDe = (c: Cita) =>
    c.paciente_id !== null
      ? (nombres[c.paciente_id] ?? 'Paciente')
      : (c.nombre_rapido ?? 'Paciente')

  async function actuar(accion: () => Promise<unknown>, exito: string) {
    try {
      await accion()
      toast.success(exito)
    } catch (e) {
      toast.error(mensajeDeError(e))
    }
    await cargar()
  }

  async function crearOrden(c: Cita, pacienteId?: number) {
    try {
      const orden = (await crearOrdenDeCita(c.id, pacienteId)) as unknown as OrdenCreada
      toast.success('Orden creada. Siga con el cobro.')
      navegar('/recepcion', {
        state: {
          pacienteId: pacienteId ?? c.paciente_id,
          ordenDeCita: { orden, servicioId: c.servicio_id },
        },
      })
    } catch (e) {
      toast.error(mensajeDeError(e))
      await cargar()
    }
  }

  async function recordar(c: Cita) {
    try {
      const tel = c.paciente_id !== null ? await telefonoPaciente(c.paciente_id) : c.telefono_rapido
      const url = tel
        ? urlWhatsApp(
            tel,
            mensajeCita(nombreDe(c), nombreArea, nombreServicio(c.servicio_id), c.fecha, c.hora),
          )
        : null
      if (!url) return void toast.error('El paciente no tiene un celular válido para WhatsApp.')
      window.open(url, '_blank', 'noopener,noreferrer')
    } catch (e) {
      toast.error(mensajeDeError(e))
    }
  }

  function accionesCita(c: Cita) {
    const sig = siguientesEstados(c)
    const et = `${horaCorta(c.hora)} ${nombreDe(c)}`
    const orden = c.orden_id !== null && (
      <span className="rounded bg-muted px-1.5 py-0.5 text-xs">Orden creada</span>
    )
    if (!puedeGestionar) return orden
    const secundarias: AccionMenu[] = []
    if (citaActiva(c))
      secundarias.push({
        etiqueta: 'Recordar por WhatsApp',
        icono: <MessageCircle />,
        alElegir: () => void recordar(c),
      })
    if (sig.includes('NO_ASISTIO'))
      secundarias.push({
        etiqueta: 'No asistió',
        icono: <UserX />,
        alElegir: () =>
          void actuar(() => cambiarEstadoCita(c.id, 'NO_ASISTIO'), 'Marcada como no asistió'),
      })
    if (sig.includes('CANCELADA'))
      secundarias.push({
        etiqueta: 'Cancelar cita',
        icono: <CircleX />,
        peligro: true,
        alElegir: () => {
          setMotivo('')
          setCancelando(c)
        },
      })
    return (
      <span className="flex items-center gap-1 sm:ml-auto">
        {orden}
        {puedeCrearOrden(c) && (
          <Button
            size="sm"
            className="px-2.5"
            aria-label={`Llegó, crear orden · ${et}`}
            onClick={() => (c.paciente_id === null ? setRegistrando(c) : void crearOrden(c))}
          >
            Llegó → Crear orden
          </Button>
        )}
        {sig.includes('CONFIRMADA') && (
          <Button
            size="sm"
            variant="contorno"
            className="px-2.5"
            aria-label={`Confirmar · ${et}`}
            onClick={() =>
              void actuar(() => cambiarEstadoCita(c.id, 'CONFIRMADA'), 'Cita confirmada')
            }
          >
            Confirmar
          </Button>
        )}
        <MenuAcciones registro={et} acciones={secundarias} />
      </span>
    )
  }

  function filaCita(c: Cita) {
    return (
      <div key={c.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 py-1" data-cita={c.id}>
        <span className="font-medium">{nombreDe(c)}</span>
        <span className="text-sm text-muted-foreground">{nombreServicio(c.servicio_id)}</span>
        <BadgeEstado
          estado={ESTILO_ESTADO[c.estado] ?? 'pendiente'}
          etiqueta={ETIQUETA_ESTADO_CITA[c.estado]}
        />
        {c.forzada && (
          <span className="rounded bg-estado-validar px-1.5 py-0.5 text-xs text-estado-validar-fg">
            Forzada
          </span>
        )}
        {c.nota && <span className="text-xs text-muted-foreground">Nota: {c.nota}</span>}
        {accionesCita(c)}
      </div>
    )
  }

  const delPeriodo = vigentes?.citas ?? []
  const cupos = vigentes?.cupos ?? []
  const horasCupo = new Set(cupos.map((c) => horaCorta(c.hora)))
  // Citas forzadas fuera de horario: no tienen cupo, pero se muestran igual.
  const sueltas = delPeriodo.filter((c) => !horasCupo.has(horaCorta(c.hora)))
  const filas: Fila[] = [
    ...cupos.map((q) => ({ hora: horaCorta(q.hora), cupo: q })),
    ...sueltas.map((c) => ({ hora: horaCorta(c.hora), cupo: null })),
  ]
    .sort((a, b) => a.hora.localeCompare(b.hora))
    .filter((f, i, todo) => todo.findIndex((o) => o.hora === f.hora) === i)

  function abrirCupo(cupo: Cupo) {
    setFormulario({
      hora: cupo.hora,
      requiereForzar: cupo.citas > 0 || cupo.bloqueado,
      aviso: cupo.bloqueado
        ? `El cupo está bloqueado (${cupo.motivo_bloqueo ?? 'sin motivo'}).`
        : 'El cupo ya tiene una cita.',
    })
  }

  const porFecha = citasPorFecha(delPeriodo)
  const paso = vista === 'dia' ? 1 : 7
  const unidad = vista === 'dia' ? 'Día' : 'Semana'

  const columnas: ColumnaTabla<Fila>[] = [
    {
      clave: 'hora',
      titulo: 'Hora',
      className: 'font-semibold sm:w-20 whitespace-nowrap tabular-nums',
      celda: (f) => f.hora,
    },
    {
      clave: 'citas',
      titulo: 'Citas',
      // En tarjeta, la cita ocupa todo el ancho y no necesita el nombre de la columna.
      className: 'max-sm:block max-sm:text-left max-sm:[&>span:first-child]:hidden',
      celda: ({ hora, cupo }) => {
        const deHora = delPeriodo.filter((c) => horaCorta(c.hora) === hora)
        return (
          <>
            {deHora.length > 0
              ? deHora.map((c) => filaCita(c))
              : !cupo?.bloqueado && <span className="text-muted-foreground">Libre</span>}
            {cupo?.bloqueado && (
              <span className="text-xs font-medium text-error-fg">
                Bloqueado: {cupo.motivo_bloqueo}
              </span>
            )}
          </>
        )
      },
    },
  ]

  const cuerpo = (dibujar: () => ReactNode) =>
    vigentes ? dibujar() : error ? null : <EstadoCarga etiqueta="Cargando agenda…" />

  return (
    <div className="space-y-4">
      <CabeceraPagina titulo="Agenda de citas" />
      <div className="flex flex-wrap items-end gap-3">
        <Campo etiqueta="Área">
          {(c) => (
            <select
              {...c}
              value={area}
              onChange={(e) => setArea(e.target.value)}
              className={`${campoBase} min-h-10 w-auto`}
            >
              {AREAS_AGENDA.map((a) => (
                <option key={a.codigo} value={a.codigo}>
                  {a.nombre}
                </option>
              ))}
            </select>
          )}
        </Campo>
        <Campo etiqueta="Fecha">
          {(c) => (
            <Input
              {...c}
              type="date"
              value={fecha}
              onChange={(e) => e.target.value && setFecha(e.target.value)}
              className="w-40"
            />
          )}
        </Campo>
        <div className="flex gap-1">
          <Button
            variant="contorno"
            size="icon"
            aria-label={`${unidad} anterior`}
            title={`${unidad} anterior`}
            onClick={() => setFecha(sumarDias(fecha, -paso))}
          >
            <ChevronLeft aria-hidden />
          </Button>
          <Button variant="contorno" onClick={() => setFecha(hoyEcuador())}>
            Hoy
          </Button>
          <Button
            variant="contorno"
            size="icon"
            aria-label={`${unidad} siguiente`}
            title={`${unidad} siguiente`}
            onClick={() => setFecha(sumarDias(fecha, paso))}
          >
            <ChevronRight aria-hidden />
          </Button>
        </div>
      </div>
      <h2 aria-live="polite" className="text-lg font-semibold first-letter:uppercase">
        {vista === 'dia'
          ? formatearFechaLarga(fecha)
          : `Semana del ${fechaCorta(dias[0]!)} al ${fechaCorta(dias[6]!)}`}
      </h2>
      {error && (
        <Aviso
          tipo="error"
          accion={
            <Button variant="contorno" size="sm" onClick={() => void cargar()}>
              Reintentar
            </Button>
          }
        >
          {error}
        </Aviso>
      )}
      <Pestanas value={vista} onValueChange={(v) => setVista(v as Vista)}>
        <ListaPestanas aria-label="Vista de la agenda">
          <Pestana value="dia">Día</Pestana>
          <Pestana value="semana">Semana</Pestana>
        </ListaPestanas>
        <PanelPestana value="dia">
          {cuerpo(() => (
            <Tabla
              titulo="Cupos y citas del día"
              columnas={columnas}
              filas={filas}
              claveFila={(f) => f.hora}
              tarjetas
              acciones={
                puedeGestionar
                  ? ({ hora, cupo }) => {
                      if (!cupo) return null
                      const forzar = cupo.bloqueado || cupo.citas > 0
                      return (
                        <Button
                          size="sm"
                          variant={forzar ? 'fantasma' : 'contorno'}
                          aria-label={`${forzar ? 'Forzar cita' : 'Agendar'} a las ${hora}`}
                          onClick={() => abrirCupo(cupo)}
                        >
                          {forzar ? 'Forzar cita' : 'Agendar'}
                        </Button>
                      )
                    }
                  : undefined
              }
              vacio={
                <EmptyState
                  icono={<CalendarDays aria-hidden="true" />}
                  titulo="No hay cupos este día"
                  descripcion={
                    puedeConfigurar
                      ? `${nombreArea} no tiene horario de citas para este día.`
                      : `${nombreArea} no tiene horario de citas para este día. Pida al administrador que configure el horario.`
                  }
                  accion={
                    puedeConfigurar && (
                      <Button variant="contorno" onClick={abrirConfiguracion}>
                        Configurar el horario
                      </Button>
                    )
                  }
                />
              }
            />
          ))}
        </PanelPestana>
        <PanelPestana value="semana">
          {cuerpo(() => (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              {dias.map((d) => {
                const delaFecha = porFecha[d] ?? []
                return (
                  <section
                    key={d}
                    aria-label={fechaCorta(d)}
                    className={cn(
                      'min-w-0 rounded-lg border bg-card p-3',
                      d === hoyEcuador() && 'border-primary',
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-semibold first-letter:uppercase">{fechaCorta(d)}</h3>
                      <Button
                        size="sm"
                        variant="fantasma"
                        aria-label={`Ver el día ${formatearFechaLarga(d)}`}
                        onClick={() => {
                          setFecha(d)
                          setVista('dia')
                        }}
                      >
                        Ver día
                      </Button>
                    </div>
                    {delaFecha.length === 0 ? (
                      <p className="text-sm text-muted-foreground">Sin citas.</p>
                    ) : (
                      <ul className="space-y-1">
                        {delaFecha.map((c) => (
                          <li key={c.id} className="text-sm wrap-anywhere">
                            <span className="tabular-nums">{horaCorta(c.hora)}</span> ·{' '}
                            {nombreDe(c)}{' '}
                            <BadgeEstado
                              estado={ESTILO_ESTADO[c.estado] ?? 'pendiente'}
                              etiqueta={ETIQUETA_ESTADO_CITA[c.estado]}
                            />
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                )
              })}
            </div>
          ))}
        </PanelPestana>
      </Pestanas>
      {puedeConfigurar && <ConfigAgenda area={area} onCambio={() => void cargar()} />}

      {formulario && (
        <FormularioCita
          area={area}
          fecha={fecha}
          hora={formulario.hora}
          requiereForzar={formulario.requiereForzar}
          avisoCupo={formulario.aviso}
          servicios={serviciosArea}
          onCerrar={() => setFormulario(null)}
          onAgendada={() => {
            setFormulario(null)
            toast.success('Cita agendada')
            void cargar()
          }}
        />
      )}
      <DialogoConfirmar
        abierto={cancelando !== null}
        alCambiar={(abierto) => !abierto && setCancelando(null)}
        titulo="¿Cancelar la cita?"
        descripcion={
          cancelando &&
          `${nombreDe(cancelando)} · ${horaCorta(cancelando.hora)}. El cupo queda libre para otra persona.`
        }
        cancelar="Volver"
        confirmar="Sí, cancelar cita"
        alConfirmar={async () => {
          if (!cancelando) return
          await cambiarEstadoCita(cancelando.id, 'CANCELADA', motivo.trim() || undefined)
          toast.success('Cita cancelada')
          void cargar()
        }}
      >
        <Campo etiqueta="Motivo" opcional>
          {(c) => <Input {...c} value={motivo} onChange={(e) => setMotivo(e.target.value)} />}
        </Campo>
      </DialogoConfirmar>
      {registrando && (
        <Dialog open onOpenChange={(a) => !a && setRegistrando(null)}>
          <DialogContent className="max-h-[90vh] max-w-2xl overflow-auto">
            <DialogHeader>
              <DialogTitle>Registrar al paciente</DialogTitle>
              <DialogDescription>
                La cita fue de registro rápido. Complete la ficha para crear la orden.
              </DialogDescription>
            </DialogHeader>
            <PacienteForm
              inicial={{
                ...valoresVacios(),
                nombres: registrando.nombre_rapido ?? '',
                telefono: registrando.telefono_rapido ?? '',
              }}
              onCancelar={() => setRegistrando(null)}
              onGuardado={(p) => {
                const cita = registrando
                setRegistrando(null)
                void crearOrden(cita, p.id)
              }}
            />
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
