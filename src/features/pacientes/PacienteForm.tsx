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
import { Aviso } from '@/components/ui/aviso'
import { Button } from '@/components/ui/button'
import { Campo } from '@/components/ui/campo'
import { campoBase, Input } from '@/components/ui/input'

type Dato = keyof ValoresPaciente
type Errores = Partial<Record<Dato | 'general', string>>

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
function campoDeCodigo(codigo: string): Dato | 'general' {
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
  ayuda?: string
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
  const formulario = useRef<HTMLFormElement>(null)
  const esAlta = !paciente

  function enfocar(nombre: string) {
    formulario.current?.querySelector<HTMLElement>(`[name="${nombre}"]`)?.focus()
  }

  useEffect(() => {
    // Con la identificación ya precargada, el foco va al primer dato por completar.
    enfocar(inicial.identificacion ? 'apellidos' : 'tipo_identificacion')
  }, [inicial.identificacion])

  // Lo que rechaza el servidor: el foco va al campo cuando ya se puede escribir en él.
  const [rechazado, setRechazado] = useState<{ campo: string } | null>(null)
  useEffect(() => {
    if (rechazado) enfocar(rechazado.campo)
  }, [rechazado])

  function cambiar(campo: Dato, valor: string) {
    setV((x) => ({ ...x, [campo]: valor }))
    setErrores((x) => ({ ...x, [campo]: undefined, general: undefined }))
  }

  /** Muestra el error junto al campo cuando se sale de él. */
  function alSalir(campo: Dato) {
    const e = validar(v)[campo]
    if (e) setErrores((x) => ({ ...x, [campo]: e }))
  }

  async function guardar(ev: FormEvent) {
    ev.preventDefault()
    if (guardando) return
    const e = validar(v)
    const claves = Object.keys(e)
    if (claves.length > 0) {
      setErrores(e)
      enfocar(claves[0]!)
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
      const campo = campoDeCodigo(ea.codigo)
      setErrores({ [campo]: ea.message })
      setRechazado({ campo })
    } finally {
      setGuardando(false)
    }
  }

  function campo(id: Dato, etiqueta: string, o: OpcionesCampo = {}) {
    return (
      <Campo etiqueta={etiqueta} opcional={!o.requerido} ayuda={o.ayuda} error={errores[id]}>
        {(c) => (
          <Input
            {...c}
            name={id}
            type={o.tipo}
            inputMode={o.inputMode}
            maxLength={o.maxLength}
            max={o.max}
            aria-required={o.requerido}
            value={v[id]}
            onChange={(e) => cambiar(id, e.target.value)}
            onBlur={() => alSalir(id)}
          />
        )}
      </Campo>
    )
  }

  return (
    <form
      ref={formulario}
      onSubmit={(e) => void guardar(e)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onCancelar()
      }}
      noValidate
      autoComplete="off"
      aria-label={esAlta ? 'Nuevo paciente' : 'Editar paciente'}
      className="grid max-w-160 gap-4 rounded-lg border bg-surface p-4 shadow-sm"
    >
      <h2 className="text-lg font-semibold">{esAlta ? 'Nuevo paciente' : 'Editar paciente'}</h2>
      {errores.general && <Aviso tipo="error">{errores.general}</Aviso>}

      <div className="grid gap-4 sm:grid-cols-[12rem_1fr]">
        <Campo etiqueta="Tipo de identificación">
          {(c) => (
            <select
              {...c}
              name="tipo_identificacion"
              value={v.tipo_identificacion}
              onChange={(e) => cambiar('tipo_identificacion', e.target.value)}
              className={campoBase}
            >
              {(Object.keys(ETIQUETA_TIPO) as TipoIdentificacion[]).map((t) => (
                <option key={t} value={t}>
                  {ETIQUETA_TIPO[t]}
                </option>
              ))}
            </select>
          )}
        </Campo>
        {campo('identificacion', 'Identificación', { requerido: true, maxLength: 30 })}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {campo('apellidos', 'Apellidos', { requerido: true, maxLength: 100 })}
        {campo('nombres', 'Nombres', { requerido: true, maxLength: 100 })}
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Campo etiqueta="Sexo" error={errores.sexo}>
          {(c) => (
            <select
              {...c}
              name="sexo"
              aria-required
              value={v.sexo}
              onChange={(e) => cambiar('sexo', e.target.value)}
              className={campoBase}
            >
              <option value="">Seleccione…</option>
              <option value="F">Femenino</option>
              <option value="M">Masculino</option>
            </select>
          )}
        </Campo>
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

      <div className="grid gap-4 sm:grid-cols-2">
        {campo('correo', 'Correo electrónico', {
          tipo: 'email',
          inputMode: 'email',
          maxLength: 120,
        })}
        {campo('direccion', 'Dirección', { maxLength: 200 })}
      </div>
      {campo('representante', 'Representante', {
        maxLength: 150,
        ayuda: 'Para menores o pacientes que no se representan solos.',
      })}

      <div className="flex flex-wrap gap-2">
        <Button type="submit" cargando={guardando}>
          {guardando ? 'Guardando…' : 'Guardar'}
        </Button>
        <Button variant="contorno" onClick={onCancelar}>
          Cancelar (Esc)
        </Button>
      </div>
    </form>
  )
}
