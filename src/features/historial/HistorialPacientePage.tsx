import { Link, useParams } from 'react-router-dom'
import { HistorialPaciente } from './HistorialPaciente'

/**
 * Historial del paciente para el técnico y el admin (se llega desde la bandeja y
 * Estudios). La RPC `historial_paciente` limita al técnico a los estudios de su área.
 */
export function HistorialPacientePage() {
  const { pacienteId } = useParams()
  const id = Number(pacienteId)
  const valido = Number.isSafeInteger(id) && id > 0
  return (
    <div className="mx-auto max-w-3xl space-y-3">
      <Link to="/bandeja" className="text-sm font-medium text-emerald-800 underline">
        ← Volver a la bandeja
      </Link>
      {valido ? (
        <HistorialPaciente pacienteId={id} />
      ) : (
        <p role="alert" className="text-sm text-red-700">
          Paciente no válido.
        </p>
      )}
    </div>
  )
}
