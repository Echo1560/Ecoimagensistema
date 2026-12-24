import { buttonVariants } from '@/components/ui/button'
import { BadgeEstudio } from '@/components/ui/badge-estado'
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { Siren, TriangleAlert } from 'lucide-react'
import { useParams } from 'react-router-dom'
import { Aviso } from '@/components/ui/aviso'
import { CabeceraPagina } from '@/components/ui/cabecera-pagina'
import { DialogoConfirmar } from '@/components/ui/dialogo-confirmar'
import { EstadoCarga } from '@/components/ui/estado-carga'
import { FranjaPaciente } from '@/components/ui/franja-paciente'
import { Tabla } from '@/components/ui/tabla'
import { campoBase, Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useAuth } from '@/features/auth/auth-context'
import { esAdminONegocio } from '@/features/auth/permisos'
import { mensajeDeError } from '@/lib/errores'
import { formatearFechaHora } from '@/lib/fechas'
import { quitarPaso } from '@/lib/notificaciones'
import { useCambiosSinGuardar, useSalirCon } from '@/lib/salida'
import { cn } from '@/lib/utils'
import { cambiarEstado, validarEstudio, type AvisoCritico } from './api'
import { AvisoCriticoForm } from './AvisoCriticoForm'
import { BarraAcciones } from './BarraAcciones'
import { useDatosCentro } from '@/features/centro/useDatosCentro'
import { InformeLab } from './InformeLab'
import { ValorPrevio } from './ValorPrevio'
import {
  banderaDe,
  cambiosAGuardar,
  criticoDe,
  criticosDe,
  ETIQUETA_BANDERA,
  ETIQUETA_MEDIO,
  faltantes,
  textoRango,
  valoresIniciales,
  type ParametroResultado,
  type ResultadosEstudio,
  type ResultadosPrevios,
} from './resultados'
import {
  cabeceraEstudio,
  descartarCorreccion,
  firmarCorreccion,
  guardarResultados,
  iniciarCorreccion,
  obtenerPrevios,
  obtenerResultados,
  type CabeceraEstudio,
} from './resultadosApi'

const BOTON = buttonVariants({ variant: 'contorno', size: 'sm' })
const BOTON_PRIMARIO = buttonVariants({ variant: 'principal', size: 'sm' })

