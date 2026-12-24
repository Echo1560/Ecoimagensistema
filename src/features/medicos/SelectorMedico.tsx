import { useEffect, useId, useRef, useState } from 'react'
import { normalizar } from '@/lib/busqueda'
import { mensajeDeError } from '@/lib/errores'
import { buscarMedicos, crearMedico, type Medico } from './api'

export interface MedicoElegido {
  /** Id del catálogo; `null` si solo hay texto (la orden lo enlaza o lo crea al guardar). */
  id: number | null
  texto: string
}

interface Props {
  value: MedicoElegido
  onChange: (v: MedicoElegido) => void
  className?: string
}

const ESPERA_MS = 200

/** Texto que identifica a un médico en la lista: nombre, especialidad e institución. */
function detalle(m: Medico): string {
  return [m.especialidad, m.institucion].filter(Boolean).join(' · ')
}

/**
 * Buscador con autocompletar del médico solicitante (patrón combobox). Si el médico no existe,
 * la última opción «+ Agregar Dr. …» lo crea en el momento con un clic. Escribir sin elegir sigue
 * siendo válido: la orden enlaza o crea el médico por su nombre.
 */
export function SelectorMedico({ value, onChange, className }: Props) {
  const idLista = useId()
  const [abierto, setAbierto] = useState(false)
  const [opciones, setOpciones] = useState<Medico[]>([])
  const [activa, setActiva] = useState(-1)
  const [buscado, setBuscado] = useState('')
  const [error, setError] = useState('')
  const [creando, setCreando] = useState(false)
  const ultima = useRef(0)

  const texto = value.texto.trim()
  const hayExacto = opciones.some((m) => normalizar(m.nombres) === normalizar(texto))
  const puedeCrear = texto.length >= 3 && value.id === null && buscado === texto && !hayExacto
  const totalOpciones = opciones.length + (puedeCrear ? 1 : 0)

  useEffect(() => {
    if (!abierto || texto.length < 2 || value.id !== null) return
    const n = ++ultima.current
    const t = setTimeout(() => {
      buscarMedicos(texto)
        .then((r) => {
          if (n !== ultima.current) return
          setOpciones(r)
          setBuscado(texto)
          setActiva(-1)
          setError('')
        })
        .catch((e: unknown) => {
          if (n === ultima.current) setError(mensajeDeError(e))
        })
    }, ESPERA_MS)
    return () => clearTimeout(t)
  }, [texto, abierto, value.id])

  function elegir(m: Medico) {
    onChange({ id: m.id, texto: m.nombres })
    setAbierto(false)
  }

  async function agregar() {
    setCreando(true)
    setError('')
    try {
      const m = await crearMedico({ nombres: texto })
      onChange({ id: m.id, texto: m.nombres })
      setAbierto(false)
    } catch (e) {
      setError(mensajeDeError(e))
    } finally {
      setCreando(false)
    }
  }

  function activar(i: number) {
    const m = opciones[i]
    if (m) elegir(m)
    else void agregar()
  }

  function alTeclear(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown' && totalOpciones > 0) {
      e.preventDefault()
      setAbierto(true)
      setActiva((a) => (a + 1) % totalOpciones)
    } else if (e.key === 'ArrowUp' && totalOpciones > 0) {
      e.preventDefault()
      setActiva((a) => (a <= 0 ? totalOpciones - 1 : a - 1))
    } else if (e.key === 'Enter' && abierto && activa >= 0) {
      e.preventDefault()
      activar(activa)
    } else if (e.key === 'Escape' && abierto) {
      e.stopPropagation()
      setAbierto(false)
    }
  }

  const mostrar = abierto && texto.length >= 2 && value.id === null && totalOpciones > 0

  return (
    <div className="relative">
      <input
        role="combobox"
        aria-label="Médico solicitante (opcional)"
        aria-expanded={mostrar}
        aria-controls={idLista}
        aria-autocomplete="list"
        aria-activedescendant={mostrar && activa >= 0 ? `${idLista}-${activa}` : undefined}
        autoComplete="off"
        maxLength={150}
        value={value.texto}
        onChange={(e) => {
          onChange({ id: null, texto: e.target.value })
          setAbierto(true)
        }}
        onFocus={() => setAbierto(true)}
        onBlur={() => setTimeout(() => setAbierto(false), 150)}
        onKeyDown={alTeclear}
        className={className}
      />
      {value.id !== null && (
        <p className="mt-1 text-xs text-muted-foreground">
          Médico del catálogo.{' '}
          <button
            type="button"
            className="underline"
            onClick={() => onChange({ id: null, texto: value.texto })}
          >
            Cambiar
          </button>
        </p>
      )}
      {mostrar && (
        <ul
          id={idLista}
          role="listbox"
          aria-label="Médicos"
          className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-md border bg-surface text-surface-foreground shadow-lg"
        >
          {opciones.map((m, i) => (
            <li
              key={m.id}
              id={`${idLista}-${i}`}
              role="option"
              aria-selected={activa === i}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => elegir(m)}
              className={`cursor-pointer px-3 py-2 text-sm ${activa === i ? 'bg-muted' : ''}`}
            >
              <span className="font-medium">{m.nombres}</span>
              {detalle(m) && (
                <span className="block text-xs text-muted-foreground">{detalle(m)}</span>
              )}
            </li>
          ))}
          {puedeCrear && (
            <li
              id={`${idLista}-${opciones.length}`}
              role="option"
              aria-selected={activa === opciones.length}
              aria-disabled={creando}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => void agregar()}
              className={`cursor-pointer border-t px-3 py-2 text-sm font-medium text-primary ${activa === opciones.length ? 'bg-muted' : ''}`}
            >
              {creando ? 'Agregando…' : `+ Agregar ${texto}`}
            </li>
          )}
        </ul>
      )}
      {error && (
        <p role="alert" className="mt-1 text-xs text-error-fg">
          {error}
        </p>
      )}
    </div>
  )
}
