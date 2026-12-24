import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type FormEvent,
} from 'react'
import { toast } from 'sonner'
import { Aviso, AvisoReintentar } from '@/components/ui/aviso'
import { Button } from '@/components/ui/button'
import { CabeceraPagina } from '@/components/ui/cabecera-pagina'
import { Campo } from '@/components/ui/campo'
import { EstadoCarga } from '@/components/ui/estado-carga'
import { Input } from '@/components/ui/input'
import { SelectorArchivo } from '@/components/ui/selector-archivo'
import { useAuth } from '@/features/auth/auth-context'
import { esAdminONegocio } from '@/features/auth/permisos'
import { mensajeDeError } from '@/lib/errores'
import { useCambiosSinGuardar } from '@/lib/salida'
import {
  actualizarDatosCentro,
  obtenerDatosCentro,
  subirLogo,
  urlLogo,
  type DatosCentro,
} from './api'
import { ACCEPT_LOGO, errorArchivoLogo } from './logo'
import { Membrete } from './Membrete'

interface Formulario {
  nombre_comercial: string
  razon_social: string
  ruc: string
  direccion: string
  telefonos: string
  correo: string
}

function aFormulario(d: DatosCentro): Formulario {
  return {
    nombre_comercial: d.nombre_comercial,
    razon_social: d.razon_social ?? '',
    ruc: d.ruc ?? '',
    direccion: d.direccion ?? '',
    telefonos: d.telefonos ?? '',
    correo: d.correo ?? '',
  }
}

/**
 * Configuración → Datos del centro (TITA-241). Todos los roles la ven; solo
 * Admin y Dueño la editan. Lo guardado sale en el siguiente recibo, turno o
 * informe impreso.
 */
