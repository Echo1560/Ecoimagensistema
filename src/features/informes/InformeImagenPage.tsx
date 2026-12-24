import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useParams } from 'react-router-dom'
import { Aviso } from '@/components/ui/aviso'
import { CabeceraPagina } from '@/components/ui/cabecera-pagina'
import { DialogoConfirmar } from '@/components/ui/dialogo-confirmar'
import { EstadoCarga } from '@/components/ui/estado-carga'
import { FranjaPaciente } from '@/components/ui/franja-paciente'
import { BadgeEstudio } from '@/components/ui/badge-estado'
import { buttonVariants } from '@/components/ui/button'
import { campoBase, Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useAuth } from '@/features/auth/auth-context'
import { esAdminONegocio } from '@/features/auth/permisos'
import { useDatosCentro } from '@/features/centro/useDatosCentro'
import { cambiarEstado, validarEstudio } from '@/features/estudios/api'
import { BarraAcciones } from '@/features/estudios/BarraAcciones'
import { cabeceraEstudio, type CabeceraEstudio } from '@/features/estudios/resultadosApi'
import { mensajeDeError } from '@/lib/errores'
import { formatearFechaHora } from '@/lib/fechas'
import { quitarPaso } from '@/lib/notificaciones'
import { useCambiosSinGuardar, useSalirCon } from '@/lib/salida'
import {
  descartarCorreccionInforme,
  firmarCorreccionInforme,
  guardarInforme,
  iniciarCorreccionInforme,
  listarPlantillas,
  obtenerInforme,
  type ContenidoInforme,
  type InformeDeEstudio,
  type PlantillaInforme,
} from './api'
import { InformeImagenImpreso } from './InformeImagenImpreso'

const BOTON = buttonVariants({ variant: 'contorno', size: 'sm' })
const BOTON_PRIMARIO = buttonVariants({ variant: 'principal', size: 'sm' })

/** El campo enfocado no queda debajo de la barra de acciones. */
const CAMPO_TEXTO = 'scroll-mt-8 scroll-mb-44 sm:scroll-mb-28'

const EN_BLANCO: ContenidoInforme = {
  plantillaId: null,
  titulo: 'Informe',
  secciones: [{ titulo: 'Hallazgos', texto: '' }],
  conclusion: '',
}

function dePlantilla(p: PlantillaInforme): ContenidoInforme {
  return {
    plantillaId: p.id,
    titulo: p.titulo,
    secciones: p.secciones.map((s) => ({ ...s })),
    conclusion: p.conclusion,
  }
}

/**
 * Redacción del informe de un estudio de Ecografía, Rayos X o Dental con una plantilla
 * editable: borrador → enviar a validar → validar y firmar, con correcciones versionadas
 * e impresión con el membrete del centro (TITA-253). El informe es opcional: un estudio
 * también puede completarse solo con archivos.
 */
