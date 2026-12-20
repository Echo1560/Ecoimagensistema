import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { Loader2, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { mensajeDeError } from '@/lib/errores'
import { buscarPacientes, type Paciente } from '@/features/pacientes/api'
import type { Rol } from '@/features/auth/permisos'

/** Recepción abre la ficha; el técnico (sin acceso a Recepción) abre el historial. */
function rutaDePaciente(rol: Rol, p: Paciente): { to: string; state?: unknown } {
  return rol === 'tecnico'
    ? { to: `/pacientes/${p.id}/historial` }
    : { to: '/recepcion', state: { paciente: p } }
}

/** Buscador global de pacientes (cédula o nombre), con Ctrl+K desde cualquier pantalla. */
export function BuscadorGlobal({ rol }: { rol: Rol }) {
  const navegar = useNavigate()
  const { pathname } = useLocation()
  const [abierto, setAbierto] = useState(false)
  const [texto, setTexto] = useState('')
  const [resultados, setResultados] = useState<Paciente[]>([])
  const [buscando, setBuscando] = useState(false)
  const [error, setError] = useState('')
  const [activo, setActivo] = useState(0)
  const peticion = useRef(0)

  useEffect(() => {
    function alTeclear(e: KeyboardEvent) {
      const ctrlK = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k'
      // En Recepción F2 ya vuelve a su propia búsqueda; en el resto abre el buscador global.
      const f2 = e.key === 'F2' && !pathname.startsWith('/recepcion')
      if (ctrlK || f2) {
        e.preventDefault()
        setAbierto(true)
      }
    }
    window.addEventListener('keydown', alTeclear)
    return () => window.removeEventListener('keydown', alTeclear)
  }, [pathname])

  // Búsqueda con espera corta; ignora respuestas de consultas ya superadas.
  useEffect(() => {
    const q = texto.trim()
    if (!abierto || q.length < 2) return
    const id = ++peticion.current
    const t = window.setTimeout(() => {
      setBuscando(true)
      setError('')
      buscarPacientes(q)
        .then((p) => {
          if (id !== peticion.current) return
          setResultados(p)
          setActivo(0)
        })
        .catch((err: unknown) => {
          if (id === peticion.current) setError(mensajeDeError(err))
        })
        .finally(() => {
          if (id === peticion.current) setBuscando(false)
        })
    }, 250)
    return () => window.clearTimeout(t)
  }, [texto, abierto])

  function cambiarAbierto(valor: boolean) {
    setAbierto(valor)
    if (!valor) {
      peticion.current++
      setTexto('')
      setResultados([])
      setBuscando(false)
      setError('')
      setActivo(0)
    }
  }

  function escribir(valor: string) {
    setTexto(valor)
    // Los resultados de la consulta anterior ya no valen: Enter no debe abrirlos.
    peticion.current++
    setResultados([])
    setActivo(0)
    if (valor.trim().length < 2) setBuscando(false)
  }

  function abrir(p: Paciente) {
    const { to, state } = rutaDePaciente(rol, p)
    cambiarAbierto(false)
    void navegar(to, { state })
  }

  function alTeclear(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown' && resultados.length > 0) {
      e.preventDefault()
      setActivo((i) => (i + 1) % resultados.length)
    } else if (e.key === 'ArrowUp' && resultados.length > 0) {
      e.preventDefault()
      setActivo((i) => (i - 1 + resultados.length) % resultados.length)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const elegido = resultados[activo]
      if (elegido) abrir(elegido)
    }
  }

  const consultaValida = texto.trim().length >= 2
  return (
    <>
      <Button
        variant="contorno"
        size="sm"
        onClick={() => setAbierto(true)}
        className="min-w-0 flex-1 justify-start font-normal text-muted-foreground sm:max-w-sm sm:flex-none sm:basis-80"
        aria-label="Buscar paciente (Ctrl+K)"
      >
        <Search aria-hidden />
        <span className="truncate">Buscar paciente…</span>
        <kbd className="ml-auto hidden rounded border bg-muted px-1.5 text-xs sm:inline">
          Ctrl K
        </kbd>
      </Button>
      <DialogPrimitive.Root open={abierto} onOpenChange={cambiarAbierto}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:duration-150" />
          <DialogPrimitive.Content
            aria-describedby={undefined}
            // Las teclas del diálogo no deben llegar a los atajos de la página de abajo.
            onKeyDown={(e) => e.stopPropagation()}
            className="fixed top-[15%] left-1/2 z-50 w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-lg border bg-surface text-surface-foreground shadow-lg data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=open]:duration-150"
          >
            <DialogPrimitive.Title className="sr-only">Buscar paciente</DialogPrimitive.Title>
            <div className="relative border-b p-3">
              <Input
                autoFocus
                role="combobox"
                aria-expanded={resultados.length > 0}
                aria-controls="resultados-buscador"
                aria-activedescendant={
                  resultados[activo] ? `paciente-${resultados[activo].id}` : undefined
                }
                aria-label="Cédula o nombre del paciente"
                placeholder="Cédula o nombre del paciente…"
                value={texto}
                onChange={(e) => escribir(e.target.value)}
                onKeyDown={alTeclear}
                autoComplete="off"
              />
              {buscando && (
                <Loader2
                  className="absolute top-1/2 right-6 size-4 -translate-y-1/2 animate-spin text-muted-foreground"
                  aria-hidden
                />
              )}
            </div>
            <ul
              id="resultados-buscador"
              role="listbox"
              aria-label="Pacientes"
              className="max-h-72 overflow-y-auto p-2"
            >
              {resultados.map((p, i) => (
                <li
                  key={p.id}
                  id={`paciente-${p.id}`}
                  role="option"
                  aria-selected={i === activo}
                  onMouseMove={() => setActivo(i)}
                  onClick={() => abrir(p)}
                  className={cn(
                    'flex min-h-10 cursor-pointer items-center justify-between gap-3 rounded-md px-3 py-2 text-sm',
                    i === activo && 'bg-accent text-accent-foreground',
                  )}
                >
                  <span className="truncate font-medium">
                    {p.apellidos} {p.nombres}
                  </span>
                  <span className="shrink-0 text-muted-foreground">{p.identificacion}</span>
                </li>
              ))}
            </ul>
            <p role="status" className="px-4 pb-3 text-sm text-muted-foreground">
              {error ? (
                <span className="text-destructive">{error}</span>
              ) : !consultaValida ? (
                'Escriba al menos 2 caracteres. Enter abre la ficha; Esc cierra.'
              ) : !buscando && resultados.length === 0 ? (
                'Sin pacientes con ese dato.'
              ) : null}
            </p>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </>
  )
}