export function DatosCentroPage() {
  const { perfil } = useAuth()
  const puedeEditar = esAdminONegocio(perfil?.rol)
  const [guardados, setGuardados] = useState<DatosCentro | null>(null)
  const [form, setForm] = useState<Formulario | null>(null)
  const [logo, setLogo] = useState<string | null>(null)
  const [archivo, setArchivo] = useState<File | null>(null)
  const [errorCarga, setErrorCarga] = useState('')
  const [errorLogo, setErrorLogo] = useState('')
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [version, setVersion] = useState(0)
  const zonaLogo = useRef<HTMLFieldSetElement>(null)

  useCambiosSinGuardar(
    form !== null &&
      guardados !== null &&
      (archivo !== null ||
        logo !== guardados.logo_ruta ||
        JSON.stringify(form) !== JSON.stringify(aFormulario(guardados))),
  )

  const recargar = useCallback(() => setVersion((v) => v + 1), [])

  useEffect(() => {
    let vigente = true
    obtenerDatosCentro()
      .then((d) => {
        if (!vigente) return
        setGuardados(d)
        setForm(aFormulario(d))
        setLogo(d.logo_ruta)
        setErrorCarga('')
      })
      .catch((e: unknown) => {
        if (vigente) setErrorCarga(mensajeDeError(e))
      })
    return () => {
      vigente = false
    }
  }, [version])

  function cambiar(campo: keyof Formulario, valor: string) {
    setForm((f) => (f ? { ...f, [campo]: valor } : f))
  }

  /** Sin archivo quita el que se había elegido; uno que no sirve no reemplaza al anterior. */
  function elegirArchivo(f: File | undefined) {
    const e = f ? errorArchivoLogo(f) : null
    setErrorLogo(e ?? '')
    if (!e) setArchivo(f ?? null)
  }

  async function guardar(e: FormEvent) {
    e.preventDefault()
    if (!form) return
    setGuardando(true)
    setError('')
    setErrorLogo('')
    try {
      const ruta = archivo ? await subirLogo(archivo) : logo
      const d = await actualizarDatosCentro({ ...form, logo_ruta: ruta })
      setGuardados(d)
      setForm(aFormulario(d))
      setLogo(d.logo_ruta)
      setArchivo(null)
      toast.success('Datos del centro guardados')
    } catch (err) {
      setError(mensajeDeError(err))
    } finally {
      setGuardando(false)
    }
  }

  const vistaPrevia: DatosCentro | null = form
    ? {
        nombre_comercial: form.nombre_comercial.trim() || '—',
        razon_social: form.razon_social.trim() || null,
        ruc: form.ruc.trim() || null,
        direccion: form.direccion.trim() || null,
        telefonos: form.telefonos.trim() || null,
        correo: form.correo.trim() || null,
        logo_ruta: logo,
        logo_mono_ruta: logo ? (guardados?.logo_mono_ruta ?? null) : null,
      }
    : null

  const campo = (
    clave: keyof Formulario,
    etiqueta: string,
    extra: Partial<ComponentProps<'input'>> = {},
  ) =>
    form && (
      <Campo etiqueta={etiqueta}>
        {(c) => (
          <Input
            {...c}
            value={form[clave]}
            onChange={(e) => cambiar(clave, e.target.value)}
            readOnly={!puedeEditar}
            {...extra}
          />
        )}
      </Campo>
    )

  return (
    <section className="space-y-4">
      <CabeceraPagina
        titulo="Datos del centro"
        ayuda={`Encabezan el recibo, los turnos, los informes y el historial impreso.${
          puedeEditar ? '' : ' Solo el Administrador o el Dueño pueden cambiarlos.'
        }`}
      />

      {errorCarga && <AvisoReintentar alReintentar={recargar}>{errorCarga}</AvisoReintentar>}

      {!form ? (
        !errorCarga && <EstadoCarga forma="ficha" className="max-w-160" />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,40rem)_minmax(0,1fr)]">
          <form
            aria-label="Datos del centro"
            onSubmit={(e) => void guardar(e)}
            className="grid content-start gap-4 rounded-lg border bg-surface p-4"
          >
            {campo('nombre_comercial', 'Nombre comercial', { required: true, maxLength: 80 })}
            {campo('razon_social', 'Razón social (opcional)', { maxLength: 120 })}
            {campo('ruc', 'RUC (13 dígitos, opcional)', {
              inputMode: 'numeric',
              pattern: '[0-9]{13}',
              title: 'El RUC tiene 13 dígitos',
              maxLength: 13,
            })}
            {campo('direccion', 'Dirección (opcional)', { maxLength: 160 })}
            {campo('telefonos', 'Teléfonos (opcional)', { maxLength: 60 })}
            {campo('correo', 'Correo (opcional)', { type: 'email', maxLength: 120 })}

            <fieldset ref={zonaLogo} className="min-w-0 space-y-2 text-sm">
              <legend className="font-medium">Logo (opcional)</legend>
              {logo && !archivo && (
                <img
                  src={urlLogo(logo) ?? undefined}
                  alt="Logo actual del centro"
                  className="max-h-20 max-w-48 papel rounded border p-1"
                />
              )}
              {puedeEditar && (
                <>
                  <SelectorArchivo
                    etiqueta={logo ? 'Cambiar logo' : 'Subir logo'}
                    ayuda="PNG, JPG o SVG, hasta 2 MB. En los tickets sale en blanco y negro."
                    accept={ACCEPT_LOGO}
                    archivos={archivo ? [archivo] : []}
                    disabled={guardando}
                    alElegir={([f]) => elegirArchivo(f)}
                  />
                  {errorLogo && <Aviso tipo="error">{errorLogo}</Aviso>}
                  {archivo && <p>Se cambiará al guardar.</p>}
                  {logo && !archivo && (
                    <Button
                      variant="contorno"
                      size="sm"
                      onClick={() => {
                        setLogo(null)
                        setErrorLogo('')
                        // El botón desaparece: el foco pasa al selector.
                        zonaLogo.current?.querySelector('input')?.focus()
                      }}
                    >
                      Quitar logo
                    </Button>
                  )}
                </>
              )}
            </fieldset>

            {error && <Aviso tipo="error">{error}</Aviso>}
            {puedeEditar && (
              <div>
                <Button type="submit" cargando={guardando}>
                  Guardar
                </Button>
              </div>
            )}
          </form>

          {vistaPrevia && (
            <div className="space-y-2">
              <h2 className="text-sm font-medium">Vista previa del ticket (80 mm)</h2>
              <div
                aria-label="Vista previa del membrete"
                className="papel w-[72mm] max-w-full rounded border p-2 text-[12px] leading-snug"
              >
                <Membrete datos={vistaPrevia} variante="ticket" />
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
