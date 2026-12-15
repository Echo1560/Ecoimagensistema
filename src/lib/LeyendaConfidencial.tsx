/**
 * Leyenda «CONFIDENCIAL» para impresos con datos de identificación del paciente
 * (A.M. 5216, art. 33): va en el margen superior de la primera foja.
 */
export function LeyendaConfidencial({ className = '' }: { className?: string }) {
  return (
    <p
      data-testid="leyenda-confidencial"
      className={`text-center text-[11px] font-bold tracking-[0.3em] text-black uppercase ${className}`}
    >
      CONFIDENCIAL
    </p>
  )
}
