const ESTILO: Record<string, { texto: string; clase: string }> = {
  VERDE: { texto: 'Vigente', clase: 'bg-green-100 text-green-900' },
  AMARILLO: { texto: 'Por vencer', clase: 'bg-yellow-100 text-yellow-900' },
  ROJO: { texto: 'Vence pronto', clase: 'bg-red-100 text-red-900' },
  VENCIDO: { texto: 'Vencido', clase: 'bg-slate-800 text-white' },
}

/** Semáforo de caducidad: icono + texto (no depende solo del color). */
export function Semaforo({ valor, icono }: { valor: string | null; icono: string | null }) {
  const estilo = valor ? ESTILO[valor] : undefined
  if (!estilo) return <span className="text-slate-500">—</span>
  return (
    <span className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs ${estilo.clase}`}>
      <span aria-hidden="true">{icono}</span>
      {estilo.texto}
    </span>
  )
}