export function InformeImagenPage() {
  const centro = useDatosCentro()
  const { estudioId } = useParams()
  const id = Number(estudioId)
  const { perfil } = useAuth()
  const esTecnico = perfil?.rol === 'tecnico' || perfil?.rol === 'dueno'
  const esRecepcion = perfil?.rol === 'recepcion'
  const puedeEditar = esTecnico || perfil?.rol === 'admin'
  const puedeEntregar = esRecepcion || esAdminONegocio(perfil?.rol)

  const [cabecera, setCabecera] = useState<CabeceraEstudio | null>(null)
  const [datos, setDatos] = useState<InformeDeEstudio | null>(null)
  const [plantillas, setPlantillas] = useState<PlantillaInforme[]>([])
  const [contenido, setContenido] = useState<ContenidoInforme | null>(null)
  /** Lo último guardado (o la plantilla recién elegida): contra esto se sabe si hay cambios. */
  const [guardado, setGuardado] = useState<ContenidoInforme | null>(null)
  const [descartando, setDescartando] = useState(false)
  const pantalla = useRef<HTMLElement>(null)
  const salirCon = useSalirCon()
  const [verVersion, setVerVersion] = useState<number | null>(null)
  const [motivo, setMotivo] = useState('')
  const [pidiendoMotivo, setPidiendoMotivo] = useState(false)
  const [eligiendo, setEligiendo] = useState('')
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [recarga, setRecarga] = useState(0)

  useEffect(() => {
    let vigente = true
    async function cargar() {
      try {
        const c = await cabeceraEstudio(id)
        const d = await obtenerInforme(id, verVersion ?? undefined)
        const lista = puedeEditar ? await listarPlantillas() : []
        if (!vigente) return
        setCabecera(c)
        setDatos(d)
        setPlantillas(lista.filter((p) => p.activo && p.area === c.area))
        const borrador = verVersion === null && puedeEditar ? d.borrador : null
        const origen = borrador ?? d.informe
        const cargado = origen
          ? {
              plantillaId: origen.plantilla_id,
              titulo: origen.titulo,
              secciones: origen.secciones.map((s) => ({ ...s })),
              conclusion: origen.conclusion,
            }
          : null
        setContenido(cargado)
        setGuardado(cargado)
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

  const borrador = verVersion === null && puedeEditar ? (datos?.borrador ?? null) : null
  const enProceso = datos?.estado === 'EN_PROCESO'
  const firmado = datos !== null && (datos.estado === 'COMPLETADO' || datos.estado === 'ENTREGADO')
  const esCorreccion = borrador !== null && borrador.version > 1
  const editable =
    puedeEditar && verVersion === null && (esCorreccion || (enProceso && datos?.informe == null))
  const imprimible = firmado && datos?.informe != null && verVersion === null && !esCorreccion
  const sinInforme = datos !== null && datos.informe === null && datos.borrador === null

  async function ejecutar(accion: () => Promise<string>) {
    setOcupado(true)
    setError('')
    setAviso('')
    try {
      setAviso(await accion())
      recargar()
    } catch (e) {
      // No se recarga: se conserva lo escrito.
      setError(mensajeDeError(e))
    } finally {
      setOcupado(false)
      // El botón pulsado se deshabilitó y soltó el foco: se queda en la pantalla.
      if (document.activeElement === document.body) pantalla.current?.focus({ preventScroll: true })
    }
  }

  async function guardar() {
    if (!contenido) return
    await guardarInforme(id, contenido)
    setGuardado(contenido)
  }

  function cambiarSeccion(i: number, texto: string) {
    setContenido((c) =>
      c ? { ...c, secciones: c.secciones.map((s, j) => (j === i ? { ...s, texto } : s)) } : c,
    )
  }

  const sinGuardar = editable && JSON.stringify(contenido) !== JSON.stringify(guardado)
  useCambiosSinGuardar(sinGuardar)

  if (!Number.isInteger(id)) return <Aviso tipo="error">Estudio no válido.</Aviso>

  const vistaFirmada = datos?.informe ?? null
  const conclusionVacia = (contenido?.conclusion ?? '').trim() === ''

  return (
    <section
      ref={pantalla}
      tabIndex={-1}
      aria-label="Informe del estudio"
      className="max-w-4xl space-y-4 outline-none"
    >
      <CabeceraPagina
        titulo="Informe del estudio"
        ayuda={cabecera?.servicio}
        volver={
          esRecepcion
            ? { a: '/recepcion', etiqueta: 'Volver a Recepción' }
            : { a: '/estudios', etiqueta: 'Volver a Estudios' }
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
      {!datos && !error && <EstadoCarga forma="ficha" filas={6} etiqueta="Cargando informe" />}

      {datos && (
        <>
          {(esCorreccion || (vistaFirmada && vistaFirmada.version > 1)) && (
            <p className="w-fit rounded-full bg-estado-validar px-2.5 py-0.5 text-sm font-medium text-estado-validar-fg">
              {esCorreccion
                ? `Corrección en borrador (versión ${borrador.version})`
                : `Informe corregido — versión ${vistaFirmada?.version}`}
            </p>
          )}
          {(esCorreccion ? borrador.motivo_correccion : vistaFirmada?.motivo_correccion) && (
            <p className="text-sm">
              <strong>Motivo de la corrección:</strong>{' '}
              {esCorreccion ? borrador.motivo_correccion : vistaFirmada?.motivo_correccion}
            </p>
          )}
          {!esCorreccion && datos.borrador !== null && !puedeEditar && (
            <p className="text-sm font-medium text-estado-validar-fg">
              Hay una corrección en curso de este informe.
            </p>
          )}

          {sinInforme && !firmado && !puedeEditar && (
            <p className="text-sm text-muted-foreground">Este estudio aún no tiene informe.</p>
          )}
          {sinInforme && firmado && (
            <p className="text-sm text-muted-foreground">
              Este estudio se completó con archivos y no tiene informe redactado en el sistema.
            </p>
          )}

          {/* Elegir plantilla para empezar */}
          {sinInforme && enProceso && puedeEditar && !contenido && (
            <form
              className="space-y-2 rounded-lg border bg-card p-4"
              onSubmit={(ev) => {
                ev.preventDefault()
                const p = plantillas.find((x) => String(x.id) === eligiendo)
                const inicial = p ? dePlantilla(p) : EN_BLANCO
                setContenido(inicial)
                setGuardado(inicial)
              }}
            >
              <label htmlFor="plantilla" className="mb-1 block text-sm font-medium">
                Plantilla del informe
              </label>
              <select
                id="plantilla"
                value={eligiendo}
                onChange={(ev) => setEligiendo(ev.target.value)}
                className={`${campoBase} min-h-10`}
              >
                <option value="">Sin plantilla (informe en blanco)</option>
                {plantillas.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nombre}
                  </option>
                ))}
              </select>
              <button type="submit" className={BOTON_PRIMARIO}>
                Redactar informe
              </button>
            </form>
          )}

          {contenido && (
            <div className="space-y-3">
              {editable ? (
                <div className="space-y-4 rounded-lg border bg-card p-4">
                  <div>
                    <label htmlFor="titulo-informe" className="mb-1 block text-sm font-medium">
                      Título del informe
                    </label>
                    <Input
                      id="titulo-informe"
                      value={contenido.titulo}
                      maxLength={150}
                      onChange={(ev) => setContenido({ ...contenido, titulo: ev.target.value })}
                    />
                  </div>
                  {contenido.secciones.map((s, i) => (
                    <div key={`${i}-${s.titulo}`}>
                      <label htmlFor={`sec-${i}`} className="mb-1 block text-sm font-medium">
                        {s.titulo}
                      </label>
                      <Textarea
                        id={`sec-${i}`}
                        value={s.texto}
                        rows={3}
                        className={CAMPO_TEXTO}
                        maxLength={4000}
                        onChange={(ev) => cambiarSeccion(i, ev.target.value)}
                      />
                    </div>
                  ))}
                  <div>
                    <label htmlFor="conclusion-informe" className="mb-1 block text-sm font-medium">
                      Conclusión <span aria-hidden="true">*</span>
                    </label>
                    <Textarea
                      id="conclusion-informe"
                      value={contenido.conclusion}
                      rows={3}
                      className={CAMPO_TEXTO}
                      maxLength={4000}
                      onChange={(ev) => setContenido({ ...contenido, conclusion: ev.target.value })}
                    />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Reemplace cada ___ por el dato del estudio. La conclusión es obligatoria para
                    enviar a validar. Las imágenes se siguen subiendo desde Estudios.
                  </p>
                </div>
              ) : (
                <article className="space-y-3 rounded-lg border bg-card p-4 text-sm">
                  <h2 className="text-lg font-semibold">{contenido.titulo}</h2>
                  {contenido.secciones.map((s, i) => (
                    <div key={`${i}-${s.titulo}`}>
                      <h3 className="font-medium">{s.titulo}</h3>
                      <p className="whitespace-pre-wrap">{s.texto}</p>
                    </div>
                  ))}
                  {contenido.conclusion.trim() !== '' && (
                    <div className="border-t pt-2">
                      <h3 className="font-medium">Conclusión</h3>
                      <p className="whitespace-pre-wrap">{contenido.conclusion}</p>
                    </div>
                  )}
                  {vistaFirmada?.validado_nombre && !esCorreccion && (
                    <p className="border-t pt-2 text-muted-foreground">
                      Firmado por {vistaFirmada.validado_nombre}
                      {vistaFirmada.validado_registro
                        ? ` · Registro ${vistaFirmada.validado_registro}`
                        : ''}
                      {vistaFirmada.validado_at
                        ? ` · ${formatearFechaHora(vistaFirmada.validado_at)}`
                        : ''}
                    </p>
                  )}
                </article>
              )}
            </div>
          )}

          {enProceso && editable && conclusionVacia && contenido && (
            <p className="text-sm font-medium text-estado-validar-fg">
              Escriba la conclusión para poder enviar a validar.
            </p>
          )}

          {!esRecepcion && datos.versiones.length > 1 && (
            <section aria-label="Versiones del informe" className="space-y-1">
              <h2 className="text-lg font-semibold">Versiones del informe</h2>
              <ul className="space-y-1 text-sm">
                {datos.versiones.map((v, i) => (
                  <li key={v.version} className="flex flex-wrap items-center gap-2">
                    <span>
                      Versión {v.version} · {formatearFechaHora(v.validado_at)} ·{' '}
                      {v.validado_nombre}
                      {v.motivo_correccion ? ` · ${v.motivo_correccion}` : ''}
                    </span>
                    <button
                      type="button"
                      className="font-medium text-primary underline underline-offset-4"
                      onClick={() => salirCon(() => setVerVersion(i === 0 ? null : v.version))}
                    >
                      {i === 0 ? 'Ver vigente' : 'Ver esta versión'}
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

          {pidiendoMotivo && (
            <form
              className="space-y-2 rounded-lg border bg-card p-4"
              onSubmit={(ev) => {
                ev.preventDefault()
                void ejecutar(async () => {
                  await iniciarCorreccionInforme(id, motivo.trim())
                  setPidiendoMotivo(false)
                  setMotivo('')
                  setVerVersion(null)
                  return 'Corrección abierta. Edite el informe y firme.'
                })
              }}
            >
              <label htmlFor="motivo-correccion" className="mb-1 block text-sm font-medium">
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
              sinGuardar && <span className="text-muted-foreground">Cambios sin guardar</span>
            }
          >
            {editable && contenido && (
              <button
                type="button"
                disabled={ocupado}
                className={BOTON}
                onClick={() =>
                  void ejecutar(async () => {
                    await guardar()
                    return 'Borrador guardado.'
                  })
                }
              >
                Guardar borrador
              </button>
            )}
            {editable && contenido && !esCorreccion && enProceso && (
              <button
                type="button"
                disabled={ocupado || conclusionVacia}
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
                    void ejecutar(async () => {
                      await validarEstudio(id)
                      return 'Estudio validado y completado.'
                    })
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
            {esCorreccion && esTecnico && (
              <>
                <button
                  type="button"
                  disabled={ocupado || conclusionVacia}
                  className={BOTON_PRIMARIO}
                  onClick={() =>
                    void ejecutar(async () => {
                      await guardar()
                      await firmarCorreccionInforme(id)
                      return 'Corrección firmada: es la nueva versión del informe.'
                    })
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
              vistaFirmada &&
              datos.borrador === null &&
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
          </BarraAcciones>
          <DialogoConfirmar
            abierto={descartando}
            alCambiar={setDescartando}
            titulo="¿Descartar la corrección?"
            descripcion="Se borra el borrador con sus cambios. El informe firmado queda como estaba."
            confirmar="Sí, descartar corrección"
            alConfirmar={() =>
              void ejecutar(async () => {
                await descartarCorreccionInforme(id)
                setGuardado(contenido)
                return 'Corrección descartada.'
              })
            }
          />
        </>
      )}
      {imprimible &&
        cabecera &&
        vistaFirmada &&
        createPortal(
          <div
            aria-hidden="true"
            className="informe-a4 a-imprimir papel absolute top-0 -left-[9999px] w-[190mm] print:static"
          >
            <InformeImagenImpreso cabecera={cabecera} informe={vistaFirmada} centro={centro} />
          </div>,
          document.body,
        )}
    </section>
  )
}
