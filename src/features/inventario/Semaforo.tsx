const ESTILO: Record<string, { texto: string; clase: string }> = {
  VERDE: { texto: 'Vigente', clase: 'bg-estado-completado text-estado-completado-fg' },
  AMARILLO: { texto: 'Por vencer', clase: 'bg-estado-validar text-estado-validar-fg' },
  ROJO: { texto: 'Vence pronto', clase: 'bg-estado-anulado text-estado-anulado-fg' },
  VENCIDO: { texto: 'Vencido', clase: 'bg-foreground text-background' },
}

/** Semáforo de caducidad: icono + texto (no depende solo del color). */
export function Semaforo({ valor, icono }: { valor: string | null; icono: string | null }) {
  const estilo = valor ? ESTILO[valor] : undefined
  if (!estilo) return <span className="text-muted-foreground">—</span>
  return (
    <span className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs ${estilo.clase}`}>
      <span aria-hidden="true">{icono}</span>
      {estilo.texto}
    </span>
  )
}
