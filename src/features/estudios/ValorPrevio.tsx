import {
  fechaCorta,
  SIMBOLO_TENDENCIA,
  TEXTO_TENDENCIA,
  tendenciaEntre,
  type PuntoPrevio,
} from './resultados'

/**
 * Resultado validado anterior del mismo paciente, con su fecha y una flecha (↑ ↓ =)
 * frente al valor actual. Sin resultado anterior no muestra nada.
 */
export function ValorPrevio({ actual, previo }: { actual: string; previo?: PuntoPrevio }) {
  if (!previo) return null
  const t = actual.trim() === '' ? null : tendenciaEntre(actual, previo)
  return (
    <span className="whitespace-nowrap tabular-nums" data-previo={previo.valor}>
      {previo.valor}{' '}
      <span className="text-muted-foreground">({fechaCorta(previo.validado_at)})</span>
      {t && (
        <>
          {' '}
          <span aria-hidden="true" className="font-bold">
            {SIMBOLO_TENDENCIA[t]}
          </span>
          <span className="sr-only"> {TEXTO_TENDENCIA[t]} respecto al anterior</span>
        </>
      )}
    </span>
  )
}
