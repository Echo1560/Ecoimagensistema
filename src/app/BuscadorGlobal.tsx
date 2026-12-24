import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { Loader2, Search, UserPlus, Wallet } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useDevolverFoco } from '@/components/ui/foco'
import { Input } from '@/components/ui/input'
import { MOV_DIALOGO, VELO } from '@/components/ui/movimiento'
import { cn } from '@/lib/utils'
import { mensajeDeError } from '@/lib/errores'
import { buscarPacientes, type Paciente } from '@/features/pacientes/api'
import { menuParaRol, type Rol } from '@/features/auth/permisos'
import { PRESENTACION } from './menuPresentacion'

interface Destino {
  to: string
  state?: unknown
}

interface Opcion extends Destino {
  id: string
  texto: string
  detalle?: string | null
  icono?: ReactNode
  /** Otro nombre por el que también se encuentra. */
  alias?: string
}

/** Recepción abre la ficha; el técnico (sin acceso a Recepción) abre el historial. */
function rutaDePaciente(rol: Rol, p: Paciente): Destino {
  return rol === 'tecnico'
    ? { to: `/pacientes/${p.id}/historial` }
    : { to: '/recepcion', state: { paciente: p } }
}

/** Sin tildes ni mayúsculas. */
function normalizar(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()
}

/** Coincide desde el comienzo de cualquier palabra: «cen» encuentra «Datos del centro». */
function filtrar(opciones: Opcion[], q: string): Opcion[] {
  const buscado = ` ${normalizar(q)}`
  if (buscado === ' ') return opciones
  return opciones.filter((o) => ` ${normalizar(`${o.texto} ${o.alias ?? ''}`)}`.includes(buscado))
}

/** Pantallas y acciones del rol: salen de `menuParaRol`, así que nunca ofrecen algo sin permiso. */
function opcionesDeRol(rol: Rol): { modulos: Opcion[]; acciones: Opcion[] } {
  const menu = menuParaRol(rol)
  const ve = (ruta: string) => menu.some((i) => i.ruta === ruta)
  const acciones: Opcion[] = []
  if (ve('/recepcion')) {
    acciones.push({
      id: 'accion-nuevo-paciente',
      texto: 'Nuevo paciente',
      icono: <UserPlus aria-hidden />,
      to: '/recepcion',
      state: { nuevo: true },
    })
  }
  if (ve('/caja')) {
    acciones.push({
      id: 'accion-abrir-caja',
      texto: 'Abrir caja',
      icono: <Wallet aria-hidden />,
      to: '/caja',
    })
  }
  const modulos = menu.map((i): Opcion => {
    const { icono: Icono, corta } = PRESENTACION[i.ruta] ?? {}
    return {
      id: `modulo-${i.ruta.replace(/\W+/g, '-')}`,
      texto: i.etiqueta,
      alias: corta,
      icono: Icono && <Icono aria-hidden />,
      to: i.ruta,
    }
  })
  return { modulos, acciones }
}

