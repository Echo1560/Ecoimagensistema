import { buttonVariants } from '@/components/ui/button'
import { BadgeEstudio } from '@/components/ui/badge-estado'
import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Siren } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { Skeleton } from '@/components/ui/skeleton'
import { campoBase, Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useAuth } from '@/features/auth/auth-context'
import { esAdminONegocio } from '@/features/auth/permisos'
import { mensajeDeError } from '@/lib/errores'
import { cambiarEstado, validarEstudio, type AvisoCritico } from './api'
import { AvisoCriticoForm } from './AvisoCriticoForm'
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
  fechaHora,
  textoRango,
  valoresIniciales,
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
    }
  }

  async function guardar(todos = false): Promise<number> {
    if (!datos) return 0
    const cambios = cambiosAGuardar(datos.parametros, valores, todos || enBorrador)
    if (cambios.length > 0) await guardarResultados(id, cambios)
    return cambios.length
  }

  if (!Number.isInteger(id)) return <p role="alert">Estudio no válido.</p>

  const sinGuardar = datos ? cambiosAGuardar(datos.parametros, valores).length > 0 : false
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

  return (
    <section aria-label="Resultados de laboratorio" className="mx-auto max-w-4xl space-y-3">
      <Link to={esRecepcion ? '/recepcion' : '/bandeja'} className="text-sm underline">
        {esRecepcion ? '← Volver a Recepción' : '← Volver a la bandeja'}
      </Link>
      <h1 className="text-2xl font-semibold">Resultados de laboratorio</h1>
      {cabecera && (
        <p className="text-sm text-muted-foreground">
          {cabecera.servicio} · Orden {cabecera.ordenCodigo} · {cabecera.paciente.nombre} ·{' '}
          {cabecera.paciente.identificacion} · {cabecera.paciente.sexo} · {cabecera.paciente.edad}
        </p>
      )}
      {aviso && (
        <p
          role="status"
          className="rounded-md bg-estado-completado p-2 text-sm text-estado-completado-fg"
        >
          {aviso}
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-md bg-error p-2 text-sm text-error-fg">
          {error}
        </p>
      )}
      {!datos && !error && (
        <div role="status" aria-label="Cargando resultados" className="space-y-2">
          <Skeleton className="h-8" />
          <Skeleton className="h-8" />
          <Skeleton className="h-8" />
        </div>
      )}
      {datos && (
        <>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <BadgeEstudio estado={datos.estado} />
            {enBorrador && (
              <span className="rounded-full bg-estado-validar px-2.5 py-0.5 font-medium text-estado-validar-fg">
                Corrección en borrador (versión {datos.version})
              </span>
            )}
            {!enBorrador && datos.version > 1 && (
              <span className="rounded-full bg-estado-validar px-2.5 py-0.5 font-medium text-estado-validar-fg">
                Informe corregido — versión {datos.version}
              </span>
            )}
          </div>
          {criticos.length > 0 && (
            <p
              role="status"
              className="flex items-center gap-2 rounded-md border-2 border-destructive p-2 text-sm font-semibold text-destructive"
            >
              <Siren aria-hidden className="size-5" /> Valores críticos:{' '}
              {criticos.map((p) => p.nombre).join(', ')}.
              {!aviso_critico && ' Hay que avisar a quien corresponda antes de validar.'}
            </p>
          )}
          {aviso_critico && (
            <p className="text-sm" data-testid="aviso-critico-registrado">
              <strong>Aviso de valores críticos:</strong> {aviso_critico.notificado_a} ·{' '}
              {ETIQUETA_MEDIO[aviso_critico.medio] ?? aviso_critico.medio} ·{' '}
              {fechaHora(aviso_critico.notificado_at)}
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

          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b text-left">
                <th className="py-1">Parámetro</th>
                <th className="py-1">Resultado</th>
                <th className="py-1">Unidad</th>
                <th className="py-1">Referencia</th>
                <th className="py-1">Anterior</th>
                <th className="py-1">Estado</th>
              </tr>
            </thead>
            <tbody>
              {datos.parametros.map((p) => {
                const valor = valores[p.codigo] ?? ''
                const bandera = banderaDe(p, valor)
                const critico = criticoDe(p, valor)
                const fuera = bandera !== null
                const idCampo = `res-${p.codigo}`
                return (
                  <tr
                    key={p.codigo}
                    className={`border-b ${critico ? 'border-l-4 border-l-destructive bg-destructive/15' : fuera ? 'bg-error' : ''}`}
                    data-fuera-rango={fuera ? 'true' : 'false'}
                    data-critico={critico ? 'true' : 'false'}
                  >
                    <td className="py-1 pr-2">
                      <label htmlFor={idCampo}>
                        {p.nombre}
                        {p.obligatorio && <span aria-hidden="true"> *</span>}
                      </label>
                    </td>
                    <td className="py-1 pr-2">
                      {editable ? (
                        p.tipo === 'OPCION' ? (
                          <select
                            id={idCampo}
                            value={valor}
                            onChange={(ev) =>
                              setValores({ ...valores, [p.codigo]: ev.target.value })
                            }
                            className={`${campoBase} min-h-10 w-auto ${critico ? 'border-2 border-destructive font-bold text-destructive' : fuera ? 'border-destructive font-bold text-error-fg' : ''}`}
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
                            id={idCampo}
                            value={valor}
                            inputMode={p.tipo === 'NUMERICO' ? 'decimal' : 'text'}
                            onChange={(ev) =>
                              setValores({ ...valores, [p.codigo]: ev.target.value })
                            }
                            className={`w-32 ${critico ? 'border-2 border-destructive font-bold text-destructive' : fuera ? 'border-destructive font-bold text-error-fg' : ''}`}
                          />
                        )
                      ) : (
                        <span
                          id={idCampo}
                          className={
                            critico
                              ? 'font-bold text-destructive'
                              : fuera
                                ? 'font-bold text-error-fg'
                                : ''
                          }
                        >
                          {valor || '—'}
                        </span>
                      )}
                    </td>
                    <td className="py-1 pr-2">{p.unidad ?? ''}</td>
                    <td className="py-1 pr-2">{textoRango(p)}</td>
                    <td className="py-1 pr-2">
                      <ValorPrevio actual={valor} previo={previos[p.codigo]?.[0]} />
                    </td>
                    <td className="py-1">
                      {critico && (
                        <strong className="inline-flex items-center gap-1 rounded bg-destructive px-1.5 py-0.5 text-destructive-foreground">
                          <Siren aria-hidden className="size-4" /> CRÍTICO{' '}
                          {critico === 'BAJO' ? 'bajo' : 'alto'}
                        </strong>
                      )}
                      {!critico && fuera && (
                        <strong className="text-error-fg">
                          ⚠ {ETIQUETA_BANDERA[bandera] ?? 'Fuera de rango'}
                        </strong>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <p className="text-xs text-muted-foreground">
            * Obligatorio. Puede ingresar límites como «&lt;0.5» o «&gt;1000». Los valores fuera de
            rango se marcan al escribir y el sistema los confirma al guardar.
          </p>

          <div className="flex flex-wrap gap-2">
            {editable && (
              <button
                type="button"
                disabled={ocupado || (!sinGuardar && !enBorrador)}
                className={BOTON}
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
                  onClick={() =>
                    void ejecutar(async () => {
                      await descartarCorreccion(id)
                      return 'Corrección descartada.'
                    })
                  }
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
          </div>
          {enProceso && faltan.length > 0 && editable && (
            <p className="text-sm font-medium text-estado-validar-fg">
              Faltan parámetros obligatorios: {faltan.map((p) => p.nombre).join(', ')}.
            </p>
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
              className="space-y-2 rounded-lg border bg-card p-3"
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

          {!esRecepcion && datos.versiones.length > 1 && (
            <section aria-label="Versiones del informe" className="space-y-1">
              <h2 className="font-medium">Versiones del informe</h2>
              <ul className="space-y-1 text-sm">
                {datos.versiones.map((v) => (
                  <li key={v.version} className="flex flex-wrap items-center gap-2">
                    <span>
                      Versión {v.version} · {fechaHora(v.validado_at)} · {v.validado_nombre}
                      {v.motivo ? ` · ${v.motivo}` : ''}
                    </span>
                    <button
                      type="button"
                      className="underline"
                      onClick={() =>
                        setVerVersion(v.version === datos.version_vigente ? null : v.version)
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
        </>
      )}
      {imprimible &&
        cabecera &&
        datos &&
        createPortal(
          <div
            aria-hidden="true"
            className="informe-a4 a-imprimir absolute top-0 -left-[9999px] w-[190mm] text-black print:static print:bg-white"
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
