import { campoBase } from '@/components/ui/input'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useEffect, useState, type FormEvent } from 'react'
import { useParams } from 'react-router-dom'
import { useDatosCentro } from '@/features/centro/useDatosCentro'
import { InformeLab } from '@/features/estudios/InformeLab'
import { InformeImagenImpreso } from '@/features/informes/InformeImagenImpreso'
import type { ResultadosEstudio } from '@/features/estudios/resultados'
import type { CabeceraEstudio } from '@/features/estudios/resultadosApi'
import { mensajeDeError } from '@/lib/errores'
import {
  abrirEnlace,
  consultarEnlace,
  descargarResultado,
  mensajeEstado,
  tokenValido,
  type ArchivoPublico,
  type EstudioPublico,
  type InformePublico,
  type InformePublicoLab,
  type OrdenPublica,
  type RespuestaNoValida,
} from './api'

const BOTON = cn(buttonVariants({ variant: 'principal', size: 'sm' }), 'print:hidden')
const BOTON_SECUNDARIO = buttonVariants({ variant: 'contorno', size: 'sm' })

function fechaCorta(iso: string): string {
  return new Date(iso).toLocaleDateString('es-EC', {
    timeZone: 'America/Guayaquil',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })
}

/** Adapta el informe público al componente del informe impreso del sistema. */
function paraInforme(i: InformePublicoLab): {
  cabecera: CabeceraEstudio
  datos: ResultadosEstudio
} {
  return {
    cabecera: {
      id: i.estudio_id,
      estado: 'COMPLETADO',
      area: 'LAB',
      servicio: i.servicio,
      ordenCodigo: i.orden,
      paciente: i.paciente,
    },
    datos: {
      estudio_id: i.estudio_id,
      estado: 'COMPLETADO',
      version: i.version,
      version_vigente: i.version,
      version_borrador: null,
      motivo_correccion: i.motivo_correccion,
      validado_at: i.validado_at,
      validado_nombre: i.validado_nombre,
      validado_registro: i.validado_registro,
      versiones: [],
      parametros: i.parametros.map((p) => ({
        ...p,
        decimales: null,
        opciones: null,
        obligatorio: false,
        origen: null,
        equipo: null,
      })),
    },
  }
}

/**
 * Página pública de resultados (M6-02): `/#/r/<token>`, sin sesión. El paciente
 * confirma su fecha de nacimiento y descarga sus resultados. Cada descarga queda
 * registrada; 5 fechas incorrectas bloquean el enlace temporalmente.
 */
