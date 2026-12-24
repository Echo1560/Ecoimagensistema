import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { OrdenesPaciente } from '@/features/ordenes/OrdenesPaciente'
import { HistorialPaciente } from '@/features/historial/HistorialPaciente'
import { mensajeDeError } from '@/lib/errores'
import { formatearFecha } from '@/lib/fechas'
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
import { Aviso } from '@/components/ui/aviso'
import { Button } from '@/components/ui/button'
import { CabeceraPagina } from '@/components/ui/cabecera-pagina'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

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
const ATAJOS_ORDEN = 'Atajos: Enter agrega el servicio · Ctrl + Enter cobra · Esc cancela'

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

  // Cada vista empieza arriba, aunque la anterior estuviera desplazada (H11).
  const vistaAnterior = useRef(vista.tipo)
  useEffect(() => {
    if (vistaAnterior.current === vista.tipo) return
    vistaAnterior.current = vista.tipo
    window.scrollTo(0, 0)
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

  const sinPacientes = resultado?.pacientes.length === 0

  return (
    <section className="space-y-4">
      <CabeceraPagina
        titulo="Recepción"
        acciones={
          <p className="text-sm text-muted-foreground max-sm:hidden">
            {vista.tipo === 'orden' ? ATAJOS_ORDEN : ATAJOS}
          </p>
        }
      />

      {vista.tipo === 'buscar' && (
        <>
          <form onSubmit={(e) => void buscar(e)} role="search" className="max-w-xl space-y-2">
            <label htmlFor="busqueda-paciente" className="block text-sm font-medium">
              Identificación o apellidos del paciente
            </label>
            <div className="flex gap-2">
              <Input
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
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? 'busqueda-paciente-error' : undefined}
                className="min-h-11 text-lg sm:text-lg"
              />
              <Button
                type="submit"
                size="lg"
                // Un solo botón principal: si no hay nadie, pasa a serlo «Crear paciente».
                variant={sinPacientes ? 'contorno' : 'principal'}
                cargando={buscando}
              >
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
            <Aviso tipo="error" id="busqueda-paciente-error" className="max-w-xl">
              {error}
            </Aviso>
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
                          <span className="text-sm text-muted-foreground tabular-nums">
                            {p.identificacion}
                          </span>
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
                    variant={sinPacientes ? 'principal' : 'contorno'}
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

function Dato({
  etiqueta,
  valor,
  ancho = false,
}: {
  etiqueta: string
  valor: string | null
  /** Ocupa toda la fila: textos largos. */
  ancho?: boolean
}) {
  return (
    <div className={cn('min-w-0', ancho && 'sm:col-span-2')}>
      <dt className="text-sm text-muted-foreground">{etiqueta}</dt>
      <dd className="font-medium break-words">{valor || '—'}</dd>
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
  const titulo = useRef<HTMLHeadingElement>(null)

  // Se llega desde un campo o un botón que ya no existe: el foco pasa al nombre del paciente.
  useEffect(() => {
    if (document.activeElement === document.body) titulo.current?.focus({ preventScroll: true })
  }, [])

  return (
    <article aria-label="Ficha del paciente" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <h2
          ref={titulo}
          tabIndex={-1}
          className="min-w-0 text-lg font-semibold break-words outline-none"
        >
          {p.apellidos} {p.nombres}
        </h2>
        <div className="flex flex-wrap gap-2">
          <Button onClick={onNuevaOrden}>Nueva orden (F5)</Button>
          <Button variant="contorno" onClick={onEditar}>
            Editar (F4)
          </Button>
          <Button variant="fantasma" onClick={onVolver}>
            Nueva búsqueda (F2)
          </Button>
        </div>
      </div>
      <div className="grid items-start gap-4 xl:grid-cols-[22rem_minmax(0,1fr)]">
        <Card className="min-w-0 p-4">
          <h3 className="mb-3 text-lg font-semibold">Datos</h3>
          <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-2">
            <Dato etiqueta={tipo} valor={p.identificacion} />
            <Dato etiqueta="Edad" valor={p.edad} />
            <Dato etiqueta="Sexo" valor={p.sexo === 'F' ? 'Femenino' : 'Masculino'} />
            <Dato etiqueta="Fecha de nacimiento" valor={formatearFecha(p.fecha_nacimiento)} />
            <Dato etiqueta="Celular" valor={p.telefono} />
            <Dato etiqueta="Representante" valor={p.representante} />
            <Dato etiqueta="Correo electrónico" valor={p.correo} ancho />
            <Dato etiqueta="Dirección" valor={p.direccion} ancho />
          </dl>
        </Card>
        <div className="min-w-0 space-y-4">
          <Card className="p-4">
            <OrdenesPaciente pacienteId={p.id} telefono={p.telefono} />
          </Card>
          <Card className="p-4">
            <HistorialPaciente pacienteId={p.id} puedeEntregar />
          </Card>
        </div>
      </div>
    </article>
  )
}
