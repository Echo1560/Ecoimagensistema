import { useEffect, useRef, useState } from 'react'
import { listarSala, type LlamadoSala } from '@/features/turnos/api'
import { CLASE_AREA, AREAS_TURNO, horaTurno } from '@/features/turnos/turnos'
import { mensajeDeError } from '@/lib/errores'
import { cn } from '@/lib/utils'

/** Sondeo de la pantalla de sala: sin Realtime, funciona en la instalación local. */
export const INTERVALO_SALA_MS = 4_000

/** Aviso de dos notas con Web Audio (sin archivos externos). Silencioso si el navegador no lo permite. */
export function sonarAviso(): void {
  try {
    const Ctx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctx) return
    const ctx = new Ctx()
    const nota = (frecuencia: number, inicio: number) => {
      const osc = ctx.createOscillator()
      const ganancia = ctx.createGain()
      osc.frequency.value = frecuencia
      ganancia.gain.setValueAtTime(0.0001, ctx.currentTime + inicio)
      ganancia.gain.exponentialRampToValueAtTime(0.4, ctx.currentTime + inicio + 0.02)
      ganancia.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + inicio + 0.45)
      osc.connect(ganancia).connect(ctx.destination)
      osc.start(ctx.currentTime + inicio)
      osc.stop(ctx.currentTime + inicio + 0.5)
    }
    nota(880, 0)
    nota(660, 0.3)
    setTimeout(() => void ctx.close(), 1500)
  } catch {
    /* sin audio: la pantalla sigue mostrando el llamado */
  }
}

/** Pantalla para la TV de la sala de espera: solo código, área y hora; nunca nombres. */
export function SalaPage({ onAviso = sonarAviso }: { onAviso?: () => void }) {
  const [llamados, setLlamados] = useState<LlamadoSala[] | null>(null)
  const [error, setError] = useState('')
  const [sonido, setSonido] = useState(false)
  const ultimo = useRef<string | null | undefined>(undefined)
  const avisar = useRef(onAviso)
  const sonidoActivo = useRef(false)
  useEffect(() => {
    avisar.current = onAviso
    sonidoActivo.current = sonido
  })

  useEffect(() => {
    let vigente = true
    const cargar = async () => {
      try {
        const l = await listarSala()
        if (!vigente) return
        setLlamados(l)
        setError('')
        const marca = l[0] ? `${l[0].codigo}|${l[0].llamado_at}` : null
        // La primera carga fija la referencia: solo suena lo que se llama después.
        if (ultimo.current !== undefined && marca && marca !== ultimo.current) {
          if (sonidoActivo.current) avisar.current()
        }
        ultimo.current = marca
      } catch (e) {
        if (vigente) setError(mensajeDeError(e))
      }
    }
    const primera = setTimeout(() => void cargar(), 0)
    const id = setInterval(() => void cargar(), INTERVALO_SALA_MS)
    return () => {
      vigente = false
      clearTimeout(primera)
      clearInterval(id)
    }
  }, [])

  const actual = llamados?.[0]
  const anteriores = (llamados ?? []).slice(1)
  const nombreArea = (a: string) => AREAS_TURNO.find((x) => x.codigo === a)?.nombre ?? a

  return (
    <main className="flex min-h-screen flex-col gap-6 bg-background p-8 text-foreground">
      <header className="flex items-center justify-between">
        <h1 className="text-3xl font-semibold">Llamando</h1>
        {!sonido && (
          <button
            type="button"
            onClick={() => {
              setSonido(true)
              sonidoActivo.current = true
              onAviso()
            }}
            className="min-h-10 rounded-md border bg-surface px-4 text-sm font-medium focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            Activar sonido
          </button>
        )}
      </header>
      {error && (
        <p role="alert" className="rounded-md bg-error p-3 text-error-fg">
          {error}
        </p>
      )}
      {llamados === null ? (
        <p role="status" className="text-2xl text-muted-foreground">
          Cargando…
        </p>
      ) : !actual ? (
        <p role="status" className="text-4xl text-muted-foreground">
          Aún no hay turnos llamados.
        </p>
      ) : (
        <section aria-label="Turno llamado" aria-live="assertive">
          <div
            data-area={actual.area}
            className={cn(
              'flex flex-col items-center gap-4 rounded-3xl p-12 text-center',
              CLASE_AREA[actual.area],
            )}
          >
            <p
              data-testid="sala-actual"
              className="text-9xl font-extrabold tracking-wider tabular-nums"
            >
              {actual.codigo}
            </p>
            <p className="text-5xl font-semibold">{nombreArea(actual.area)}</p>
            <p className="text-2xl tabular-nums">{horaTurno(actual.llamado_at)}</p>
          </div>
        </section>
      )}
      {anteriores.length > 0 && (
        <section aria-label="Últimos llamados">
          <h2 className="mb-3 text-2xl font-semibold">Últimos llamados</h2>
          <ul className="grid gap-3 md:grid-cols-4">
            {anteriores.map((l) => (
              <li
                key={`${l.codigo}-${l.llamado_at}`}
                data-area={l.area}
                className={cn('rounded-xl p-4 text-center', CLASE_AREA[l.area])}
              >
                <p className="text-4xl font-bold tabular-nums">{l.codigo}</p>
                <p className="text-lg">{nombreArea(l.area)}</p>
                <p className="text-sm tabular-nums">{horaTurno(l.llamado_at)}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  )
}
