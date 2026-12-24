import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { campoBase, Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { mensajeDeError } from '@/lib/errores'
import { buscarPacientes, type Paciente } from '@/features/pacientes/api'
import type { Servicio } from '@/features/catalogo/api'
import { agendarCita } from './api'
import { fechaLarga, horaCorta } from './agenda'

interface Props {
  area: string
  fecha: string
  hora: string
  /** El cupo ya tiene cita o está bloqueado: hay que forzar con motivo. */
  requiereForzar: boolean
  avisoCupo: string
  servicios: Servicio[]
  onAgendada: () => void
  onCerrar: () => void
}

/** Alta de cita: paciente existente o registro rápido (nombre y teléfono), servicio y nota. */
export function FormularioCita({
  area,
  fecha,
  hora,
  requiereForzar,
  avisoCupo,
  servicios,
  onAgendada,
  onCerrar,
}: Props) {
  const [rapido, setRapido] = useState(false)
  const [texto, setTexto] = useState('')
  const [encontrados, setEncontrados] = useState<Paciente[] | null>(null)
  const [paciente, setPaciente] = useState<Paciente | null>(null)
  const [nombre, setNombre] = useState('')
  const [telefono, setTelefono] = useState('')
  const [servicioId, setServicioId] = useState('')
  const [nota, setNota] = useState('')
  const [motivo, setMotivo] = useState('')
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)

  async function buscar() {
    if (texto.trim().length < 2) return
    try {
      setEncontrados(await buscarPacientes(texto.trim()))
      setError('')
    } catch (e) {
      setError(mensajeDeError(e))
    }
  }

  async function enviar(ev: FormEvent) {
    ev.preventDefault()
    if (!rapido && !paciente)
      return setError('Busque y elija al paciente, o use el registro rápido.')
    if (rapido && nombre.trim() === '') return setError('Ingrese el nombre del paciente.')
    if (rapido && telefono.trim() === '') return setError('Ingrese el teléfono del paciente.')
    if (!servicioId) return setError('Elija el servicio.')
    if (requiereForzar && motivo.trim() === '')
      return setError('Ingrese el motivo para forzar el cupo.')
    setGuardando(true)
    try {
      await agendarCita({
        area,
        fecha,
        hora,
        servicioId: Number(servicioId),
        pacienteId: rapido ? undefined : paciente!.id,
        nombre: rapido ? nombre.trim() : undefined,
        telefono: rapido ? telefono.trim() : undefined,
        nota: nota.trim() || undefined,
        forzar: requiereForzar || undefined,
        motivo: requiereForzar ? motivo.trim() : undefined,
      })
      onAgendada()
    } catch (e) {
      setError(mensajeDeError(e))
      setGuardando(false)
    }
  }

  return (
    <Dialog open onOpenChange={(a) => !a && onCerrar()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Nueva cita</DialogTitle>
          <DialogDescription>
            {fechaLarga(fecha)} a las {horaCorta(hora)}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={enviar} className="grid gap-3" noValidate>
          {requiereForzar && (
            <p
              role="note"
              className="rounded-md bg-estado-validar p-2 text-sm text-estado-validar-fg"
            >
              {avisoCupo} Para agendar igual, escriba el motivo.
            </p>
          )}
          <div role="group" aria-label="Paciente" className="grid gap-2">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={rapido}
                onChange={(e) => setRapido(e.target.checked)}
              />
              Registro rápido (paciente aún no registrado)
            </label>
            {rapido ? (
              <>
                <div>
                  <label htmlFor="cita-nombre" className="block text-sm font-medium">
                    Nombre
                  </label>
                  <Input
                    id="cita-nombre"
                    value={nombre}
                    onChange={(e) => setNombre(e.target.value)}
                  />
                </div>
                <div>
                  <label htmlFor="cita-telefono" className="block text-sm font-medium">
                    Teléfono
                  </label>
                  <Input
                    id="cita-telefono"
                    inputMode="tel"
                    value={telefono}
                    onChange={(e) => setTelefono(e.target.value)}
                  />
                </div>
              </>
            ) : paciente ? (
              <p className="flex items-center gap-2 text-sm">
                <strong>
                  {paciente.apellidos} {paciente.nombres}
                </strong>
                <Button
                  type="button"
                  variant="fantasma"
                  size="sm"
                  onClick={() => setPaciente(null)}
                >
                  Cambiar
                </Button>
              </p>
            ) : (
              <div className="grid gap-2">
                <label htmlFor="cita-buscar" className="block text-sm font-medium">
                  Buscar paciente (cédula o apellidos)
                </label>
                <div className="flex gap-2">
                  <Input
                    id="cita-buscar"
                    value={texto}
                    onChange={(e) => setTexto(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        void buscar()
                      }
                    }}
                  />
                  <Button type="button" variant="contorno" onClick={() => void buscar()}>
                    Buscar
                  </Button>
                </div>
                {encontrados &&
                  (encontrados.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      Sin resultados. Use el registro rápido.
                    </p>
                  ) : (
                    <ul className="max-h-40 overflow-auto rounded-md border">
                      {encontrados.map((p) => (
                        <li key={p.id}>
                          <button
                            type="button"
                            className="min-h-10 w-full px-3 py-1 text-left text-sm hover:bg-muted"
                            onClick={() => setPaciente(p)}
                          >
                            {p.apellidos} {p.nombres} · {p.identificacion}
                          </button>
                        </li>
                      ))}
                    </ul>
                  ))}
              </div>
            )}
          </div>
          <div>
            <label htmlFor="cita-servicio" className="block text-sm font-medium">
              Servicio
            </label>
            <select
              id="cita-servicio"
              value={servicioId}
              onChange={(e) => setServicioId(e.target.value)}
              className={`${campoBase} min-h-10`}
            >
              <option value="">Elija el servicio</option>
              {servicios.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nombre}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="cita-nota" className="block text-sm font-medium">
              Nota (opcional)
            </label>
            <Textarea id="cita-nota" value={nota} onChange={(e) => setNota(e.target.value)} />
          </div>
          {requiereForzar && (
            <div>
              <label htmlFor="cita-motivo" className="block text-sm font-medium">
                Motivo para forzar el cupo
              </label>
              <Input id="cita-motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
            </div>
          )}
          {error && (
            <p role="alert" className="rounded-md bg-error p-2 text-sm text-error-fg">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="contorno" onClick={onCerrar}>
              Cancelar
            </Button>
            <Button type="submit" disabled={guardando}>
              {requiereForzar ? 'Forzar y agendar' : 'Agendar cita'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
