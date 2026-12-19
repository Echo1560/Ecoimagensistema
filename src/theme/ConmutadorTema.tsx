import { Monitor, Moon, Sun } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTema, type Tema } from './theme-context'

const SIGUIENTE: Record<Tema, Tema> = { claro: 'noche', noche: 'sistema', sistema: 'claro' }
const ETIQUETA: Record<Tema, string> = { claro: 'Claro', noche: 'Noche', sistema: 'Sistema' }

/** Interruptor sol / luna / sistema. */
export function ConmutadorTema() {
  const { tema, cambiarTema } = useTema()
  const Icono = tema === 'claro' ? Sun : tema === 'noche' ? Moon : Monitor
  return (
    <Button
      variant="fantasma"
      size="icon"
      onClick={() => cambiarTema(SIGUIENTE[tema])}
      aria-label={`Tema: ${ETIQUETA[tema]}. Cambiar a ${ETIQUETA[SIGUIENTE[tema]]}`}
      title={`Tema: ${ETIQUETA[tema]}`}
    >
      <Icono aria-hidden />
    </Button>
  )
}
