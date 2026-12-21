import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useParams } from 'react-router-dom'
import { BadgeEstudio } from '@/components/ui/badge-estado'
import { buttonVariants } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { useAuth } from '@/features/auth/auth-context'
import { esAdminONegocio } from '@/features/auth/permisos'
import { useDatosCentro } from '@/features/centro/useDatosCentro'
import { cambiarEstado, validarEstudio } from '@/features/estudios/api'
import { fechaHora } from '@/features/estudios/resultados'
import { cabeceraEstudio, type CabeceraEstudio } from '@/features/estudios/resultadosApi'
import { mensajeDeError } from '@/lib/errores'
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
        setContenido(
          origen
            ? {
                plantillaId: origen.plantilla_id,
                titulo: origen.titulo,
                secciones: origen.secciones.map((s) => ({ ...s })),
                conclusion: origen.conclusion,
              }
            : null,
        )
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
    }
  }

  async function guardar() {
    if (contenido) await guardarInforme(id, contenido)
  }

  function cambiarSeccion(i: number, texto: string) {
    setContenido((c) =>
      c ? { ...c, secciones: c.secciones.map((s, j) => (j === i ? { ...s, texto } : s)) } : c,
    )
  }

  if (!Number.isInteger(id)) return <p role="alert">Estudio no válido.</p>

  const vistaFirmada = datos?.informe ?? null
  const conclusionVacia = (contenido?.conclusion ?? '').trim() === ''

  return (
    <section aria-label="Informe del estudio" className="mx-auto max-w-4xl space-y-3">
      <Link to={esRecepcion ? '/recepcion' : '/estudios'} className="text-sm underline">
        {esRecepcion ? '← Volver a Recepción' : '← Volver a Estudios'}
      </Link>
      <h1 className="text-2xl font-semibold">Informe del estudio</h1>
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
        <div role="status" aria-label="Cargando informe" className="space-y-2">
          <Skeleton className="h-8" />
          <Skeleton className="h-24" />
        </div>
      )}

      {datos && (
        <>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <BadgeEstudio estado={datos.estado} />
            {esCorreccion && (
              <span className="rounded-full bg-estado-validar px-2.5 py-0.5 font-medium text-estado-validar-fg">
                Corrección en borrador (versión {borrador.version})
              </span>
            )}
            {!esCorreccion && vistaFirmada && vistaFirmada.version > 1 && (
              <span className="rounded-full bg-estado-validar px-2.5 py-0.5 font-medium text-estado-validar-fg">
                Informe corregido — versión {vistaFirmada.version}
              </span>
            )}
          </div>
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
              className="space-y-2 rounded-lg border bg-card p-3"
              onSubmit={(ev) => {
                ev.preventDefault()
                const p = plantillas.find((x) => String(x.id) === eligiendo)
                setContenido(p ? dePlantilla(p) : EN_BLANCO)
              }}
            >
              <label htmlFor="plantilla" className="block text-sm font-medium">
                Plantilla del informe
              </label>
              <select
                id="plantilla"
                value={eligiendo}
                onChange={(ev) => setEligiendo(ev.target.value)}
                className="min-h-10 w-full rounded-md border bg-background px-2 text-sm"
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
                <>
                  <div>
                    <label htmlFor="titulo-informe" className="block text-sm font-medium">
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
                      <label htmlFor={`sec-${i}`} className="block text-sm font-medium">
                        {s.titulo}
                      </label>
                      <Textarea
                        id={`sec-${i}`}
                        value={s.texto}
                        rows={3}
                        maxLength={4000}
                        onChange={(ev) => cambiarSeccion(i, ev.target.value)}
                      />
                    </div>
                  ))}
                  <div>
                    <label htmlFor="conclusion-informe" className="block text-sm font-medium">
                      Conclusión <span aria-hidden="true">*</span>
                    </label>
                    <Textarea
                      id="conclusion-informe"
                      value={contenido.conclusion}
                      rows={3}
                      maxLength={4000}
                      onChange={(ev) => setContenido({ ...contenido, conclusion: ev.target.value })}
                    />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Reemplace cada ___ por el dato del estudio. La conclusión es obligatoria para
                    enviar a validar. Las imágenes se siguen subiendo desde Estudios.
                  </p>
                </>
              ) : (
                <article className="space-y-3 rounded-lg border bg-card p-3 text-sm">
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
                      {vistaFirmada.validado_at ? ` · ${fechaHora(vistaFirmada.validado_at)}` : ''}
                    </p>
                  )}
                </article>
              )}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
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
                  onClick={() =>
                    void ejecutar(async () => {
                      await descartarCorreccionInforme(id)
                      return 'Corrección descartada.'
                    })
                  }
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
          </div>
          {enProceso && editable && conclusionVacia && contenido && (
            <p className="text-sm font-medium text-estado-validar-fg">
              Escriba la conclusión para poder enviar a validar.
            </p>
          )}

          {pidiendoMotivo && (
            <form
              className="space-y-2 rounded-lg border bg-card p-3"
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
                {datos.versiones.map((v, i) => (
                  <li key={v.version} className="flex flex-wrap items-center gap-2">
                    <span>
                      Versión {v.version} · {fechaHora(v.validado_at)} · {v.validado_nombre}
                      {v.motivo_correccion ? ` · ${v.motivo_correccion}` : ''}
                    </span>
                    <button
                      type="button"
                      className="underline"
                      onClick={() => setVerVersion(i === 0 ? null : v.version)}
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
        </>
      )}
      {imprimible &&
        cabecera &&
        vistaFirmada &&
        createPortal(
          <div
            aria-hidden="true"
            className="informe-a4 a-imprimir absolute top-0 -left-[9999px] w-[190mm] text-black print:static print:bg-white"
          >
            <InformeImagenImpreso cabecera={cabecera} informe={vistaFirmada} centro={centro} />
          </div>,
          document.body,
        )}
    </section>
  )
}
