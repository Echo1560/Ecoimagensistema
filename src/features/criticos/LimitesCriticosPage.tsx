import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { HeartPulse, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { Aviso, AvisoReintentar } from '@/components/ui/aviso'
import { Button } from '@/components/ui/button'
import { CabeceraPagina } from '@/components/ui/cabecera-pagina'
import { Campo } from '@/components/ui/campo'
import { DialogoFormulario, DosColumnas } from '@/components/ui/dialogo-formulario'
import { EmptyState } from '@/components/ui/empty-state'
import { EstadoCarga } from '@/components/ui/estado-carga'
import { Input } from '@/components/ui/input'
import { SelectNativo } from '@/components/ui/select-nativo'
import { Tabla } from '@/components/ui/tabla'
import { useAlternarActivo } from '@/lib/alternarActivo'
import { mensajeDeError } from '@/lib/errores'
import { useFormularioDialogo } from '@/lib/formulario'
import {
  crearLimiteCritico,
  desactivarLimiteCritico,
  listarLimitesCriticos,
  listarParametrosNumericos,
  numeroOpcional,
  textoLimite,
  type LimiteCritico,
  type ParametroNumerico,
} from './api'

const VACIO = { parametroId: '', sexo: '', edadMin: '', edadMax: '', bajo: '', alto: '' }
type Formulario = typeof VACIO
type Errores = Partial<Record<keyof Formulario, string>>

/** Errores junto a su campo: un texto que no es un número no puede pasar por «sin límite». */
function revisar(f: Formulario): Errores {
  const errores: Errores = {}
  for (const campo of ['edadMin', 'edadMax', 'bajo', 'alto'] as const) {
    if (f[campo].trim() !== '' && numeroOpcional(f[campo]) === null) {
      errores[campo] = 'Escriba un número.'
    }
  }
  if (errores.bajo || errores.alto) return errores
  const bajo = numeroOpcional(f.bajo)
  const alto = numeroOpcional(f.alto)
  if (bajo === null && alto === null) {
    errores.bajo = 'Indique al menos un límite crítico, bajo o alto.'
  } else if (bajo !== null && alto !== null && bajo >= alto) {
    errores.bajo = 'El límite bajo debe ser menor que el alto.'
  }
  return errores
}

/**
 * Límites críticos por parámetro (TITA-243), con sexo y edad opcionales como los rangos normales.
 * Un parámetro sin límites críticos funciona igual que antes. Solo el administrador los edita.
 */
export function LimitesCriticosPage() {
  const [parametros, setParametros] = useState<ParametroNumerico[] | null>(null)
  const [limites, setLimites] = useState<LimiteCritico[]>([])
  const [errorCarga, setErrorCarga] = useState('')
  const [errorGuardar, setErrorGuardar] = useState('')
  const [errores, setErrores] = useState<Errores>({})
  const [version, setVersion] = useState(0)
  const [guardando, setGuardando] = useState(false)
  const form = useFormularioDialogo(VACIO)
  const botonNuevo = useRef<HTMLButtonElement>(null)
  const recargar = useCallback(() => setVersion((v) => v + 1), [])
  const { alternar, errorAlternar, limpiarError } = useAlternarActivo(recargar)

  useEffect(() => {
    let vigente = true
    Promise.all([listarParametrosNumericos(), listarLimitesCriticos()]).then(
      ([p, l]) => {
        if (!vigente) return
        setParametros(p)
        setLimites(l)
        setErrorCarga('')
      },
      (e: unknown) => vigente && setErrorCarga(mensajeDeError(e)),
    )
    return () => {
      vigente = false
    }
  }, [version])

  // En el orden de los parámetros (servicio y posición), no en el que se crearon los límites.
  const filas = useMemo(
    () =>
      (parametros ?? []).flatMap((parametro) =>
        limites
          .filter((l) => l.parametro_id === parametro.id)
          .map((limite) => ({ parametro, limite })),
      ),
    [parametros, limites],
  )

  function cambiar(cambios: Partial<Formulario>) {
    form.cambiar(cambios)
    setErrores({})
  }

  function guardar() {
    const f = form.valores
    const encontrados = revisar(f)
    setErrores(encontrados)
    setErrorGuardar('')
    if (Object.keys(encontrados).length > 0) return
    setGuardando(true)
    crearLimiteCritico({
      parametro_id: Number(f.parametroId),
      sexo: f.sexo || null,
      edad_min_meses: numeroOpcional(f.edadMin),
      edad_max_meses: numeroOpcional(f.edadMax),
      critico_bajo: numeroOpcional(f.bajo),
      critico_alto: numeroOpcional(f.alto),
    })
      .then(
        () => {
          form.cerrar()
          toast.success('Límite crítico guardado.')
          recargar()
        },
        (e: unknown) => setErrorGuardar(mensajeDeError(e)),
      )
      .finally(() => setGuardando(false))
  }

  function desactivar({ id, ...datos }: LimiteCritico, nombre: string) {
    void alternar({
      clave: id,
      activar: false,
      // «Deshacer» crea un límite igual: el desactivado queda como estaba, para la auditoría.
      ejecutar: (activo) => (activo ? crearLimiteCritico(datos) : desactivarLimiteCritico(id)),
      activado: `Límite de ${nombre} recuperado.`,
      desactivado: `Límite de ${nombre} desactivado.`,
    })
    // La fila desaparece: el foco pasa a un botón que sigue ahí.
    botonNuevo.current?.focus()
  }

  return (
    <section className="space-y-4">
      <CabeceraPagina
        titulo="Límites críticos de laboratorio"
        ayuda="Un valor por debajo del límite bajo o por encima del alto se marca como crítico y, para validar el estudio, hay que registrar a quién se avisó. Los parámetros sin límites no cambian."
        acciones={
          <Button
            ref={botonNuevo}
            disabled={!parametros}
            onClick={() => {
              limpiarError()
              setErrorGuardar('')
              setErrores({})
              form.abrir(VACIO)
            }}
          >
            <Plus aria-hidden />
            Nuevo límite
          </Button>
        }
      />
      {errorCarga && <AvisoReintentar alReintentar={recargar}>{errorCarga}</AvisoReintentar>}
      {errorAlternar && <Aviso tipo="error">{errorAlternar}</Aviso>}
      {!parametros && !errorCarga && <EstadoCarga etiqueta="Cargando límites" />}
      {parametros && (
        <Tabla
          titulo="Límites críticos"
          tarjetas
          columnas={[
            {
              clave: 'parametro',
              titulo: 'Parámetro',
              className: 'font-medium',
              celda: (f) => f.parametro.nombre,
            },
            { clave: 'servicio', titulo: 'Servicio', celda: (f) => f.parametro.servicio },
            {
              clave: 'limite',
              titulo: 'Límite',
              celda: (f) => textoLimite(f.limite, f.parametro.unidad),
            },
          ]}
          filas={filas}
          claveFila={(f) => f.limite.id}
          acciones={(f) => (
            <Button
              variant="fantasma"
              size="sm"
              aria-label={`Desactivar límite de ${f.parametro.nombre}`}
              onClick={() => desactivar(f.limite, f.parametro.nombre)}
            >
              Desactivar
            </Button>
          )}
          vacio={
            <EmptyState
              icono={<HeartPulse aria-hidden />}
              titulo="Aún no hay límites críticos"
              descripcion="Ningún resultado se marca como crítico. Agregue el primero con «Nuevo límite»."
            />
          }
        />
      )}

      <DialogoFormulario
        abierto={form.abierto}
        alCerrar={form.cerrar}
        titulo="Nuevo límite crítico"
        descripcion="Sin sexo ni edad, el límite vale para todos. Las edades van en meses (12 meses = 1 año)."
        conCambios={form.conCambios}
        guardando={guardando}
        error={errorGuardar}
        guardar="Guardar límite"
        alEnviar={guardar}
      >
        <Campo etiqueta="Parámetro">
          {(c) => (
            <SelectNativo
              {...c}
              required
              value={form.valores.parametroId}
              onChange={(e) => cambiar({ parametroId: e.target.value })}
            >
              <option value="">Elija un parámetro…</option>
              {(parametros ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.servicio} · {p.nombre}
                  {p.unidad ? ` (${p.unidad})` : ''}
                </option>
              ))}
            </SelectNativo>
          )}
        </Campo>
        <DosColumnas>
          <Campo etiqueta="Crítico bajo" ayuda="Es crítico si es menor." error={errores.bajo}>
            {(c) => (
              <Input
                {...c}
                inputMode="decimal"
                value={form.valores.bajo}
                onChange={(e) => cambiar({ bajo: e.target.value })}
              />
            )}
          </Campo>
          <Campo etiqueta="Crítico alto" ayuda="Es crítico si es mayor." error={errores.alto}>
            {(c) => (
              <Input
                {...c}
                inputMode="decimal"
                value={form.valores.alto}
                onChange={(e) => cambiar({ alto: e.target.value })}
              />
            )}
          </Campo>
        </DosColumnas>
        <Campo etiqueta="Sexo">
          {(c) => (
            <SelectNativo
              {...c}
              value={form.valores.sexo}
              onChange={(e) => cambiar({ sexo: e.target.value })}
            >
              <option value="">Ambos</option>
              <option value="F">Mujeres</option>
              <option value="M">Hombres</option>
            </SelectNativo>
          )}
        </Campo>
        <DosColumnas>
          <Campo etiqueta="Edad desde (meses)" opcional error={errores.edadMin}>
            {(c) => (
              <Input
                {...c}
                inputMode="numeric"
                value={form.valores.edadMin}
                onChange={(e) => cambiar({ edadMin: e.target.value })}
              />
            )}
          </Campo>
          <Campo
            etiqueta="Edad hasta (meses)"
            opcional
            ayuda="Sin incluirla."
            error={errores.edadMax}
          >
            {(c) => (
              <Input
                {...c}
                inputMode="numeric"
                value={form.valores.edadMax}
                onChange={(e) => cambiar({ edadMax: e.target.value })}
              />
            )}
          </Campo>
        </DosColumnas>
      </DialogoFormulario>
    </section>
  )
}
