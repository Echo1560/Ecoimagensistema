import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { aMonto, formatearUSD, sumar } from '@/lib/dinero'
import type { PerfilExamen, Servicio } from '@/features/catalogo/api'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

type Opcion = { tipo: 'perfil'; perfil: PerfilExamen } | { tipo: 'servicio'; servicio: Servicio }

function normalizar(t: string): string {
  return t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

/**
 * Buscador de servicios y perfiles (patrón combobox): el foco no sale del campo, las flechas
 * eligen y Enter agrega lo resaltado. Con el campo vacío, Enter pasa al cobro.
 */
export function BuscadorServicios({
  servicios,
  perfiles,
  alElegirServicio,
  alElegirPerfil,
  alTerminar,
}: {
  /** Los que todavía no están en la orden. */
  servicios: Servicio[]
  perfiles: PerfilExamen[]
  alElegirServicio: (s: Servicio) => void
  /** `false` si no se pudo agregar: se conserva lo escrito. */
  alElegirPerfil: (p: PerfilExamen) => Promise<boolean>
  /** Enter con el campo vacío. */
  alTerminar: () => void
}) {
  const id = useId()
  const entrada = useRef<HTMLInputElement>(null)
  const lista = useRef<HTMLUListElement>(null)
  const [busqueda, setBusqueda] = useState('')
  const [abierto, setAbierto] = useState(true)
  // `null`: todavía no se usaron las flechas y vale la opción por defecto.
  const [elegida, setElegida] = useState<number | null>(null)

  const q = normalizar(busqueda.trim())
  const opciones = useMemo((): Opcion[] => {
    if (q === '') return []
    return [
      ...perfiles
        .filter((p) => normalizar(p.nombre).includes(q))
        .slice(0, 3)
        .map((perfil) => ({ tipo: 'perfil' as const, perfil })),
      ...servicios
        .filter((s) => normalizar(`${s.codigo} ${s.nombre}`).includes(q))
        .slice(0, 8)
        .map((servicio) => ({ tipo: 'servicio' as const, servicio })),
    ]
  }, [q, perfiles, servicios])

  // Sin usar las flechas, Enter agrega un servicio; el perfil solo si nada más coincide.
  const porDefecto = Math.max(
    0,
    opciones.findIndex((o) => o.tipo === 'servicio'),
  )
  const activa = Math.min(elegida ?? porDefecto, opciones.length - 1)
  const mostrar = abierto && opciones.length > 0

  useEffect(() => {
    if (mostrar) lista.current?.children[activa]?.scrollIntoView?.({ block: 'nearest' })
  }, [mostrar, activa])

  function limpiar() {
    setBusqueda('')
    setElegida(null)
    entrada.current?.focus()
  }

  async function elegir(o: Opcion) {
    if (o.tipo === 'servicio') {
      alElegirServicio(o.servicio)
      limpiar()
    } else if (await alElegirPerfil(o.perfil)) {
      limpiar()
    }
  }

  function alTeclear(e: KeyboardEvent<HTMLInputElement>) {
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && opciones.length > 0) {
      e.preventDefault()
      setAbierto(true)
      if (!mostrar) return
      const paso = e.key === 'ArrowDown' ? 1 : -1
      setElegida((activa + paso + opciones.length) % opciones.length)
    } else if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
      // Nunca envía el formulario: aquí Enter solo agrega o pasa al cobro.
      e.preventDefault()
      if (e.repeat) return
      const opcion = opciones[activa]
      if (opcion) void elegir(opcion)
      else if (q === '') alTerminar()
    } else if (e.key === 'Escape' && busqueda !== '') {
      // El primer Esc borra la búsqueda; el siguiente ya cancela la orden.
      e.stopPropagation()
      limpiar()
    }
  }

  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-medium">
        Buscar servicio (código o nombre) y presione Enter
      </label>
      <div className="relative">
        <Input
          id={id}
          ref={entrada}
          name="servicios"
          role="combobox"
          aria-expanded={mostrar}
          aria-controls={`${id}-lista`}
          aria-autocomplete="list"
          aria-activedescendant={mostrar ? `${id}-${activa}` : undefined}
          aria-describedby={`${id}-ayuda`}
          autoComplete="off"
          autoFocus
          value={busqueda}
          onChange={(e) => {
            setBusqueda(e.target.value)
            setElegida(null)
            setAbierto(true)
          }}
          onFocus={() => setAbierto(true)}
          onBlur={() => setAbierto(false)}
          onKeyDown={alTeclear}
        />
        {mostrar && (
          <ul
            ref={lista}
            id={`${id}-lista`}
            role="listbox"
            aria-label="Resultados de servicios"
            className="absolute inset-x-0 z-desplegable mt-1 max-h-80 divide-y overflow-auto rounded-md border bg-surface text-sm text-surface-foreground shadow-lg"
          >
            {opciones.map((o, i) => (
              <li
                key={o.tipo === 'perfil' ? `perfil-${o.perfil.id}` : o.servicio.id}
                id={`${id}-${i}`}
                role="option"
                aria-selected={i === activa}
                aria-label={o.tipo === 'perfil' ? `Perfil ${o.perfil.nombre}` : undefined}
                // El foco se queda en el campo.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => void elegir(o)}
                className={cn(
                  'flex min-h-10 cursor-pointer items-center justify-between gap-3 px-3 py-2 hover:bg-muted',
                  i === activa && 'bg-secondary text-secondary-foreground hover:bg-secondary',
                )}
              >
                {o.tipo === 'perfil' ? (
                  <OpcionPerfil perfil={o.perfil} />
                ) : (
                  <>
                    <span className="min-w-0">
                      <span className="opacity-80">{o.servicio.codigo}</span> {o.servicio.nombre}
                    </span>
                    <span className="font-medium tabular-nums">
                      {formatearUSD(aMonto(o.servicio.precio))}
                    </span>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      <p id={`${id}-ayuda`} className="text-xs text-muted-foreground">
        {q !== '' && opciones.length === 0
          ? 'No hay servicios que coincidan.'
          : 'Flechas para elegir. Con el campo vacío, Enter pasa al cobro.'}
      </p>
    </div>
  )
}

function OpcionPerfil({ perfil }: { perfil: PerfilExamen }) {
  const activos = perfil.servicios.filter((v) => v.activo)
  return (
    <>
      <span className="min-w-0">
        <span className="rounded border px-1.5 py-0.5 text-xs font-medium">Perfil</span>{' '}
        {perfil.nombre}{' '}
        <span className="opacity-80">
          ({activos.length} {activos.length === 1 ? 'servicio' : 'servicios'})
        </span>
      </span>
      <span className="font-medium tabular-nums">
        {formatearUSD(sumar(...activos.map((v) => aMonto(v.precio))))}
      </span>
    </>
  )
}
