import { useEffect, useRef, useState, type FormEvent } from 'react'
import { aErrorApp } from '@/lib/errores'
import { actualizarPaciente, crearPaciente, type Paciente } from './api'
import {
  ETIQUETA_TIPO,
  errorCorreo,
  errorFechaNacimiento,
  errorIdentificacion,
  errorTelefono,
  normalizarIdentificacion,
  normalizarTelefono,
  type TipoIdentificacion,
} from './validaciones'
import { hoyEcuador, type ValoresPaciente } from './valores'

type Campo = keyof ValoresPaciente
type Errores = Partial<Record<Campo | 'general', string>>

const CLASE_CAMPO = 'w-full rounded border px-3 py-2'
const CLASE_ERROR = 'text-sm font-normal text-error-fg'

function validar(v: ValoresPaciente): Errores {
  const e: Errores = {}
  const id = errorIdentificacion(v.tipo_identificacion, v.identificacion)
  if (id) e.identificacion = id
  if (v.apellidos.trim() === '') e.apellidos = 'Ingrese los apellidos del paciente.'
  if (v.nombres.trim() === '') e.nombres = 'Ingrese los nombres del paciente.'
  if (v.sexo !== 'F' && v.sexo !== 'M') e.sexo = 'Indique el sexo del paciente.'
  const fn = errorFechaNacimiento(v.fecha_nacimiento, hoyEcuador())
  if (fn) e.fecha_nacimiento = fn
  const tel = errorTelefono(v.telefono)
  if (tel) e.telefono = tel
  const correo = errorCorreo(v.correo)
  if (correo) e.correo = correo
  return e
}

/** Campo del formulario al que corresponde un código de error de SQL. */
function campoDeCodigo(codigo: string): Campo | 'general' {
  switch (codigo) {
    case 'CEDULA_INVALIDA':
    case 'IDENTIFICACION_INVALIDA':
    case 'PACIENTE_DUPLICADO':
      return 'identificacion'
    case 'TELEFONO_INVALIDO':
      return 'telefono'
    default:
      return 'general'
  }
}

interface OpcionesCampo {
  tipo?: string
  requerido?: boolean
  maxLength?: number
  inputMode?: 'tel' | 'email' | 'text'
  max?: string
}

interface Props {
  /** Paciente a editar; si falta, es un alta. */
  paciente?: Paciente
  inicial: ValoresPaciente
  onGuardado: (p: Paciente) => void
  onCancelar: () => void
}

