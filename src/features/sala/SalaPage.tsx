import { useEffect, useRef, useState } from 'react'
import { Aviso } from '@/components/ui/aviso'
import { Button } from '@/components/ui/button'
import { EstadoCarga } from '@/components/ui/estado-carga'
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
    // Los tamaños crecen con la pantalla: en una TV de 1920×1080 se lee desde el fondo de la sala.
    <main className="flex min-h-screen flex-col gap-6 bg-background p-4 text-foreground sm:p-8">
      <header className="flex min-h-11 items-center justify-between gap-4">
        <h1 className="text-3xl font-semibold lg:text-5xl">Llamando</h1>
        {!sonido && (
          <Button
            variant="contorno"
            size="lg"
            onClick={() => {
              setSonido(true)
              sonidoActivo.current = true
              onAviso()
            }}
          >
            Activar sonido
          </Button>
        )}
      </header>
      {error && (
        <Aviso tipo="error" className="lg:text-2xl">
          {error}
        </Aviso>
      )}
      {llamados === null ? (
        !error && <EstadoCarga forma="ficha" filas={3} />
      ) : !actual ? (
        <p role="status" className="text-4xl text-muted-foreground lg:text-6xl">
          Aún no hay turnos llamados.
        </p>
      ) : (
        <section aria-label="Turno llamado" aria-live="assertive" className="flex flex-1">
          <div
            data-area={actual.area}
            className={cn(
              'flex flex-1 flex-col items-center justify-center gap-4 rounded-lg p-6 text-center',
              CLASE_AREA[actual.area],
            )}
          >
            <p
              data-testid="sala-actual"
              className="text-[clamp(3rem,min(14vw,22vh),20rem)] leading-none font-extrabold tracking-wide whitespace-nowrap tabular-nums"
            >
              {actual.codigo}
            </p>
            <p className="text-[clamp(2rem,min(5vw,9vh),7rem)] leading-tight font-semibold">
              {nombreArea(actual.area)}
            </p>
            <p className="text-[clamp(1.5rem,min(2.5vw,5vh),4rem)] leading-tight tabular-nums">
              {horaTurno(actual.llamado_at)}
            </p>
          </div>
        </section>
      )}
      {anteriores.length > 0 && (
        <section aria-label="Últimos llamados">
          <h2 className="mb-3 text-2xl font-semibold lg:text-3xl">Últimos llamados</h2>
          <ul className="grid gap-3 md:grid-cols-4">
            {anteriores.map((l) => (
              <li
                key={`${l.codigo}-${l.llamado_at}`}
                data-area={l.area}
                className={cn('rounded-lg p-4 text-center', CLASE_AREA[l.area])}
              >
                <p className="text-[clamp(2rem,min(3.5vw,6vh),5rem)] leading-tight font-bold whitespace-nowrap tabular-nums">
                  {l.codigo}
                </p>
                <p className="text-lg lg:text-3xl">{nombreArea(l.area)}</p>
                <p className="text-base tabular-nums lg:text-2xl">{horaTurno(l.llamado_at)}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  )
}
