import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { OrdenesPaciente } from '@/features/ordenes/OrdenesPaciente'
import { HistorialPaciente } from '@/features/historial/HistorialPaciente'
import { mensajeDeError } from '@/lib/errores'
import { NuevaOrden, type OrdenDeCita } from '@/features/ordenes/NuevaOrden'
import { buscarPacientes, type Paciente } from './api'
import { PacienteForm } from './PacienteForm'
import { valoresDe, valoresVacios, type ValoresPaciente } from './valores'
import {
  ETIQUETA_TIPO,
  normalizarIdentificacion,
  pareceIdentificacion,
  tipoSugerido,
  type TipoIdentificacion,
} from './validaciones'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'

type Vista =
  | { tipo: 'buscar' }
  | { tipo: 'ficha'; paciente: Paciente }
  | { tipo: 'nuevo'; inicial: ValoresPaciente }
  | { tipo: 'editar'; paciente: Paciente }
  | { tipo: 'orden'; paciente: Paciente; ordenDeCita?: OrdenDeCita }

interface Resultado {
  texto: string
  pacientes: Paciente[]
  ms: number
}

const ATAJOS =
  'Atajos: F2 buscar · F3 nuevo paciente · F4 editar ficha · F5 nueva orden · Esc volver'

/** `pacienteInicial`: ficha que se abre directo (viene del buscador global Ctrl+K). */
export function RecepcionPage({
  pacienteInicial,
  ordenDeCita,
  altaDirecta = false,
}: {
  pacienteInicial?: Paciente
  /** Viene de «Llegó → Crear orden» en la agenda: abre directo el cobro de esa orden. */
  ordenDeCita?: OrdenDeCita
  /** Abre directo el formulario de paciente nuevo (acción del buscador global). */
  altaDirecta?: boolean
}) {
  const [vista, setVista] = useState<Vista>(
    pacienteInicial && ordenDeCita
      ? { tipo: 'orden', paciente: pacienteInicial, ordenDeCita }
      : pacienteInicial
        ? { tipo: 'ficha', paciente: pacienteInicial }
        : altaDirecta
          ? { tipo: 'nuevo', inicial: valoresVacios('CEDULA', '') }
          : { tipo: 'buscar' },
  )
  const [texto, setTexto] = useState('')
  const [resultado, setResultado] = useState<Resultado | null>(null)
  const [buscando, setBuscando] = useState(false)
  const [error, setError] = useState('')
  const entrada = useRef<HTMLInputElement>(null)

  const volverABuscar = useCallback(() => {
    setVista({ tipo: 'buscar' })
    setTexto('')
    setResultado(null)
    setError('')
  }, [])

  // Foco al abrir la pantalla y cada vez que se vuelve a la búsqueda.
  useEffect(() => {
    if (vista.tipo === 'buscar') entrada.current?.focus()
  }, [vista.tipo])

  const abrirAlta = useCallback((identificacion = '') => {
    const id = normalizarIdentificacion(identificacion)
    const tipo: TipoIdentificacion = id ? tipoSugerido(id) : 'CEDULA'
    setError('')
    setVista({ tipo: 'nuevo', inicial: valoresVacios(tipo, id) })
  }, [])

  // Atajos de teclado de ventanilla.
  useEffect(() => {
    function alTeclear(e: KeyboardEvent) {
      // En los formularios F2/F3 se ignoran para no descartar lo escrito.
      if (vista.tipo === 'nuevo' || vista.tipo === 'editar' || vista.tipo === 'orden') return
      if (e.key === 'F2') {
        e.preventDefault()
        volverABuscar()
        entrada.current?.focus()
      } else if (e.key === 'F3') {
        e.preventDefault()
        abrirAlta()
      } else if (e.key === 'F4' && vista.tipo === 'ficha') {
        e.preventDefault()
        setVista({ tipo: 'editar', paciente: vista.paciente })
      } else if (e.key === 'F5' && vista.tipo === 'ficha') {
        e.preventDefault()
        setVista({ tipo: 'orden', paciente: vista.paciente })
      } else if (e.key === 'Escape' && (vista.tipo === 'ficha' || vista.tipo === 'buscar')) {
        // En los formularios, Esc lo maneja el propio formulario.
        if (vista.tipo === 'ficha' || texto !== '' || resultado) volverABuscar()
      }
    }
    window.addEventListener('keydown', alTeclear)
    return () => window.removeEventListener('keydown', alTeclear)
  }, [vista, texto, resultado, volverABuscar, abrirAlta])

  async function buscar(e: FormEvent) {
    e.preventDefault()
    const q = texto.trim()
    if (q.length < 2) {
      setError('Escriba al menos 2 caracteres: la identificación o los apellidos del paciente.')
      return
    }
    setError('')
    setBuscando(true)
    const inicio = performance.now()
    try {
      const pacientes = await buscarPacientes(q)
      const ms = Math.round(performance.now() - inicio)
      const exacto = pacientes.find((p) => p.identificacion === normalizarIdentificacion(q))
      // Solo coincidencia exacta: la búsqueda es por prefijo y puede traer, p. ej.,
      // al menor «1710034065-1» al buscar la cédula «1710034065».
      if (exacto && pareceIdentificacion(q)) {
        setVista({ tipo: 'ficha', paciente: exacto })
        setResultado(null)
        return
      }
      setResultado({ texto: q, pacientes, ms })
    } catch (err) {
      setResultado(null)
      setError(mensajeDeError(err))
    } finally {
      setBuscando(false)
    }
  }

  function guardado(p: Paciente) {
    setTexto('')
    setResultado(null)
    setVista({ tipo: 'ficha', paciente: p })
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-2xl font-semibold">Recepción</h1>
        <p className="text-sm text-muted-foreground">{ATAJOS}</p>
      </div>

      {vista.tipo === 'buscar' && (
        <>
          <form onSubmit={(e) => void buscar(e)} role="search" className="max-w-xl space-y-2">
            <label htmlFor="busqueda-paciente" className="block text-sm font-medium">
              Identificación o apellidos del paciente
            </label>
            <div className="flex gap-2">
              <input
                id="busqueda-paciente"
                ref={entrada}
                autoFocus
                autoComplete="off"
                value={texto}
                onChange={(e) => {
                  setTexto(e.target.value)
                  setResultado(null)
                  setError('')
                }}
                placeholder="Cédula o apellidos y presione Enter"
                className="w-full rounded border px-3 py-2 text-lg"
              />
              <Button type="submit" disabled={buscando}>
                {buscando ? 'Buscando…' : 'Buscar'}
              </Button>
            </div>
          </form>

          {buscando && (
            <div role="status" className="max-w-3xl space-y-2">
              <span className="sr-only">Buscando pacientes…</span>
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          )}

          {error && (
            <p
              role="alert"
              className="max-w-xl rounded border border-error-fg/40 bg-error p-3 text-sm text-error-fg"
            >
              {error}
            </p>
          )}

          {resultado && (
            <div aria-live="polite" className="max-w-3xl space-y-3">
              {resultado.pacientes.length > 0 && (
                <>
                  <p className="text-sm text-muted-foreground">
                    {resultado.pacientes.length === 1
                      ? '1 paciente encontrado'
                      : `${resultado.pacientes.length} pacientes encontrados`}{' '}
                    ({resultado.ms} ms)
                  </p>
                  <ul className="divide-y rounded-lg border bg-surface">
                    {resultado.pacientes.map((p) => (
                      <li key={p.id}>
                        <Button
                          variant="fantasma"
                          className="h-auto w-full justify-between rounded-none whitespace-normal text-left font-normal"
                          type="button"
                          onClick={() => setVista({ tipo: 'ficha', paciente: p })}
                        >
                          <span className="font-medium">
                            {p.apellidos} {p.nombres}
                          </span>
                          <span className="text-sm text-muted-foreground">{p.identificacion}</span>
                          <span className="text-sm text-muted-foreground">{p.edad}</span>
                        </Button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {(resultado.pacientes.length === 0 || pareceIdentificacion(resultado.texto)) && (
                <div className="space-y-2 rounded-lg border bg-surface p-4">
                  <p>
                    {resultado.pacientes.length === 0
                      ? `No se encontró ningún paciente con «${resultado.texto}».`
                      : `¿No es ninguno de ellos? No hay un paciente con la identificación «${normalizarIdentificacion(resultado.texto)}».`}
                  </p>
                  <Button
                    type="button"
                    onClick={() =>
                      abrirAlta(pareceIdentificacion(resultado.texto) ? resultado.texto : '')
                    }
                  >
                    Crear paciente
                    {pareceIdentificacion(resultado.texto)
                      ? ` con ${normalizarIdentificacion(resultado.texto)}`
                      : ''}
                  </Button>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {vista.tipo === 'ficha' && (
        <FichaPaciente
          paciente={vista.paciente}
          onEditar={() => setVista({ tipo: 'editar', paciente: vista.paciente })}
          onNuevaOrden={() => setVista({ tipo: 'orden', paciente: vista.paciente })}
          onVolver={volverABuscar}
        />
      )}

      {vista.tipo === 'orden' && (
        <NuevaOrden
          paciente={vista.paciente}
          ordenDeCita={vista.ordenDeCita}
          onCerrar={() => setVista({ tipo: 'ficha', paciente: vista.paciente })}
        />
      )}

      {vista.tipo === 'nuevo' && (
        <PacienteForm inicial={vista.inicial} onGuardado={guardado} onCancelar={volverABuscar} />
      )}

      {vista.tipo === 'editar' && (
        <PacienteForm
          paciente={vista.paciente}
          inicial={valoresDe(vista.paciente)}
          onGuardado={guardado}
          onCancelar={() => setVista({ tipo: 'ficha', paciente: vista.paciente })}
        />
      )}
    </section>
  )
}

function Dato({ etiqueta, valor }: { etiqueta: string; valor: string | null }) {
  return (
    <div>
      <dt className="text-sm text-muted-foreground">{etiqueta}</dt>
      <dd className="font-medium">{valor || '—'}</dd>
    </div>
  )
}

function FichaPaciente({
  paciente: p,
  onEditar,
  onNuevaOrden,
  onVolver,
}: {
  paciente: Paciente
  onEditar: () => void
  onNuevaOrden: () => void
  onVolver: () => void
}) {
  const tipo = ETIQUETA_TIPO[p.tipo_identificacion as TipoIdentificacion] ?? p.tipo_identificacion
  return (
    <article
      aria-label="Ficha del paciente"
      className="max-w-2xl space-y-4 rounded-lg border bg-surface p-4"
    >
      <h2 className="text-xl font-semibold">
        {p.apellidos} {p.nombres}
      </h2>
      <dl className="grid gap-3 sm:grid-cols-2">
        <Dato etiqueta={tipo} valor={p.identificacion} />
        <Dato etiqueta="Edad" valor={p.edad} />
        <Dato etiqueta="Sexo" valor={p.sexo === 'F' ? 'Femenino' : 'Masculino'} />
        <Dato etiqueta="Fecha de nacimiento" valor={p.fecha_nacimiento} />
        <Dato etiqueta="Celular" valor={p.telefono} />
        <Dato etiqueta="Correo electrónico" valor={p.correo} />
        <Dato etiqueta="Dirección" valor={p.direccion} />
        <Dato etiqueta="Representante" valor={p.representante} />
      </dl>
      <div className="flex gap-2">
        <Button
          className="bg-estado-completado-fg hover:bg-estado-completado-fg/90"
          type="button"
          onClick={onNuevaOrden}
        >
          Nueva orden (F5)
        </Button>
        <Button variant="contorno" type="button" onClick={onEditar}>
          Editar (F4)
        </Button>
        <Button type="button" onClick={onVolver}>
          Nueva búsqueda (F2)
        </Button>
      </div>
      <OrdenesPaciente pacienteId={p.id} telefono={p.telefono} />
      <HistorialPaciente pacienteId={p.id} puedeEntregar />
    </article>
  )
}
