import { Aviso } from '@/components/ui/aviso'
import { CabeceraPagina } from '@/components/ui/cabecera-pagina'
import { FranjaPaciente } from '@/components/ui/franja-paciente'
import { useLocation, useParams } from 'react-router-dom'
import { HistorialPaciente } from './HistorialPaciente'

const ORIGENES: Record<string, string> = {
  '/bandeja': 'Volver a la bandeja',
  '/estudios': 'Volver a estudios',
}

/**
 * Historial del paciente para el técnico y el admin (se llega desde la bandeja y
 * Estudios). La RPC `historial_paciente` limita al técnico a los estudios de su área.
 * "Volver" regresa a la pantalla de origen (`state.origen`); por defecto, la bandeja.
 * El nombre también llega de esa pantalla, que ya lo mostraba: aquí no se consulta nada más.
 */
export function HistorialPacientePage() {
  const { pacienteId } = useParams()
  const { state } = useLocation() as {
    state: { origen?: string; paciente?: { nombre: string; identificacion?: string } } | null
  }
  const id = Number(pacienteId)
  const valido = Number.isSafeInteger(id) && id > 0
  const origen = state?.origen && Object.hasOwn(ORIGENES, state.origen) ? state.origen : '/bandeja'
  return (
    <div className="space-y-4">
      <CabeceraPagina
        className="print:hidden"
        titulo="Historial del paciente"
        volver={{ a: origen, etiqueta: ORIGENES[origen]! }}
      />
      {state?.paciente && <FranjaPaciente {...state.paciente} />}
      {valido ? (
        <HistorialPaciente pacienteId={id} />
      ) : (
        <Aviso tipo="error">Paciente no válido.</Aviso>
      )}
    </div>
  )
}
