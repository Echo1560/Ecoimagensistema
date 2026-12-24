import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Siren } from 'lucide-react'
import { resumenCriticosHoy, type ResumenCriticos } from './api'

/**
 * Aviso en Inicio (admin y dueño) de los valores críticos de hoy (TITA-243). Rojo si hay
 * estudios sin aviso registrado; si todos tienen aviso, un recordatorio discreto. Sin críticos
 * o si no se pudo consultar (base antigua), no muestra nada.
 */
export function AvisoCriticos() {
  const [r, setR] = useState<ResumenCriticos | null>(null)
  useEffect(() => {
    let vigente = true
    resumenCriticosHoy().then(
      (x) => vigente && setR(x),
      () => undefined,
    )
    return () => {
      vigente = false
    }
  }, [])

  if (!r || r.valores === 0) return null
  const sinAviso = r.estudios_sin_aviso > 0
  return (
    <div
      role={sinAviso ? 'alert' : 'status'}
      data-testid="aviso-criticos"
      data-sin-aviso={sinAviso ? 'true' : 'false'}
      className={
        sinAviso
          ? 'flex items-start gap-3 rounded-md border-2 border-destructive bg-error p-3 text-sm text-error-fg'
          : 'flex items-start gap-3 rounded-md border border-estado-validar-fg/40 bg-estado-validar p-3 text-sm text-estado-validar-fg'
      }
    >
      <Siren aria-hidden className="mt-0.5 size-5 shrink-0" />
      <div className="flex flex-col gap-1">
        <p className="font-semibold">
          {sinAviso
            ? `${r.estudios_sin_aviso} ${r.estudios_sin_aviso === 1 ? 'estudio con valores críticos sin avisar' : 'estudios con valores críticos sin avisar'}`
            : 'Hoy hubo valores críticos, todos avisados'}
        </p>
        <p>
          {r.valores} {r.valores === 1 ? 'valor crítico' : 'valores críticos'} en {r.estudios}{' '}
          {r.estudios === 1 ? 'estudio' : 'estudios'} hoy.
        </p>
        <Link to="/criticos" className="w-fit font-medium underline underline-offset-2">
          Ver valores críticos de hoy
        </Link>
      </div>
    </div>
  )
}
