import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { CalendarDays, MessageCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { BadgeEstado, type EstadoEstudio } from '@/components/ui/badge-estado'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { campoBase, Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/features/auth/auth-context'
import type { OrdenCreada } from '@/features/ordenes/api'
import { listarServicios, type Servicio } from '@/features/catalogo/api'
import { PacienteForm } from '@/features/pacientes/PacienteForm'
import { hoyEcuador, valoresVacios } from '@/features/pacientes/valores'
import { mensajeDeError } from '@/lib/errores'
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
  fechaLarga,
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
  const [cupos, setCupos] = useState<Cupo[]>([])
  const [citas, setCitas] = useState<Cita[] | null>(null)
  const [nombres, setNombres] = useState<Record<number, string>>({})
  const [servicios, setServicios] = useState<Servicio[]>([])
  const [error, setError] = useState('')
  const [formulario, setFormulario] = useState<Formulario | null>(null)
  const [cancelando, setCancelando] = useState<Cita | null>(null)
  const [registrando, setRegistrando] = useState<Cita | null>(null)

  const dias = useMemo(() => diasDeSemana(fecha), [fecha])
  const desde = vista === 'dia' ? fecha : dias[0]!
  const hasta = vista === 'dia' ? fecha : dias[6]!

  const cargar = useCallback(async () => {
    try {
      const lista = await listarCitas(area, desde, hasta)
      const delDia = vista === 'dia' ? await cuposDelDia(area, fecha) : []
      const ids = [
        ...new Set(lista.map((c) => c.paciente_id).filter((i): i is number => i !== null)),
      ]
      const pacientes = await listarPacientesCitas(ids)
      setNombres(Object.fromEntries(pacientes.map((p) => [p.id, `${p.apellidos} ${p.nombres}`])))
      setCupos(delDia)
      setCitas(lista)
      setError('')
    } catch (e) {
      setError(mensajeDeError(e))
    }
  }, [area, desde, hasta, vista, fecha])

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
    return (
      <span className="flex flex-wrap gap-1">
        {c.orden_id !== null && (
          <span className="rounded bg-muted px-1.5 py-0.5 text-xs">Orden creada</span>
        )}
        {puedeGestionar && puedeCrearOrden(c) && (
          <Button
            size="sm"
            aria-label={`Llegó, crear orden · ${et}`}
            onClick={() => (c.paciente_id === null ? setRegistrando(c) : void crearOrden(c))}
          >
            Llegó → Crear orden
          </Button>
        )}
        {puedeGestionar && sig.includes('CONFIRMADA') && (
          <Button
            size="sm"
            variant="contorno"
            aria-label={`Confirmar · ${et}`}
            onClick={() =>
              void actuar(() => cambiarEstadoCita(c.id, 'CONFIRMADA'), 'Cita confirmada')
            }
          >
            Confirmar
          </Button>
        )}
        {puedeGestionar && sig.includes('NO_ASISTIO') && (
          <Button
            size="sm"
            variant="contorno"
            aria-label={`No asistió · ${et}`}
            onClick={() =>
              void actuar(() => cambiarEstadoCita(c.id, 'NO_ASISTIO'), 'Marcada como no asistió')
            }
          >
            No asistió
          </Button>
        )}
        {puedeGestionar && sig.includes('CANCELADA') && (
          <Button
            size="sm"
            variant="contorno"
            aria-label={`Cancelar cita · ${et}`}
            onClick={() => setCancelando(c)}
          >
            Cancelar
          </Button>
        )}
        {puedeGestionar && citaActiva(c) && (
          <Button
            size="sm"
            variant="fantasma"
            aria-label={`Recordar por WhatsApp · ${et}`}
            onClick={() => void recordar(c)}
          >
            <MessageCircle aria-hidden="true" /> Recordar
          </Button>
        )}
      </span>
    )
  }

  function filaCita(c: Cita) {
    return (
      <div key={c.id} className="flex flex-wrap items-center gap-2 py-1" data-cita={c.id}>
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

  const delPeriodo = citas ?? []
  const horasCupo = new Set(cupos.map((c) => horaCorta(c.hora)))
  // Citas forzadas fuera de horario: no tienen cupo, pero se muestran igual.
  const sueltas = delPeriodo.filter((c) => !horasCupo.has(horaCorta(c.hora)))
  const filas = [
    ...cupos.map((q) => ({ hora: horaCorta(q.hora), cupo: q as Cupo | null })),
    ...sueltas.map((c) => ({ hora: horaCorta(c.hora), cupo: null as Cupo | null })),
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

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Agenda de citas</h1>
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="agenda-area" className="block text-sm font-medium">
            Área
          </label>
          <select
            id="agenda-area"
            value={area}
            onChange={(e) => {
              setCitas(null)
              setArea(e.target.value)
            }}
            className={`${campoBase} min-h-10 w-auto`}
          >
            {AREAS_AGENDA.map((a) => (
              <option key={a.codigo} value={a.codigo}>
                {a.nombre}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="agenda-fecha" className="block text-sm font-medium">
            Fecha
          </label>
          <Input
            id="agenda-fecha"
            type="date"
            value={fecha}
            onChange={(e) => e.target.value && setFecha(e.target.value)}
            className="w-44"
          />
        </div>
        <div className="flex gap-2">
          <Button
            variant="contorno"
            onClick={() => setFecha(sumarDias(fecha, vista === 'dia' ? -1 : -7))}
          >
            Anterior
          </Button>
          <Button variant="contorno" onClick={() => setFecha(hoyEcuador())}>
            Hoy
          </Button>
          <Button
            variant="contorno"
            onClick={() => setFecha(sumarDias(fecha, vista === 'dia' ? 1 : 7))}
          >
            Siguiente
          </Button>
        </div>
        <div role="group" aria-label="Vista de la agenda" className="flex gap-2">
          {(['dia', 'semana'] as const).map((v) => (
            <Button
              key={v}
              variant={vista === v ? 'principal' : 'contorno'}
              aria-pressed={vista === v}
              onClick={() => {
                setCitas(null)
                setVista(v)
              }}
            >
              {v === 'dia' ? 'Día' : 'Semana'}
            </Button>
          ))}
        </div>
      </div>
      <h2 className="text-lg font-medium capitalize">
        {vista === 'dia'
          ? fechaLarga(fecha)
          : `Semana del ${fechaCorta(dias[0]!)} al ${fechaCorta(dias[6]!)}`}
      </h2>
      {error && (
        <p role="alert" className="rounded-md bg-error p-3 text-error-fg">
          {error}
        </p>
      )}
      {citas === null && !error ? (
        <div role="status" aria-label="Cargando agenda" className="space-y-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-12" />
          ))}
        </div>
      ) : citas === null ? null : vista === 'dia' ? (
        filas.length === 0 ? (
          <EmptyState
            icono={<CalendarDays aria-hidden="true" />}
            titulo="No hay cupos este día"
            descripcion="El área no atiende por cita ese día, o está bloqueado. Configure el horario abajo."
          />
        ) : (
          <div className="overflow-x-auto rounded-lg border bg-card">
            <table className="w-full text-sm">
              <caption className="sr-only">Cupos y citas del día</caption>
              <thead className="bg-muted text-left">
                <tr>
                  <th scope="col" className="px-3 py-2">
                    Hora
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Citas
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Cupo
                  </th>
                </tr>
              </thead>
              <tbody>
                {filas.map(({ hora, cupo }) => {
                  const deHora = delPeriodo.filter((c) => horaCorta(c.hora) === hora)
                  const forzar = cupo !== null && (cupo.bloqueado || cupo.citas > 0)
                  return (
                    <tr key={hora} className="border-t align-top">
                      <th scope="row" className="px-3 py-2 text-left tabular-nums">
                        {hora}
                      </th>
                      <td className="px-3 py-2">
                        {deHora.length === 0 ? (
                          <span className="text-muted-foreground">Libre</span>
                        ) : (
                          deHora.map((c) => filaCita(c))
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {cupo?.bloqueado && (
                          <span className="mr-2 text-xs font-medium text-error-fg">
                            Bloqueado: {cupo.motivo_bloqueo}
                          </span>
                        )}
                        {puedeGestionar && cupo && (
                          <Button
                            size="sm"
                            variant="contorno"
                            aria-label={`${forzar ? 'Forzar cita' : 'Agendar'} a las ${hora}`}
                            onClick={() => abrirCupo(cupo)}
                          >
                            {forzar ? 'Forzar cita' : 'Agendar'}
                          </Button>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {dias.map((d) => {
            const delaFecha = porFecha[d] ?? []
            return (
              <section
                key={d}
                aria-label={fechaCorta(d)}
                className={cn(
                  'rounded-lg border bg-card p-3',
                  d === hoyEcuador() && 'border-primary',
                )}
              >
                <h3 className="flex items-center justify-between font-medium capitalize">
                  {fechaCorta(d)}
                  <Button
                    size="sm"
                    variant="fantasma"
                    aria-label={`Ver el día ${fechaLarga(d)}`}
                    onClick={() => {
                      setCitas(null)
                      setFecha(d)
                      setVista('dia')
                    }}
                  >
                    Ver día
                  </Button>
                </h3>
                {delaFecha.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Sin citas.</p>
                ) : (
                  <ul className="space-y-1">
                    {delaFecha.map((c) => (
                      <li key={c.id} className="text-sm">
                        <span className="tabular-nums">{horaCorta(c.hora)}</span> · {nombreDe(c)}{' '}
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
      )}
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
      {cancelando && (
        <CancelarCita
          cita={cancelando}
          nombre={nombreDe(cancelando)}
          onCerrar={() => setCancelando(null)}
          onHecho={() => {
            setCancelando(null)
            toast.success('Cita cancelada')
            void cargar()
          }}
        />
      )}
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

function CancelarCita({
  cita,
  nombre,
  onCerrar,
  onHecho,
}: {
  cita: Cita
  nombre: string
  onCerrar: () => void
  onHecho: () => void
}) {
  const [motivo, setMotivo] = useState('')
  const [error, setError] = useState('')
  return (
    <Dialog open onOpenChange={(a) => !a && onCerrar()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Cancelar la cita</DialogTitle>
          <DialogDescription>
            {nombre} · {horaCorta(cita.hora)}
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(ev) => {
            ev.preventDefault()
            cambiarEstadoCita(cita.id, 'CANCELADA', motivo.trim() || undefined)
              .then(onHecho)
              .catch((e) => setError(mensajeDeError(e)))
          }}
        >
          <div>
            <label htmlFor="cancelar-motivo" className="block text-sm font-medium">
              Motivo (opcional)
            </label>
            <Input
              id="cancelar-motivo"
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
            />
          </div>
          {error && (
            <p role="alert" className="rounded-md bg-error p-2 text-sm text-error-fg">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="contorno" onClick={onCerrar}>
              Volver
            </Button>
            <Button type="submit" variant="peligro">
              Cancelar cita
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