export function ResultadosPacientePage() {
  const centro = useDatosCentro()
  const { token } = useParams()
  const valido = tokenValido(token)
  const [aviso, setAviso] = useState<RespuestaNoValida | null>(
    valido ? null : { estado: 'NO_ENCONTRADO' },
  )
  const [cargando, setCargando] = useState(valido)
  const [error, setError] = useState('')
  const [fecha, setFecha] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [orden, setOrden] = useState<OrdenPublica | null>(null)
  const [informe, setInforme] = useState<InformePublico | null>(null)
  const [ocupado, setOcupado] = useState<string | null>(null)

  useEffect(() => {
    if (!tokenValido(token)) return
    let vigente = true
    consultarEnlace(token)
      .then((r) => {
        if (!vigente) return
        if (r.estado !== 'OK') setAviso(r)
      })
      .catch((e: unknown) => {
        if (vigente) setError(mensajeDeError(e))
      })
      .finally(() => {
        if (vigente) setCargando(false)
      })
    return () => {
      vigente = false
    }
  }, [token])

  /** Un estado que no es OK: bloqueo y vencimiento cierran la página; fecha incorrecta, no. */
  function manejarNoValido(r: RespuestaNoValida) {
    if (r.estado === 'FECHA_INCORRECTA' || r.estado === 'NO_DISPONIBLE') {
      setError(mensajeEstado(r))
      return
    }
    setOrden(null)
    setInforme(null)
    setAviso(r)
  }

  async function confirmar(e: FormEvent) {
    e.preventDefault()
    if (!tokenValido(token) || !fecha) return
    setEnviando(true)
    setError('')
    try {
      const r = await abrirEnlace(token, fecha)
      if (r.estado === 'OK') setOrden(r)
      else manejarNoValido(r as RespuestaNoValida)
    } catch (e) {
      setError(mensajeDeError(e))
    } finally {
      setEnviando(false)
    }
  }

  async function verInforme(estudio: EstudioPublico) {
    if (!tokenValido(token)) return
    setOcupado(`informe-${estudio.id}`)
    setError('')
    try {
      const r = await descargarResultado(token, fecha, estudio.id)
      if (r.estado !== 'OK') manejarNoValido(r)
      else if (r.tipo === 'INFORME') setInforme(r.informe)
    } catch (e) {
      setError(mensajeDeError(e))
    } finally {
      setOcupado(null)
    }
  }

  async function descargarArchivo(estudio: EstudioPublico, archivo: ArchivoPublico) {
    if (!tokenValido(token)) return
    setOcupado(`archivo-${archivo.id}`)
    setError('')
    try {
      const r = await descargarResultado(token, fecha, estudio.id, archivo.id)
      if (r.estado !== 'OK') manejarNoValido(r)
      // La URL lleva `download`: el navegador baja el archivo sin salir de la página.
      else if (r.tipo === 'ARCHIVO') window.location.assign(r.url)
    } catch (e) {
      setError(mensajeDeError(e))
    } finally {
      setOcupado(null)
    }
  }

  return (
    <main className="min-h-screen bg-background p-4 print:bg-white print:p-0">
      <div className="mx-auto max-w-2xl space-y-4">
        <header className="print:hidden">
          <h1 className="text-xl font-semibold">{centro.nombre_comercial}</h1>
          <p className="text-sm text-muted-foreground">Resultados de sus exámenes</p>
        </header>

        {cargando && <p className="text-sm text-muted-foreground">Cargando…</p>}

        {!cargando && aviso && (
          <p
            role="alert"
            className="rounded-lg bg-estado-validar p-4 font-medium text-estado-validar-fg"
          >
            {mensajeEstado(aviso)}
          </p>
        )}

        {!cargando && !aviso && !orden && (
          <form
            onSubmit={confirmar}
            className="space-y-4 rounded-lg border bg-card p-6 shadow-sm"
            noValidate
          >
            <p className="text-sm">
              Para proteger sus datos, confirme la <strong>fecha de nacimiento del paciente</strong>
              .
            </p>
            <div className="space-y-1">
              <label htmlFor="fecha-nacimiento" className="text-sm font-medium">
                Fecha de nacimiento
              </label>
              <input
                id="fecha-nacimiento"
                type="date"
                required
                value={fecha}
                max={new Date().toISOString().slice(0, 10)}
                onChange={(e) => setFecha(e.target.value)}
                className={`${campoBase} min-h-10`}
              />
            </div>
            {error && (
              <p role="alert" className="rounded-md bg-error p-2 text-sm text-error-fg">
                {error}
              </p>
            )}
            <button type="submit" className={`${BOTON} w-full`} disabled={enviando || !fecha}>
              {enviando ? 'Verificando…' : 'Ver mis resultados'}
            </button>
          </form>
        )}

        {orden && !informe && (
          <section className="space-y-4 rounded-lg border bg-card p-6 shadow-sm">
            <div>
              <p className="font-semibold">{orden.paciente}</p>
              <p className="text-sm text-muted-foreground">
                Orden {orden.orden} del {fechaCorta(`${orden.fecha}T12:00:00Z`)}. Este enlace vence
                el {fechaCorta(orden.expira_at)}.
              </p>
            </div>
            {error && (
              <p role="alert" className="rounded-md bg-error p-2 text-sm text-error-fg">
                {error}
              </p>
            )}
            <ul className="divide-y">
              {orden.estudios.map((e) => (
                <li key={e.id} className="space-y-2 py-3">
                  <p>
                    <span className="font-medium">{e.servicio}</span>{' '}
                    <span className="text-sm text-muted-foreground">({e.area})</span>
                  </p>
                  {!e.listo && <p className="text-sm text-muted-foreground">Todavía en proceso.</p>}
                  {e.listo && !e.informe && e.archivos.length === 0 && (
                    <p className="text-sm text-muted-foreground">
                      Listo. Retírelo en el centro presentando su cédula.
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {e.informe && (
                      <button
                        type="button"
                        className={BOTON_SECUNDARIO}
                        disabled={ocupado !== null}
                        onClick={() => void verInforme(e)}
                      >
                        {ocupado === `informe-${e.id}` ? 'Abriendo…' : 'Ver informe'}
                      </button>
                    )}
                    {e.archivos.map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        className={BOTON_SECUNDARIO}
                        disabled={ocupado !== null}
                        onClick={() => void descargarArchivo(e, a)}
                      >
                        {ocupado === `archivo-${a.id}` ? 'Preparando…' : `Descargar ${a.nombre}`}
                      </button>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {informe && (
          <section className="space-y-3">
            <div className="flex flex-wrap gap-2 print:hidden">
              <button type="button" className={BOTON} onClick={() => window.print()}>
                Imprimir o guardar PDF
              </button>
              <button type="button" className={BOTON_SECUNDARIO} onClick={() => setInforme(null)}>
                Volver
              </button>
            </div>
            <div className="informe-a4 a-imprimir rounded border bg-white text-black print:border-0">
              {'tipo' in informe && informe.tipo === 'IMAGEN' ? (
                <InformeImagenImpreso
                  cabecera={{
                    id: informe.estudio_id,
                    estado: 'COMPLETADO',
                    area: 'IMAGEN',
                    servicio: informe.servicio,
                    ordenCodigo: informe.orden,
                    paciente: informe.paciente,
                  }}
                  informe={{
                    id: informe.estudio_id,
                    version: informe.version,
                    estado: 'FIRMADO',
                    plantilla_id: null,
                    plantilla_nombre: null,
                    titulo: informe.titulo,
                    secciones: informe.secciones,
                    conclusion: informe.conclusion,
                    motivo_correccion: informe.motivo_correccion,
                    validado_at: informe.validado_at,
                    validado_nombre: informe.validado_nombre,
                    validado_registro: informe.validado_registro,
                  }}
                  centro={centro}
                />
              ) : (
                <InformeLab {...paraInforme(informe as InformePublicoLab)} centro={centro} />
              )}
            </div>
          </section>
        )}
      </div>
    </main>
  )
}
