import { useState } from 'react'
import { Siren } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { AvisoCritico } from './api'
import { ETIQUETA_MEDIO, type MedioAviso, type ParametroResultado } from './resultados'

const MEDIOS = Object.keys(ETIQUETA_MEDIO) as MedioAviso[]

/** Hora local del navegador en el formato de `datetime-local` (YYYY-MM-DDTHH:mm). */
function ahoraLocal(): string {
  const d = new Date()
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset())
  return d.toISOString().slice(0, 16)
}

/**
 * Registro de a quién se avisó de los valores críticos (TITA-243). Sin esto el servidor no
 * deja validar ni firmar la corrección. Queda en la auditoría: nombre, medio y hora.
 */
export function AvisoCriticoForm({
  criticos,
  etiquetaConfirmar,
  ocupado,
  onConfirmar,
  onCancelar,
}: {
  criticos: ParametroResultado[]
  etiquetaConfirmar: string
  ocupado: boolean
  onConfirmar: (aviso: AvisoCritico) => void
  onCancelar: () => void
}) {
  const [nombre, setNombre] = useState('')
  const [medio, setMedio] = useState<MedioAviso | ''>('')
  const [hora, setHora] = useState(ahoraLocal)
  const completo = nombre.trim().length >= 2 && medio !== '' && hora !== ''

  return (
    <form
      aria-label="Aviso de valores críticos"
      className="space-y-3 rounded-lg border-2 border-destructive bg-card p-4"
      // Enter en un campo no firma: solo el botón (o Ctrl+Enter, como en el resto de la app).
      onKeyDown={(ev) => {
        if (
          ev.key === 'Enter' &&
          !ev.ctrlKey &&
          !ev.metaKey &&
          ev.target instanceof HTMLInputElement
        )
          ev.preventDefault()
      }}
      onSubmit={(ev) => {
        ev.preventDefault()
        if (!completo) return
        onConfirmar({
          notificadoA: nombre.trim(),
          medio,
          notificadoAt: new Date(hora).toISOString(),
        })
      }}
    >
      <h2 className="flex items-center gap-2 font-semibold text-destructive">
        <Siren aria-hidden className="size-5" /> Hay valores críticos: registre a quién avisó
      </h2>
      <ul className="list-inside list-disc text-sm">
        {criticos.map((p) => (
          <li key={p.codigo}>{p.nombre}</li>
        ))}
      </ul>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1">
          <label htmlFor="critico-nombre" className="block text-sm font-medium">
            Avisó a (nombre)
          </label>
          <Input
            id="critico-nombre"
            className="scroll-mt-32 scroll-mb-72"
            value={nombre}
            maxLength={120}
            required
            autoFocus
            autoComplete="off"
            onChange={(ev) => setNombre(ev.target.value)}
          />
        </div>
        <fieldset className="space-y-1">
          <legend className="text-sm font-medium">Medio</legend>
          <div className="flex flex-wrap gap-3 pt-2 text-sm">
            {MEDIOS.map((m) => (
              <label key={m} className="flex items-center gap-1">
                <input
                  type="radio"
                  name="critico-medio"
                  value={m}
                  checked={medio === m}
                  onChange={() => setMedio(m)}
                />
                {ETIQUETA_MEDIO[m]}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="space-y-1">
          <label htmlFor="critico-hora" className="block text-sm font-medium">
            Hora del aviso
          </label>
          <Input
            id="critico-hora"
            type="datetime-local"
            value={hora}
            max={ahoraLocal()}
            required
            onChange={(ev) => setHora(ev.target.value)}
          />
        </div>
      </div>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={ocupado || !completo}>
          {etiquetaConfirmar}
        </Button>
        <Button type="button" size="sm" variant="contorno" onClick={onCancelar}>
          Cancelar
        </Button>
      </div>
    </form>
  )
}