export function PacienteForm({ paciente, inicial, onGuardado, onCancelar }: Props) {
  const [v, setV] = useState<ValoresPaciente>(inicial)
  const [errores, setErrores] = useState<Errores>({})
  const [guardando, setGuardando] = useState(false)
  const primero = useRef<HTMLSelectElement>(null)
  const esAlta = !paciente

  useEffect(() => {
    // Con la identificación ya precargada, el foco va al primer dato por completar.
    const destino = inicial.identificacion
      ? document.getElementById('paciente-apellidos')
      : primero.current
    destino?.focus()
  }, [inicial.identificacion])

  function cambiar(campo: Campo, valor: string) {
    setV((x) => ({ ...x, [campo]: valor }))
    setErrores((x) => ({ ...x, [campo]: undefined, general: undefined }))
  }

  /** Muestra el error junto al campo cuando se sale de él. */
  function alSalir(campo: Campo) {
    const e = validar(v)[campo]
    if (e) setErrores((x) => ({ ...x, [campo]: e }))
  }

  async function guardar(ev: FormEvent) {
    ev.preventDefault()
    const e = validar(v)
    const claves = Object.keys(e)
    if (claves.length > 0) {
      setErrores(e)
      document.getElementById(`paciente-${claves[0]}`)?.focus()
      return
    }
    const datos = {
      tipo_identificacion: v.tipo_identificacion,
      identificacion: normalizarIdentificacion(v.identificacion),
      nombres: v.nombres.trim(),
      apellidos: v.apellidos.trim(),
      sexo: v.sexo,
      fecha_nacimiento: v.fecha_nacimiento,
      telefono: normalizarTelefono(v.telefono),
      correo: v.correo.trim() || null,
      direccion: v.direccion.trim() || null,
      representante: v.representante.trim() || null,
    }
    setGuardando(true)
    try {
      const guardado = paciente
        ? await actualizarPaciente(paciente.id, datos)
        : await crearPaciente(datos)
      onGuardado(guardado)
    } catch (err) {
      const ea = aErrorApp(err)
      setErrores({ [campoDeCodigo(ea.codigo)]: ea.message })
    } finally {
      setGuardando(false)
    }
  }

  function mensajeError(id: string, texto: string | undefined) {
    if (!texto) return null
    return (
      <span id={`paciente-${id}-error`} role="alert" className={`block ${CLASE_ERROR}`}>
        {texto}
      </span>
    )
  }

  function campo(id: Campo, etiqueta: string, o: OpcionesCampo = {}) {
    const error = errores[id]
    return (
      <label className="space-y-1 text-sm font-medium">
        {etiqueta}
        {o.requerido && <span aria-hidden="true"> *</span>}
        <input
          id={`paciente-${id}`}
          type={o.tipo ?? 'text'}
          inputMode={o.inputMode}
          maxLength={o.maxLength}
          max={o.max}
          aria-required={o.requerido}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `paciente-${id}-error` : undefined}
          value={v[id]}
          onChange={(e) => cambiar(id, e.target.value)}
          onBlur={() => alSalir(id)}
          className={`${CLASE_CAMPO} ${error ? 'border-destructive' : ''}`}
        />
        {mensajeError(id, error)}
      </label>
    )
  }

  return (
    <form
      onSubmit={(e) => void guardar(e)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onCancelar()
      }}
      noValidate
      aria-label={esAlta ? 'Nuevo paciente' : 'Editar paciente'}
      className="grid max-w-2xl gap-3 rounded-lg border bg-surface p-4"
    >
      <h2 className="font-semibold">{esAlta ? 'Nuevo paciente' : 'Editar paciente'}</h2>
      {errores.general && (
        <p
          role="alert"
          className="rounded border border-error-fg/40 bg-error p-3 text-sm text-error-fg"
        >
          {errores.general}
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-[12rem_1fr]">
        <label className="space-y-1 text-sm font-medium">
          Tipo de identificación
          <select
            id="paciente-tipo_identificacion"
            ref={primero}
            value={v.tipo_identificacion}
            onChange={(e) => cambiar('tipo_identificacion', e.target.value)}
            className={CLASE_CAMPO}
          >
            {(Object.keys(ETIQUETA_TIPO) as TipoIdentificacion[]).map((t) => (
              <option key={t} value={t}>
                {ETIQUETA_TIPO[t]}
              </option>
            ))}
          </select>
        </label>
        {campo('identificacion', 'Identificación', { requerido: true, maxLength: 30 })}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {campo('apellidos', 'Apellidos', { requerido: true, maxLength: 100 })}
        {campo('nombres', 'Nombres', { requerido: true, maxLength: 100 })}
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <label className="space-y-1 text-sm font-medium">
          Sexo<span aria-hidden="true"> *</span>
          <select
            id="paciente-sexo"
            aria-required
            aria-invalid={errores.sexo ? true : undefined}
            aria-describedby={errores.sexo ? 'paciente-sexo-error' : undefined}
            value={v.sexo}
            onChange={(e) => cambiar('sexo', e.target.value)}
            className={`${CLASE_CAMPO} ${errores.sexo ? 'border-destructive' : ''}`}
          >
            <option value="">Seleccione…</option>
            <option value="F">Femenino</option>
            <option value="M">Masculino</option>
          </select>
          {mensajeError('sexo', errores.sexo)}
        </label>
        {campo('fecha_nacimiento', 'Fecha de nacimiento', {
          tipo: 'date',
          requerido: true,
          max: hoyEcuador(),
        })}
        {campo('telefono', 'Celular (WhatsApp)', {
          tipo: 'tel',
          inputMode: 'tel',
          requerido: true,
          maxLength: 20,
        })}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {campo('correo', 'Correo electrónico', {
          tipo: 'email',
          inputMode: 'email',
          maxLength: 120,
        })}
        {campo('direccion', 'Dirección', { maxLength: 200 })}
      </div>
      {campo('representante', 'Representante (menores o pacientes que no se representan solos)', {
        maxLength: 150,
      })}

      <div className="flex gap-2">
        <button
          type="submit"
          disabled={guardando}
          className="rounded bg-primary transition-[background-color,transform] duration-150 active:scale-[.98] hover:bg-primary/90 px-3 py-2 text-sm font-medium text-primary-foreground disabled:opacity-60"
        >
          {guardando ? 'Guardando…' : 'Guardar'}
        </button>
        <button
          type="button"
          onClick={onCancelar}
          className="rounded border px-3 py-2 text-sm font-medium hover:bg-muted"
        >
          Cancelar (Esc)
        </button>
      </div>
    </form>
  )
}
