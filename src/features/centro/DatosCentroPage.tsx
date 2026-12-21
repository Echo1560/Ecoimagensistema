import { useEffect, useState, type ComponentProps, type FormEvent } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useAuth } from '@/features/auth/auth-context'
import { esAdminONegocio } from '@/features/auth/permisos'
import { mensajeDeError } from '@/lib/errores'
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
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)

  useEffect(() => {
    let vigente = true
    obtenerDatosCentro()
      .then((d) => {
        if (!vigente) return
        setGuardados(d)
        setForm(aFormulario(d))
        setLogo(d.logo_ruta)
      })
      .catch((e: unknown) => {
        if (vigente) setError(mensajeDeError(e))
      })
    return () => {
      vigente = false
    }
  }, [])

  function cambiar(campo: keyof Formulario, valor: string) {
    setForm((f) => (f ? { ...f, [campo]: valor } : f))
  }

  function elegirArchivo(f: File | undefined) {
    setError('')
    if (!f) return
    const e = errorArchivoLogo(f)
    if (e) {
      setError(e)
      setArchivo(null)
      return
    }
    setArchivo(f)
  }

  async function guardar(e: FormEvent) {
    e.preventDefault()
    if (!form) return
    setGuardando(true)
    setError('')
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
      <label className="space-y-1 text-sm font-medium">
        {etiqueta}
        <Input
          value={form[clave]}
          onChange={(e) => cambiar(clave, e.target.value)}
          readOnly={!puedeEditar}
          {...extra}
        />
      </label>
    )

  return (
    <section className="space-y-4">
      <div>
        <p className="text-sm text-muted-foreground">Configuración</p>
        <h1 className="text-2xl font-semibold">Datos del centro</h1>
        <p className="text-sm text-muted-foreground">
          Encabezan el recibo, los turnos, los informes y el historial impreso.
          {!puedeEditar && ' Solo el Administrador o el Dueño pueden cambiarlos.'}
        </p>
      </div>

      {error && (
        <p
          role="alert"
          className="rounded border border-destructive/40 bg-error p-3 text-sm text-error-fg"
        >
          {error}
        </p>
      )}

      {!form ? (
        !error && <p role="status">Cargando…</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,36rem)_minmax(0,1fr)]">
          <form
            aria-label="Datos del centro"
            onSubmit={(e) => void guardar(e)}
            className="grid gap-3 rounded-lg border bg-surface p-4"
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

            <fieldset className="space-y-2 text-sm">
              <legend className="font-medium">Logo (opcional)</legend>
              {logo && !archivo && (
                <img
                  src={urlLogo(logo) ?? undefined}
                  alt="Logo actual del centro"
                  className="max-h-20 max-w-48 rounded border bg-white p-1"
                />
              )}
              {puedeEditar && (
                <>
                  <label className="block space-y-1">
                    <span>{logo ? 'Cambiar logo' : 'Subir logo'} (PNG, JPG o SVG, hasta 2 MB)</span>
                    <input
                      type="file"
                      accept={ACCEPT_LOGO}
                      onChange={(e) => elegirArchivo(e.target.files?.[0])}
                      className="block text-sm"
                    />
                  </label>
                  {archivo && (
                    <p>Se guardará «{archivo.name}». En los tickets sale en blanco y negro.</p>
                  )}
                  {(logo || archivo) && (
                    <Button
                      type="button"
                      variant="contorno"
                      size="sm"
                      onClick={() => {
                        setLogo(null)
                        setArchivo(null)
                      }}
                    >
                      Quitar logo
                    </Button>
                  )}
                </>
              )}
            </fieldset>

            {puedeEditar && (
              <div>
                <Button type="submit" cargando={guardando} disabled={guardando}>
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
                className="w-[72mm] max-w-full rounded border bg-white p-2 text-[12px] leading-snug text-black"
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
