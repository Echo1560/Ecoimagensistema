import { useEffect, useState, type FormEvent } from 'react'
import { useParams } from 'react-router-dom'
import { Aviso } from '@/components/ui/aviso'
import { Button } from '@/components/ui/button'
import { Campo } from '@/components/ui/campo'
import { EstadoCarga } from '@/components/ui/estado-carga'
import { Input } from '@/components/ui/input'
import { useDatosCentro } from '@/features/centro/useDatosCentro'
import { InformeLab } from '@/features/estudios/InformeLab'
import { InformeImagenImpreso } from '@/features/informes/InformeImagenImpreso'
import type { ResultadosEstudio } from '@/features/estudios/resultados'
import type { CabeceraEstudio } from '@/features/estudios/resultadosApi'
import { mensajeDeError } from '@/lib/errores'
import { formatearFecha } from '@/lib/fechas'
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
    <main className="min-h-screen bg-background p-4 print:p-0">
      <div className="mx-auto max-w-2xl space-y-4">
        <header className="print:hidden">
          <h1 className="text-2xl font-semibold">{centro.nombre_comercial}</h1>
          <p className="text-sm text-muted-foreground">Resultados de sus exámenes</p>
        </header>

        {cargando && <EstadoCarga forma="ficha" filas={2} />}

        {!cargando && aviso && (
          <Aviso tipo="atencion" role="alert">
            {mensajeEstado(aviso)}
          </Aviso>
        )}

        {!cargando && !aviso && !orden && (
          <form
            onSubmit={confirmar}
            className="space-y-4 rounded-lg border bg-surface p-4 shadow-sm sm:p-6"
            noValidate
          >
            <p className="text-sm">
              Para proteger sus datos, confirme la <strong>fecha de nacimiento del paciente</strong>
              .
            </p>
            <Campo etiqueta="Fecha de nacimiento">
              {(c) => (
                <Input
                  {...c}
                  type="date"
                  required
                  value={fecha}
                  max={new Date().toISOString().slice(0, 10)}
                  onChange={(e) => setFecha(e.target.value)}
                />
              )}
            </Campo>
            {error && <Aviso tipo="error">{error}</Aviso>}
            <Button type="submit" className="w-full" cargando={enviando} disabled={!fecha}>
              {enviando ? 'Verificando…' : 'Ver mis resultados'}
            </Button>
          </form>
        )}

        {orden && !informe && (
          <section className="space-y-4 rounded-lg border bg-surface p-4 shadow-sm sm:p-6">
            <div>
              <p className="font-semibold">{orden.paciente}</p>
              <p className="text-sm text-muted-foreground">
                Orden {orden.orden} del {formatearFecha(orden.fecha)}. Este enlace vence el{' '}
                {formatearFecha(orden.expira_at)}.
              </p>
            </div>
            {error && <Aviso tipo="error">{error}</Aviso>}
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
                      <Button
                        variant="contorno"
                        cargando={ocupado === `informe-${e.id}`}
                        disabled={ocupado !== null}
                        onClick={() => void verInforme(e)}
                      >
                        {ocupado === `informe-${e.id}` ? 'Abriendo…' : 'Ver informe'}
                      </Button>
                    )}
                    {e.archivos.map((a) => (
                      <Button
                        key={a.id}
                        variant="contorno"
                        // El nombre del archivo puede ser largo: en el celular se parte.
                        className="max-w-full min-w-0 shrink break-all whitespace-normal"
                        cargando={ocupado === `archivo-${a.id}`}
                        disabled={ocupado !== null}
                        onClick={() => void descargarArchivo(e, a)}
                      >
                        {ocupado === `archivo-${a.id}` ? 'Preparando…' : `Descargar ${a.nombre}`}
                      </Button>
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
              <Button onClick={() => window.print()}>Imprimir o guardar PDF</Button>
              <Button variant="contorno" onClick={() => setInforme(null)}>
                Volver
              </Button>
            </div>
            <div className="informe-a4 a-imprimir papel rounded border print:border-0">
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
