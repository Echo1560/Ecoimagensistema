import { Link, useLocation, useParams } from 'react-router-dom'
import { HistorialPaciente } from './HistorialPaciente'

const ORIGENES: Record<string, string> = {
  '/bandeja': '← Volver a la bandeja',
  '/estudios': '← Volver a estudios',
}

/**
 * Historial del paciente para el técnico y el admin (se llega desde la bandeja y
 * Estudios). La RPC `historial_paciente` limita al técnico a los estudios de su área.
 * "Volver" regresa a la pantalla de origen (`state.origen`); por defecto, la bandeja.
 */
export function HistorialPacientePage() {
  const { pacienteId } = useParams()
  const { state } = useLocation() as { state: { origen?: string } | null }
  const id = Number(pacienteId)
  const valido = Number.isSafeInteger(id) && id > 0
  const origen = state?.origen && Object.hasOwn(ORIGENES, state.origen) ? state.origen : '/bandeja'
  return (
    <div className="mx-auto max-w-3xl space-y-3">
      <Link to={origen} className="text-sm font-medium text-primary underline">
        {ORIGENES[origen]}
      </Link>
      {valido ? (
        <HistorialPaciente pacienteId={id} />
      ) : (
        <p role="alert" className="rounded-md bg-error p-2 text-sm text-error-fg">
          Paciente no válido.
        </p>
      )}
    </div>
  )
}