/** Buscador global (Ctrl+K): pacientes por cédula o nombre, pantallas y acciones. */
export function BuscadorGlobal({ rol }: { rol: Rol }) {
  const navegar = useNavigate()
  const { pathname } = useLocation()
  const prefijo = useId()
  const foco = useDevolverFoco()
  const [abierto, setAbierto] = useState(false)
  const [texto, setTexto] = useState('')
  const [pacientes, setPacientes] = useState<Paciente[]>([])
  // Texto al que corresponden `pacientes` (o el error): si no es el actual, falta la respuesta.
  const [respondido, setRespondido] = useState('')
  const [error, setError] = useState('')
  /** Opción elegida con las flechas o el ratón; sin elección, vale la primera. */
  const [elegida, setElegida] = useState<string | null>(null)
  const peticion = useRef(0)
  const navego = useRef(false)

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
      buscarPacientes(q)
        .then((p) => {
          if (id === peticion.current) setPacientes(p)
        })
        .catch((err: unknown) => {
          if (id === peticion.current) setError(mensajeDeError(err))
        })
        .finally(() => {
          if (id === peticion.current) setRespondido(q)
        })
    }, 250)
    return () => window.clearTimeout(t)
  }, [texto, abierto])

  function escribir(valor: string) {
    setTexto(valor)
    // Los resultados de la consulta anterior ya no valen: Enter no debe abrirlos.
    peticion.current++
    setPacientes([])
    setRespondido('')
    setError('')
    setElegida(null)
  }

  function cambiarAbierto(valor: boolean) {
    setAbierto(valor)
    if (!valor) escribir('')
  }

  const q = texto.trim()
  const buscando = q.length >= 2 && respondido !== q
  const { modulos, acciones } = opcionesDeRol(rol)
  const secciones = [
    {
      titulo: 'Pacientes',
      opciones: pacientes.map((p): Opcion => ({
        id: `paciente-${p.id}`,
        texto: `${p.apellidos} ${p.nombres}`,
        detalle: p.identificacion,
        ...rutaDePaciente(rol, p),
      })),
    },
    { titulo: 'Acciones', opciones: filtrar(acciones, q) },
    { titulo: 'Ir a', opciones: filtrar(modulos, q) },
  ].filter((s) => s.opciones.length > 0)
  const opciones = secciones.flatMap((s) => s.opciones)

  // Mientras faltan los pacientes, Enter solo abre una pantalla escrita completa: así no se va a
  // otro sitio quien teclea un apellido y pulsa Enter antes de la respuesta.
  const exacta = opciones.find((o) =>
    [o.texto, o.alias ?? ''].some((t) => normalizar(t) === normalizar(q)),
  )
  const activa =
    opciones.find((o) => o.id === elegida) ??
    (q.length < 2 ? undefined : buscando ? exacta : opciones[0])
  const idDe = (o: Opcion) => `${prefijo}-${o.id}`

  function abrir(o: Opcion) {
    navego.current = true
    cambiarAbierto(false)
    void navegar(o.to, { state: o.state })
  }

  // Al abrir algo, el foco es de la pantalla nueva; si se cierra sin elegir, vuelve a donde estaba.
  function alCerrarse(e: Event) {
    if (!navego.current) return foco.devolver(e)
    navego.current = false
    e.preventDefault()
    if (document.activeElement === document.body) {
      document.getElementById('contenido')?.focus({ preventScroll: true })
    }
  }

  function elegir(o: Opcion | undefined) {
    if (!o) return
    setElegida(o.id)
    document.getElementById(idDe(o))?.scrollIntoView?.({ block: 'nearest' })
  }

  function alTeclear(e: React.KeyboardEvent) {
    const i = activa ? opciones.indexOf(activa) : -1
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      elegir(opciones[(i + 1) % opciones.length])
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      elegir(opciones[i <= 0 ? opciones.length - 1 : i - 1])
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (activa) abrir(activa)
    }
  }

  return (
    <>
      <Button
        variant="contorno"
        size="sm"
        onClick={() => setAbierto(true)}
        className="justify-center border-transparent bg-transparent px-0 font-normal max-lg:size-10 lg:w-[150px] lg:justify-start lg:border-input lg:bg-surface lg:px-3 lg:text-muted-foreground xl:w-[230px]"
        aria-label="Buscar paciente o pantalla (Ctrl+K)"
        title="Buscar paciente o pantalla (Ctrl+K)"
      >
        <Search aria-hidden />
        <span className="hidden lg:inline">Buscar…</span>
        <kbd className="ml-auto hidden rounded border bg-muted px-1.5 text-xs xl:inline">
          Ctrl K
        </kbd>
      </Button>
      <DialogPrimitive.Root open={abierto} onOpenChange={cambiarAbierto}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className={VELO} />
          <DialogPrimitive.Content
            aria-describedby={undefined}
            // Las teclas del diálogo no deben llegar a los atajos de la página de abajo.
            onKeyDown={(e) => e.stopPropagation()}
            onOpenAutoFocus={foco.recordar}
            onCloseAutoFocus={alCerrarse}
            className={cn(
              'fixed top-[10%] left-1/2 z-dialogo w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-lg border bg-surface text-surface-foreground shadow-lg',
              MOV_DIALOGO,
            )}
          >
            <DialogPrimitive.Title className="sr-only">
              Buscar paciente, pantalla o acción
            </DialogPrimitive.Title>
            <div className="relative border-b p-3">
              <Input
                role="combobox"
                aria-expanded={opciones.length > 0}
                aria-controls={`${prefijo}-lista`}
                aria-activedescendant={activa && idDe(activa)}
                aria-label="Cédula o nombre del paciente, pantalla o acción"
                placeholder="Cédula, nombre o pantalla…"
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
            <div
              id={`${prefijo}-lista`}
              role="listbox"
              aria-label="Resultados"
              className="max-h-[min(24rem,60dvh)] overflow-y-auto p-2"
            >
              {secciones.map((s) => (
                <div key={s.titulo} role="group" aria-label={s.titulo}>
                  <p
                    aria-hidden
                    className="px-3 pt-2 pb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase"
                  >
                    {s.titulo}
                  </p>
                  {s.opciones.map((o) => (
                    <div
                      key={o.id}
                      id={idDe(o)}
                      role="option"
                      aria-selected={o === activa}
                      onMouseMove={() => setElegida(o.id)}
                      onClick={() => abrir(o)}
                      className={cn(
                        'flex min-h-10 cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-sm [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground',
                        o === activa && 'bg-accent text-accent-foreground',
                      )}
                    >
                      {o.icono}
                      <span className="truncate font-medium">{o.texto}</span>
                      {o.detalle && (
                        <span className="ml-auto shrink-0 text-muted-foreground tabular-nums">
                          {o.detalle}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              ))}
            </div>
            <p role="status" className="px-4 py-3 text-sm text-muted-foreground">
              {error ? (
                <span className="text-destructive">{error}</span>
              ) : q.length < 2 ? (
                'Escriba al menos 2 caracteres para buscar pacientes. Enter abre; Esc cierra.'
              ) : !buscando && pacientes.length === 0 ? (
                'Sin pacientes con ese dato.'
              ) : null}
            </p>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </>
  )
}
