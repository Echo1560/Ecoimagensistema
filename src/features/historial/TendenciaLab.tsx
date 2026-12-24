import { useContext, useEffect, useState } from 'react'
import { AuthContext } from '@/features/auth/auth-context'
import { tendenciaLabPaciente, type ParametroTendencia } from './api'
import { MiniGrafica } from './MiniGrafica'

/**
 * Tendencia de los parámetros numéricos de laboratorio con 2 o más valores validados.
 * Si no hay nada que mostrar (o el rol no tiene acceso) no pinta nada.
 */
export function TendenciaLab({ pacienteId }: { pacienteId: number }) {
  const [lista, setLista] = useState<ParametroTendencia[]>([])
  // Un técnico de otra área no tiene acceso: ni se pide (sería un 403 en la consola).
  const perfil = useContext(AuthContext)?.perfil
  const sinAcceso = perfil?.rol === 'tecnico' && perfil.area !== 'LAB'
  useEffect(() => {
    if (sinAcceso) return
    let vigente = true
    tendenciaLabPaciente(pacienteId)
      .then((l) => {
        if (vigente) setLista(l)
      })
      .catch(() => {
        if (vigente) setLista([])
      })
    return () => {
      vigente = false
    }
  }, [pacienteId, sinAcceso])
  if (lista.length === 0) return null
  return (
    <section aria-label="Tendencia de laboratorio" className="space-y-2 print:hidden">
      <h4 className="font-semibold">Tendencia de laboratorio</h4>
      <ul className="grid gap-2 sm:grid-cols-2">
        {lista.map((p) => (
          <li key={p.codigo} className="rounded-md border bg-card p-2 text-sm">
            <p className="font-medium">
              {p.nombre}
              {p.unidad ? <span className="text-muted-foreground"> ({p.unidad})</span> : null}
            </p>
            <MiniGrafica nombre={p.nombre} unidad={p.unidad} puntos={p.puntos} />
            <p className="text-muted-foreground">Último: {p.puntos[0]?.valor}</p>
          </li>
        ))}
      </ul>
    </section>
  )
}
