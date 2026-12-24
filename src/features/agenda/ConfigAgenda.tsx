import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { campoBase, Input } from '@/components/ui/input'
import { mensajeDeError } from '@/lib/errores'
import { hoyEcuador } from '@/features/pacientes/valores'
import {
  guardarBloqueo,
  guardarHorario,
  listarBloqueos,
  listarHorarios,
  type BloqueoAgenda,
  type HorarioAgenda,
} from './api'
import { DIAS_SEMANA, fechaCorta, horaCorta } from './agenda'

/** Horario por área y bloqueos (feriados). Solo Administrador y Dueño. */
export function ConfigAgenda({ area, onCambio }: { area: string; onCambio: () => void }) {
  const [horarios, setHorarios] = useState<HorarioAgenda[]>([])
  const [bloqueos, setBloqueos] = useState<BloqueoAgenda[]>([])
  const [error, setError] = useState('')
  const [dia, setDia] = useState('1')
  const [inicio, setInicio] = useState('08:00')
  const [fin, setFin] = useState('12:00')
  const [duracion, setDuracion] = useState('30')
  const [fecha, setFecha] = useState('')
  const [bInicio, setBInicio] = useState('')
  const [bFin, setBFin] = useState('')
  const [motivo, setMotivo] = useState('')
  const [todas, setTodas] = useState(false)

  const cargar = useCallback(async () => {
    try {
      const [h, b] = await Promise.all([listarHorarios(area), listarBloqueos(area, hoyEcuador())])
      setHorarios(h)
      setBloqueos(b)
      setError('')
    } catch (e) {
      setError(mensajeDeError(e))
    }
  }, [area])

  useEffect(() => {
    const t = setTimeout(() => void cargar(), 0)
    return () => clearTimeout(t)
  }, [cargar])

  async function guardar(accion: () => Promise<unknown>, exito: string) {
    try {
      await accion()
      toast.success(exito)
      await cargar()
      onCambio()
    } catch (e) {
      toast.error(mensajeDeError(e))
    }
  }

  function enviarHorario(ev: FormEvent) {
    ev.preventDefault()
    void guardar(
      () =>
        guardarHorario({
          area,
          dia: Number(dia),
          inicio,
          fin,
          duracion: Number(duracion),
          activo: true,
        }),
      'Horario guardado',
    )
  }

  function enviarBloqueo(ev: FormEvent) {
    ev.preventDefault()
    if (!fecha || motivo.trim() === '')
      return void toast.error('Indique la fecha y el motivo del bloqueo.')
    void guardar(async () => {
      await guardarBloqueo({
        area: todas ? null : area,
        fecha,
        inicio: bInicio || null,
        fin: bFin || null,
        motivo: motivo.trim(),
        activo: true,
      })
      setMotivo('')
    }, 'Bloqueo guardado')
  }

  const campo = (id: string, etiqueta: string, ...hijo: React.ReactNode[]) => (
    <div>
      <label htmlFor={id} className="block text-sm font-medium">
        {etiqueta}
      </label>
      {hijo}
    </div>
  )

  return (
    <details id="config-agenda" className="rounded-lg border bg-card p-3">
      <summary className="cursor-pointer font-medium">Horario y bloqueos</summary>
      {error && (
        <p role="alert" className="mt-2 rounded-md bg-error p-2 text-sm text-error-fg">
          {error}
        </p>
      )}
      <div className="mt-3 grid gap-6 lg:grid-cols-2">
        <section aria-label="Horario por día" className="space-y-2">
          <h3 className="font-medium">Horario de atención</h3>
          {horarios.length === 0 ? (
            <p className="text-sm text-muted-foreground">Aún no hay horario: no hay cupos.</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {horarios.map((h) => (
                <li key={h.id} className="flex flex-wrap items-center gap-2">
                  <span>
                    {DIAS_SEMANA[h.dia_semana - 1]} {horaCorta(h.hora_inicio)}–
                    {horaCorta(h.hora_fin)} · cupo de {h.duracion_min} min
                    {!h.activo && ' (desactivado)'}
                  </span>
                  <Button
                    size="sm"
                    variant="contorno"
                    aria-label={`${h.activo ? 'Desactivar' : 'Activar'} horario del ${DIAS_SEMANA[h.dia_semana - 1]} ${horaCorta(h.hora_inicio)}`}
                    onClick={() =>
                      void guardar(
                        () =>
                          guardarHorario({
                            id: h.id,
                            area: h.area,
                            dia: h.dia_semana,
                            inicio: h.hora_inicio,
                            fin: h.hora_fin,
                            duracion: h.duracion_min,
                            activo: !h.activo,
                          }),
                        h.activo ? 'Horario desactivado' : 'Horario activado',
                      )
                    }
                  >
                    {h.activo ? 'Desactivar' : 'Activar'}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <form onSubmit={enviarHorario} className="flex flex-wrap items-end gap-2">
            {campo(
              'hor-dia',
              'Día',
              <select
                key="s"
                id="hor-dia"
                value={dia}
                onChange={(e) => setDia(e.target.value)}
                className={`${campoBase} min-h-10 w-auto`}
              >
                {DIAS_SEMANA.map((d, i) => (
                  <option key={d} value={i + 1}>
                    {d}
                  </option>
                ))}
              </select>,
            )}
            {campo(
              'hor-inicio',
              'Desde',
              <Input
                key="i"
                id="hor-inicio"
                type="time"
                value={inicio}
                onChange={(e) => setInicio(e.target.value)}
                className="w-32"
              />,
            )}
            {campo(
              'hor-fin',
              'Hasta',
              <Input
                key="f"
                id="hor-fin"
                type="time"
                value={fin}
                onChange={(e) => setFin(e.target.value)}
                className="w-32"
              />,
            )}
            {campo(
              'hor-dur',
              'Minutos por cupo',
              <Input
                key="d"
                id="hor-dur"
                type="number"
                min={5}
                max={240}
                value={duracion}
                onChange={(e) => setDuracion(e.target.value)}
                className="w-28"
              />,
            )}
            <Button type="submit">Agregar horario</Button>
          </form>
        </section>
        <section aria-label="Bloqueos" className="space-y-2">
          <h3 className="font-medium">Feriados y bloqueos</h3>
          {bloqueos.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sin bloqueos próximos.</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {bloqueos.map((b) => (
                <li key={b.id} className="flex flex-wrap items-center gap-2">
                  <span>
                    {fechaCorta(b.fecha)}
                    {b.hora_inicio
                      ? ` ${horaCorta(b.hora_inicio)}–${horaCorta(b.hora_fin ?? '')}`
                      : ' (día completo)'}{' '}
                    · {b.motivo}
                    {b.area === null && ' · todas las áreas'}
                    {!b.activo && ' (desactivado)'}
                  </span>
                  {b.activo && (
                    <Button
                      size="sm"
                      variant="contorno"
                      aria-label={`Quitar bloqueo del ${fechaCorta(b.fecha)}: ${b.motivo}`}
                      onClick={() =>
                        void guardar(
                          () =>
                            guardarBloqueo({
                              id: b.id,
                              area: b.area,
                              fecha: b.fecha,
                              inicio: b.hora_inicio,
                              fin: b.hora_fin,
                              motivo: b.motivo,
                              activo: false,
                            }),
                          'Bloqueo quitado',
                        )
                      }
                    >
                      Quitar
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
          <form onSubmit={enviarBloqueo} className="flex flex-wrap items-end gap-2">
            {campo(
              'blq-fecha',
              'Fecha',
              <Input
                key="a"
                id="blq-fecha"
                type="date"
                value={fecha}
                onChange={(e) => setFecha(e.target.value)}
                className="w-44"
              />,
            )}
            {campo(
              'blq-inicio',
              'Desde (opcional)',
              <Input
                key="b"
                id="blq-inicio"
                type="time"
                value={bInicio}
                onChange={(e) => setBInicio(e.target.value)}
                className="w-32"
              />,
            )}
            {campo(
              'blq-fin',
              'Hasta (opcional)',
              <Input
                key="c"
                id="blq-fin"
                type="time"
                value={bFin}
                onChange={(e) => setBFin(e.target.value)}
                className="w-32"
              />,
            )}
            {campo(
              'blq-motivo',
              'Motivo',
              <Input
                key="d"
                id="blq-motivo"
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
                className="w-48"
              />,
            )}
            <label className="flex items-center gap-2 pb-2 text-sm">
              <input type="checkbox" checked={todas} onChange={(e) => setTodas(e.target.checked)} />
              Todas las áreas
            </label>
            <Button type="submit">Agregar bloqueo</Button>
          </form>
          <p className="text-xs text-muted-foreground">Sin horas, el bloqueo es de día completo.</p>
        </section>
      </div>
    </details>
  )
}