/** Ingreso de resultados de laboratorio, validación, corrección de informes firmados e impresión (M3-04). */
export function ResultadosLabPage() {
  const centro = useDatosCentro()
  const { estudioId } = useParams()
  const id = Number(estudioId)
  const { perfil } = useAuth()
  const esTecnico = perfil?.rol === 'tecnico' || perfil?.rol === 'dueno'
  const esRecepcion = perfil?.rol === 'recepcion'
  const puedeEntregar = esRecepcion || esAdminONegocio(perfil?.rol)
  const puedeEditar = esTecnico || perfil?.rol === 'admin'

  const [cabecera, setCabecera] = useState<CabeceraEstudio | null>(null)
  const [datos, setDatos] = useState<ResultadosEstudio | null>(null)
  const [valores, setValores] = useState<Record<string, string>>({})
  /** Lo último guardado (o cargado): contra esto se sabe si hay cambios sin guardar. */
  const [guardados, setGuardados] = useState<Record<string, string>>({})
  const [descartando, setDescartando] = useState(false)
  const pantalla = useRef<HTMLElement>(null)
  const botonGuardar = useRef<HTMLButtonElement>(null)
  const salirCon = useSalirCon()
  const [verVersion, setVerVersion] = useState<number | null>(null)
  const [motivo, setMotivo] = useState('')
  const [pidiendoMotivo, setPidiendoMotivo] = useState(false)
  const [pidiendoAviso, setPidiendoAviso] = useState<'validar' | 'firmar' | null>(null)
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [recarga, setRecarga] = useState(0)
  const [previos, setPrevios] = useState<ResultadosPrevios>({})
  const [incluirPrevio, setIncluirPrevio] = useState(true)

  useEffect(() => {
    let vigente = true
    async function cargar() {
      try {
        const c = await cabeceraEstudio(id)
        let r = await obtenerResultados(id, verVersion ?? undefined)
        // Con una corrección abierta, el técnico trabaja sobre el borrador.
        if (verVersion === null && r.version_borrador !== null && puedeEditar) {
          r = await obtenerResultados(id, r.version_borrador)
        }
        if (!vigente) return
        // Los anteriores ayudan, no bloquean: si fallan, la pantalla sigue sin ellos.
        const prev = await obtenerPrevios(id).catch(() => ({}) as ResultadosPrevios)
        if (!vigente) return
        setCabecera(c)
        setDatos(r)
        setPrevios(prev)
        setValores(valoresIniciales(r.parametros))
        setGuardados(valoresIniciales(r.parametros))
        setError('')
      } catch (e) {
        if (vigente) setError(mensajeDeError(e))
      }
    }
    void cargar()
    return () => {
      vigente = false
    }
  }, [id, verVersion, recarga, puedeEditar])

  useEffect(quitarPaso, [])

  const recargar = useCallback(() => setRecarga((v) => v + 1), [])

  const enBorrador = datos !== null && datos.version_borrador === datos.version
  const enProceso = datos?.estado === 'EN_PROCESO'
  const firmado = datos !== null && (datos.estado === 'COMPLETADO' || datos.estado === 'ENTREGADO')
  const editable = puedeEditar && (enBorrador || (enProceso && verVersion === null))
  // Una versión reemplazada nunca se imprime: saldría como si fuera vigente.
  const imprimible = firmado && datos !== null && !enBorrador && verVersion === null

  async function ejecutar(accion: () => Promise<string>) {
    setOcupado(true)
    setError('')
    setAviso('')
    try {
      setAviso(await accion())
      recargar()
    } catch (e) {
      // No se recarga: se conservan los valores escritos.
      setError(mensajeDeError(e))
    } finally {
      setOcupado(false)
      // El botón pulsado se deshabilitó y soltó el foco: se queda en la pantalla.
      if (document.activeElement === document.body) pantalla.current?.focus({ preventScroll: true })
    }
  }

  async function guardar(todos = false): Promise<number> {
    if (!datos) return 0
    const cambios = cambiosAGuardar(datos.parametros, valores, todos || enBorrador)
    if (cambios.length > 0) await guardarResultados(id, cambios)
    setGuardados(valores)
    return cambios.length
  }

  const sinGuardar =
    editable &&
    datos.parametros.some(
      (p) => (valores[p.codigo] ?? '').trim() !== (guardados[p.codigo] ?? '').trim(),
    )
  useCambiosSinGuardar(sinGuardar)

  if (!Number.isInteger(id)) return <Aviso tipo="error">Estudio no válido.</Aviso>

  const obligatorios = datos ? datos.parametros.filter((p) => p.obligatorio).length : 0
  const faltan = datos ? faltantes(datos.parametros, valores) : []
  const criticos = datos ? criticosDe(datos.parametros, valores) : []
  const aviso_critico = datos?.notificacion_critico ?? null

  // Con valores críticos, firmar pide primero a quién se avisó (el servidor también lo exige).
  async function validarConAviso(aviso?: AvisoCritico) {
    await validarEstudio(id, aviso)
    return 'Estudio validado y completado.'
  }
  async function firmarConAviso(aviso?: AvisoCritico) {
    await guardar(true)
    await firmarCorreccion(id, aviso)
    return 'Corrección firmada: es la nueva versión del informe.'
  }

  /** Enter: campo siguiente; Mayús+Enter: anterior; en el último, a «Guardar». Nunca guarda. */
  function alTeclear(ev: KeyboardEvent<HTMLElement>) {
    if (ev.key !== 'Enter' || ev.ctrlKey || ev.metaKey || ev.altKey || ev.nativeEvent.isComposing)
      return
    const campos = Array.from(
      ev.currentTarget.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-resultado]'),
    )
    const i = campos.indexOf(ev.target as HTMLInputElement)
    if (i < 0) return
    ev.preventDefault()
    // Con la tecla mantenida se saltarían campos sin querer.
    if (ev.repeat) return
    const destino = campos[i + (ev.shiftKey ? -1 : 1)]
    if (destino) {
      destino.focus()
      if (destino instanceof HTMLInputElement) destino.select()
    } else if (!ev.shiftKey) {
      botonGuardar.current?.focus()
    }
  }

  function campoResultado(p: ParametroResultado) {
    const valor = valores[p.codigo] ?? ''
    const critico = criticoDe(p, valor)
    const fuera = banderaDe(p, valor) !== null
    const idCampo = `res-${p.codigo}`
    if (!editable) {
      return (
        <span
          id={idCampo}
          className={cn(
            'tabular-nums',
            critico ? 'font-bold text-destructive' : fuera && 'font-bold text-error-fg',
          )}
        >
          {valor || '—'}
        </span>
      )
    }
    const comunes = {
      id: idCampo,
      value: valor,
      'data-resultado': '',
      'aria-describedby': critico || fuera ? `${idCampo}-estado` : undefined,
    }
    const cambiar = (nuevo: string) => setValores({ ...valores, [p.codigo]: nuevo })
    // El campo enfocado no queda debajo de la cabecera de la tabla ni de la barra de acciones.
    const clase = cn(
      'scroll-mb-44 sm:scroll-mb-28 lg:scroll-mt-12',
      critico
        ? 'border-2 border-destructive font-bold text-destructive'
        : fuera && 'border-destructive font-bold text-error-fg',
    )
    return p.tipo === 'OPCION' ? (
      <select
        {...comunes}
        onChange={(ev) => cambiar(ev.target.value)}
        className={cn(campoBase, 'min-h-10 w-auto', clase)}
      >
        <option value="">—</option>
        {(p.opciones ?? []).map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    ) : (
      <Input
        {...comunes}
        autoComplete="off"
        inputMode={p.tipo === 'NUMERICO' ? 'decimal' : 'text'}
        onChange={(ev) => cambiar(ev.target.value)}
        className={cn('w-32 tabular-nums', clase)}
      />
    )
  }

  function estadoResultado(p: ParametroResultado) {
    const valor = valores[p.codigo] ?? ''
    const critico = criticoDe(p, valor)
    const bandera = banderaDe(p, valor)
    if (critico) {
      return (
        <strong
          id={`res-${p.codigo}-estado`}
          className="inline-flex items-center gap-1 rounded bg-destructive px-1.5 py-0.5 whitespace-nowrap text-destructive-foreground"
        >
          <Siren aria-hidden className="size-4" /> CRÍTICO {critico === 'BAJO' ? 'bajo' : 'alto'}
        </strong>
      )
    }
    if (bandera === null) return null
    return (
      <strong
        id={`res-${p.codigo}-estado`}
        className="inline-flex items-center gap-1 whitespace-nowrap text-error-fg"
      >
        <TriangleAlert aria-hidden className="size-4" />{' '}
        {ETIQUETA_BANDERA[bandera] ?? 'Fuera de rango'}
      </strong>
    )
  }

  return (
    <section
      ref={pantalla}
      tabIndex={-1}
      aria-label="Resultados de laboratorio"
      className="space-y-4 outline-none"
    >
      <CabeceraPagina
        titulo="Resultados de laboratorio"
        ayuda={cabecera?.servicio}
        volver={
          esRecepcion
            ? { a: '/recepcion', etiqueta: 'Volver a Recepción' }
            : { a: '/bandeja', etiqueta: 'Volver a la bandeja' }
        }
      />
      {cabecera && (
        <FranjaPaciente
          nombre={cabecera.paciente.nombre}
          identificacion={cabecera.paciente.identificacion}
          edad={cabecera.paciente.edad}
          sexo={cabecera.paciente.sexo}
          orden={cabecera.ordenCodigo}
        >
          {datos && <BadgeEstudio estado={datos.estado} />}
        </FranjaPaciente>
      )}
      {aviso && <Aviso tipo="exito">{aviso}</Aviso>}
      {error && (
        <Aviso
          tipo="error"
          accion={
            !datos && (
              <button type="button" className={BOTON} onClick={recargar}>
                Reintentar
              </button>
            )
          }
        >
          {error}
        </Aviso>
      )}
      {!datos && !error && <EstadoCarga etiqueta="Cargando resultados" filas={8} />}
      {datos && (
        <>
          {(enBorrador || datos.version > 1) && (
            <p className="w-fit rounded-full bg-estado-validar px-2.5 py-0.5 text-sm font-medium text-estado-validar-fg">
              {enBorrador
                ? `Corrección en borrador (versión ${datos.version})`
                : `Informe corregido — versión ${datos.version}`}
            </p>
          )}
          {criticos.length > 0 && (
            <p
              role="status"
              className="flex items-center gap-2 rounded-md border-2 border-destructive p-2 text-sm font-semibold text-destructive"
            >
              <Siren aria-hidden className="size-5 shrink-0" /> Valores críticos:{' '}
              {criticos.map((p) => p.nombre).join(', ')}.
              {!aviso_critico && ' Hay que avisar a quien corresponda antes de validar.'}
            </p>
          )}
          {aviso_critico && (
            <p className="text-sm" data-testid="aviso-critico-registrado">
              <strong>Aviso de valores críticos:</strong> {aviso_critico.notificado_a} ·{' '}
              {ETIQUETA_MEDIO[aviso_critico.medio] ?? aviso_critico.medio} ·{' '}
              {formatearFechaHora(aviso_critico.notificado_at)}
              {aviso_critico.registrado_nombre
                ? ` · registró ${aviso_critico.registrado_nombre}`
                : ''}
            </p>
          )}
          {(enBorrador || datos.version > 1) && datos.motivo_correccion && (
            <p className="text-sm">
              <strong>Motivo de la corrección:</strong> {datos.motivo_correccion}
            </p>
          )}
          {!enBorrador && datos.version_borrador !== null && !puedeEditar && (
            <p className="text-sm font-medium text-estado-validar-fg">
              Hay una corrección en curso de este informe.
            </p>
          )}

          <div onKeyDown={alTeclear}>
            <Tabla
              titulo="Resultados"
              tarjetas
              filas={datos.parametros}
              claveFila={(p) => p.codigo}
              datosFila={(p) => {
                const valor = valores[p.codigo] ?? ''
                return {
                  'data-fuera-rango': String(banderaDe(p, valor) !== null),
                  'data-critico': String(criticoDe(p, valor) !== null),
                }
              }}
              claseFila={(p) => {
                const valor = valores[p.codigo] ?? ''
                if (criticoDe(p, valor))
                  return 'border-l-4 border-l-destructive bg-destructive/15 hover:bg-destructive/15 max-sm:border-l-4 max-sm:border-l-destructive max-sm:bg-destructive/15'
                return banderaDe(p, valor) !== null
                  ? 'bg-error hover:bg-error max-sm:bg-error'
                  : undefined
              }}
              columnas={[
                {
                  clave: 'parametro',
                  titulo: 'Parámetro',
                  celda: (p) => (
                    <label htmlFor={`res-${p.codigo}`} className="font-medium">
                      {p.nombre}
                      {p.obligatorio && <span aria-hidden="true"> *</span>}
                    </label>
                  ),
                },
                { clave: 'resultado', titulo: 'Resultado', celda: campoResultado },
                { clave: 'unidad', titulo: 'Unidad', celda: (p) => p.unidad ?? '' },
                {
                  clave: 'referencia',
                  titulo: 'Referencia',
                  className: 'tabular-nums',
                  celda: textoRango,
                },
                {
                  clave: 'anterior',
                  titulo: 'Anterior',
                  celda: (p) => (
                    <ValorPrevio actual={valores[p.codigo] ?? ''} previo={previos[p.codigo]?.[0]} />
                  ),
                },
                { clave: 'estado', titulo: 'Estado', celda: estadoResultado },
              ]}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            * Obligatorio. Puede ingresar límites como «&lt;0.5» o «&gt;1000». Los valores fuera de
            rango se marcan al escribir y el sistema los confirma al guardar.
            {editable && ' Enter pasa al campo siguiente y Mayús + Enter al anterior.'}
          </p>
          {enProceso && faltan.length > 0 && editable && (
            <p className="text-sm font-medium text-estado-validar-fg">
              Faltan parámetros obligatorios: {faltan.map((p) => p.nombre).join(', ')}.
            </p>
          )}

          {!esRecepcion && datos.versiones.length > 1 && (
            <section aria-label="Versiones del informe" className="space-y-1">
              <h2 className="text-lg font-semibold">Versiones del informe</h2>
              <ul className="space-y-1 text-sm">
                {datos.versiones.map((v) => (
                  <li key={v.version} className="flex flex-wrap items-center gap-2">
                    <span>
                      Versión {v.version} · {formatearFechaHora(v.validado_at)} ·{' '}
                      {v.validado_nombre}
                      {v.motivo ? ` · ${v.motivo}` : ''}
                    </span>
                    <button
                      type="button"
                      className="font-medium text-primary underline underline-offset-4"
                      onClick={() =>
                        salirCon(() =>
                          setVerVersion(v.version === datos.version_vigente ? null : v.version),
                        )
                      }
                    >
                      {v.version === datos.version_vigente ? 'Ver vigente' : 'Ver esta versión'}
                    </button>
                  </li>
                ))}
              </ul>
              {verVersion !== null && (
                <p className="text-sm font-medium text-estado-validar-fg">
                  Está viendo la versión {verVersion}, que fue reemplazada.
                </p>
              )}
            </section>
          )}

          {pidiendoAviso && criticos.length > 0 && (
            <AvisoCriticoForm
              criticos={criticos}
              ocupado={ocupado}
              etiquetaConfirmar={
                pidiendoAviso === 'validar'
                  ? 'Registrar aviso y validar'
                  : 'Registrar aviso y firmar'
              }
              onCancelar={() => setPidiendoAviso(null)}
              onConfirmar={(a) => {
                const accion = pidiendoAviso
                setPidiendoAviso(null)
                void ejecutar(() => (accion === 'validar' ? validarConAviso(a) : firmarConAviso(a)))
              }}
            />
          )}

          {pidiendoMotivo && (
            <form
              className="scroll-mb-32 space-y-2 rounded-lg border bg-card p-4"
              onSubmit={(ev) => {
                ev.preventDefault()
                void ejecutar(async () => {
                  await iniciarCorreccion(id, motivo.trim())
                  setPidiendoMotivo(false)
                  setMotivo('')
                  setVerVersion(null)
                  return 'Corrección abierta. Edite los valores y firme.'
                })
              }}
            >
              <label htmlFor="motivo-correccion" className="block text-sm font-medium">
                Motivo de la corrección
              </label>
              <Textarea
                id="motivo-correccion"
                value={motivo}
                maxLength={300}
                required
                autoFocus
                onChange={(ev) => setMotivo(ev.target.value)}
              />
              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={ocupado || motivo.trim() === ''}
                  className={BOTON_PRIMARIO}
                >
                  Abrir corrección
                </button>
                <button type="button" className={BOTON} onClick={() => setPidiendoMotivo(false)}>
                  Cancelar
                </button>
              </div>
            </form>
          )}

          <BarraAcciones
            estado={
              editable && (
                <>
                  <span className="font-medium tabular-nums">
                    {obligatorios - faltan.length} de {obligatorios} obligatorios
                  </span>
                  {sinGuardar && (
                    <span className="text-muted-foreground"> · Cambios sin guardar</span>
                  )}
                </>
              )
            }
          >
            {editable && (
              <button
                ref={botonGuardar}
                type="button"
                disabled={ocupado || (!sinGuardar && !enBorrador)}
                className={BOTON}
                // Enter mantenido desde el último campo llega aquí repetido: no debe guardar.
                onKeyDown={(ev) => {
                  if (ev.key === 'Enter' && ev.repeat) ev.preventDefault()
                }}
                onClick={() =>
                  void ejecutar(async () => {
                    const n = await guardar()
                    return n > 0 ? 'Resultados guardados.' : 'No hay cambios por guardar.'
                  })
                }
              >
                {enBorrador ? 'Guardar todos los valores' : 'Guardar'}
              </button>
            )}
            {enProceso && verVersion === null && puedeEditar && (
              <button
                type="button"
                disabled={ocupado || faltan.length > 0}
                className={BOTON_PRIMARIO}
                onClick={() =>
                  void ejecutar(async () => {
                    await guardar()
                    await cambiarEstado(id, 'POR_VALIDAR')
                    return 'Estudio enviado a validar.'
                  })
                }
              >
                Guardar y enviar a validar
              </button>
            )}
            {datos.estado === 'POR_VALIDAR' && esTecnico && (
              <>
                <button
                  type="button"
                  disabled={ocupado}
                  className={BOTON_PRIMARIO}
                  onClick={() =>
                    criticos.length > 0
                      ? setPidiendoAviso('validar')
                      : void ejecutar(() => validarConAviso())
                  }
                >
                  Validar y firmar
                </button>
                <button
                  type="button"
                  disabled={ocupado}
                  className={BOTON}
                  onClick={() =>
                    void ejecutar(async () => {
                      await cambiarEstado(id, 'EN_PROCESO')
                      return 'Estudio devuelto a en proceso.'
                    })
                  }
                >
                  Devolver a en proceso
                </button>
              </>
            )}
            {enBorrador && esTecnico && (
              <>
                <button
                  type="button"
                  disabled={ocupado}
                  className={BOTON_PRIMARIO}
                  onClick={() =>
                    criticos.length > 0
                      ? setPidiendoAviso('firmar')
                      : void ejecutar(() => firmarConAviso())
                  }
                >
                  Guardar y firmar corrección
                </button>
                <button
                  type="button"
                  disabled={ocupado}
                  className={BOTON}
                  onClick={() => setDescartando(true)}
                >
                  Descartar corrección
                </button>
              </>
            )}
            {firmado &&
              !enBorrador &&
              datos.version_borrador === null &&
              esTecnico &&
              verVersion === null && (
                <button
                  type="button"
                  disabled={ocupado}
                  className={BOTON}
                  onClick={() => setPidiendoMotivo(true)}
                >
                  Corregir informe
                </button>
              )}
            {datos.estado === 'COMPLETADO' && puedeEntregar && verVersion === null && (
              <button
                type="button"
                disabled={ocupado}
                className={BOTON_PRIMARIO}
                onClick={() =>
                  void ejecutar(async () => {
                    await cambiarEstado(id, 'ENTREGADO')
                    return 'Estudio marcado como entregado.'
                  })
                }
              >
                Marcar entregado
              </button>
            )}
            {imprimible && (
              <button type="button" className={BOTON} onClick={() => window.print()}>
                Imprimir informe
              </button>
            )}
            {imprimible && Object.keys(previos).length > 0 && (
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={incluirPrevio}
                  onChange={(ev) => setIncluirPrevio(ev.target.checked)}
                />
                Incluir resultado anterior
              </label>
            )}
          </BarraAcciones>
          <DialogoConfirmar
            abierto={descartando}
            alCambiar={setDescartando}
            titulo="¿Descartar la corrección?"
            descripcion="Se borra el borrador con sus cambios. El informe firmado queda como estaba."
            confirmar="Sí, descartar corrección"
            alConfirmar={() =>
              void ejecutar(async () => {
                await descartarCorreccion(id)
                setGuardados(valores)
                return 'Corrección descartada.'
              })
            }
          />
        </>
      )}
      {imprimible &&
        cabecera &&
        datos &&
        createPortal(
          <div
            aria-hidden="true"
            className="informe-a4 a-imprimir papel absolute top-0 -left-[9999px] w-[190mm] print:static"
          >
            <InformeLab
              cabecera={cabecera}
              datos={datos}
              centro={centro}
              previos={incluirPrevio ? previos : undefined}
            />
          </div>,
          document.body,
        )}
    </section>
  )
}
