import { useEffect, useMemo, useRef, useState } from 'react'
import { Pencil, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { Aviso, AvisoReintentar } from '@/components/ui/aviso'
import { BarraFiltros } from '@/components/ui/barra-filtros'
import { Button } from '@/components/ui/button'
import { CabeceraPagina } from '@/components/ui/cabecera-pagina'
import { Campo } from '@/components/ui/campo'
import { DialogoConfirmar } from '@/components/ui/dialogo-confirmar'
import { DialogoFormulario } from '@/components/ui/dialogo-formulario'
import { EmptyState } from '@/components/ui/empty-state'
import { EstadoCarga } from '@/components/ui/estado-carga'
import { Input } from '@/components/ui/input'
import { SelectNativo } from '@/components/ui/select-nativo'
import { Tabla } from '@/components/ui/tabla'
import { useAuth } from '@/features/auth/auth-context'
import { ETIQUETA_ROL, esRol, type Perfil } from '@/features/auth/permisos'
import { mensajeDeError } from '@/lib/errores'
import { useFormularioDialogo } from '@/lib/formulario'
import { contar } from '@/lib/utils'
import { administrarUsuario, listarAreas, listarUsuarios, type Area } from './api'

interface Formulario {
  id: string | null
  correo: string
  clave: string
  nombre: string
  rol: string
  area: string
  registro: string
}

const VACIO: Formulario = {
  id: null,
  correo: '',
  clave: '',
  nombre: '',
  rol: 'recepcion',
  area: '',
  registro: '',
}

const nombreRol = (rol: string) => (esRol(rol) ? ETIQUETA_ROL[rol] : rol)

export function UsuariosPage() {
  const { perfil: yo } = useAuth()
  const [usuarios, setUsuarios] = useState<Perfil[]>([])
  const [areas, setAreas] = useState<Area[]>([])
  const [cargando, setCargando] = useState(true)
  const [errorCarga, setErrorCarga] = useState('')
  const [errorActivar, setErrorActivar] = useState('')
  const [errorGuardar, setErrorGuardar] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [busqueda, setBusqueda] = useState('')
  const [version, setVersion] = useState(0)
  const form = useFormularioDialogo(VACIO)
  // El usuario se conserva al cerrar, para que el texto no cambie mientras el diálogo se desvanece.
  const [porDesactivar, setPorDesactivar] = useState<Perfil | null>(null)
  const [confirmando, setConfirmando] = useState(false)
  const activando = useRef(false)

  useEffect(() => {
    let vigente = true
    Promise.all([listarUsuarios(), listarAreas()])
      .then(([u, a]) => {
        if (!vigente) return
        setUsuarios(u)
        setAreas(a)
        setErrorCarga('')
      })
      .catch((e: unknown) => {
        if (vigente) setErrorCarga(mensajeDeError(e))
      })
      .finally(() => {
        if (vigente) setCargando(false)
      })
    return () => {
      vigente = false
    }
  }, [version])

  const recargar = () => setVersion((v) => v + 1)

  const visibles = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    return usuarios.filter(
      (u) => u.nombre.toLowerCase().includes(q) || nombreRol(u.rol).toLowerCase().includes(q),
    )
  }, [usuarios, busqueda])

  function abrir(datos: Formulario) {
    setErrorActivar('')
    setErrorGuardar('')
    form.abrir(datos)
  }

  function cerrar() {
    form.cerrar()
    // La contraseña escrita no se queda en memoria.
    form.cambiar({ clave: '' })
  }

  async function guardar() {
    const f = form.valores
    const datos = {
      nombre: f.nombre,
      rol: f.rol,
      area: f.rol === 'tecnico' ? f.area || null : null,
      registro_profesional: f.registro || null,
    }
    setGuardando(true)
    setErrorGuardar('')
    try {
      await administrarUsuario(
        f.id
          ? { accion: 'editar', id: f.id, ...datos }
          : { accion: 'crear', correo: f.correo, clave: f.clave, ...datos },
      )
      cerrar()
      toast.success('Usuario guardado.')
      recargar()
    } catch (e) {
      setErrorGuardar(mensajeDeError(e))
    } finally {
      setGuardando(false)
    }
  }

  async function activar(u: Perfil) {
    // El botón no se deshabilita, para no perder el foco: la referencia frena el doble clic.
    if (activando.current) return
    activando.current = true
    setErrorActivar('')
    try {
      await administrarUsuario({ accion: 'activar', id: u.id })
      toast.success(`${u.nombre} activado.`)
    } catch (e) {
      setErrorActivar(mensajeDeError(e))
    } finally {
      activando.current = false
      recargar()
    }
  }

  async function desactivar(u: Perfil) {
    try {
      await administrarUsuario({ accion: 'desactivar', id: u.id })
      toast.success(`${u.nombre} desactivado.`)
    } finally {
      // Falle o no, la tabla muestra el estado real.
      recargar()
    }
  }

  return (
    <section className="space-y-4">
      <CabeceraPagina
        titulo="Usuarios"
        ayuda="Quién puede entrar al sistema y con qué rol."
        acciones={
          <Button onClick={() => abrir(VACIO)}>
            <Plus aria-hidden />
            Nuevo usuario
          </Button>
        }
      />

      {errorCarga && <AvisoReintentar alReintentar={recargar}>{errorCarga}</AvisoReintentar>}
      {errorActivar && <Aviso tipo="error">{errorActivar}</Aviso>}

      <BarraFiltros
        etiqueta="Filtrar usuarios"
        busqueda={{
          etiqueta: 'Buscar usuario',
          valor: busqueda,
          alCambiar: setBusqueda,
          placeholder: 'Nombre o rol',
        }}
        activos={busqueda !== ''}
        alLimpiar={() => setBusqueda('')}
        resultados={cargando ? undefined : contar(visibles.length, 'usuario', 'usuarios')}
      />

      {cargando ? (
        <EstadoCarga />
      ) : errorCarga && usuarios.length === 0 ? null : (
        <Tabla
          titulo="Usuarios"
          tarjetas
          columnas={[
            {
              clave: 'nombre',
              titulo: 'Nombre',
              className: 'font-medium',
              celda: (u) => u.nombre,
            },
            { clave: 'rol', titulo: 'Rol', celda: (u) => nombreRol(u.rol) },
            {
              clave: 'area',
              titulo: 'Área',
              celda: (u) => areas.find((a) => a.codigo === u.area)?.nombre ?? '—',
            },
            {
              clave: 'estado',
              titulo: 'Estado',
              celda: (u) => (u.activo ? 'Activo' : 'Desactivado'),
            },
          ]}
          filas={visibles}
          claveFila={(u) => u.id}
          acciones={(u) => (
            <>
              <Button
                variant="contorno"
                size="sm"
                aria-label={`Editar a ${u.nombre}`}
                onClick={() =>
                  abrir({
                    id: u.id,
                    correo: '',
                    clave: '',
                    nombre: u.nombre,
                    rol: u.rol,
                    area: u.area ?? '',
                    registro: u.registro_profesional ?? '',
                  })
                }
              >
                <Pencil aria-hidden />
                Editar
              </Button>
              {u.id !== yo?.id && (
                <Button
                  variant="fantasma"
                  size="sm"
                  aria-label={`${u.activo ? 'Desactivar' : 'Activar'} a ${u.nombre}`}
                  onClick={() => {
                    if (!u.activo) {
                      void activar(u)
                      return
                    }
                    setErrorActivar('')
                    setPorDesactivar(u)
                    setConfirmando(true)
                  }}
                >
                  {u.activo ? 'Desactivar' : 'Activar'}
                </Button>
              )}
            </>
          )}
          vacio={
            <EmptyState
              titulo="Ningún usuario coincide"
              descripcion="Pruebe con otro nombre o rol."
              accion={
                <Button variant="contorno" onClick={() => setBusqueda('')}>
                  Limpiar filtros
                </Button>
              }
            />
          }
        />
      )}

      {porDesactivar && (
        <DialogoConfirmar
          abierto={confirmando}
          alCambiar={setConfirmando}
          titulo={`¿Desactivar a ${porDesactivar.nombre}?`}
          descripcion="Perderá el acceso: no podrá entrar con su contraseña ni con su PIN. Lo que registró se conserva y puede volver a activarlo cuando quiera."
          confirmar="Sí, desactivar"
          alConfirmar={() => desactivar(porDesactivar)}
        />
      )}

      <DialogoFormulario
        abierto={form.abierto}
        alCerrar={cerrar}
        titulo={form.valores.id === null ? 'Nuevo usuario' : 'Editar usuario'}
        conCambios={form.conCambios}
        guardando={guardando}
        error={errorGuardar}
        alEnviar={() => void guardar()}
      >
        {form.valores.id === null && (
          <>
            <Campo etiqueta="Correo">
              {(c) => (
                <Input
                  {...c}
                  type="email"
                  autoComplete="off"
                  required
                  value={form.valores.correo}
                  onChange={(e) => form.cambiar({ correo: e.target.value })}
                />
              )}
            </Campo>
            <Campo etiqueta="Contraseña inicial" ayuda="Mínimo 8 caracteres.">
              {(c) => (
                <Input
                  {...c}
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={form.valores.clave}
                  onChange={(e) => form.cambiar({ clave: e.target.value })}
                />
              )}
            </Campo>
          </>
        )}
        <Campo etiqueta="Nombre completo">
          {(c) => (
            <Input
              {...c}
              required
              maxLength={120}
              value={form.valores.nombre}
              onChange={(e) => form.cambiar({ nombre: e.target.value })}
            />
          )}
        </Campo>
        <Campo
          etiqueta="Rol"
          ayuda={form.valores.id === yo?.id ? 'No puede cambiar su propio rol.' : undefined}
        >
          {(c) => (
            <SelectNativo
              {...c}
              value={form.valores.rol}
              onChange={(e) => form.cambiar({ rol: e.target.value })}
              disabled={form.valores.id === yo?.id}
            >
              {(Object.keys(ETIQUETA_ROL) as (keyof typeof ETIQUETA_ROL)[]).map((r) => (
                <option key={r} value={r}>
                  {ETIQUETA_ROL[r]}
                </option>
              ))}
            </SelectNativo>
          )}
        </Campo>
        {form.valores.rol === 'tecnico' && (
          <Campo etiqueta="Área">
            {(c) => (
              <SelectNativo
                {...c}
                required
                value={form.valores.area}
                onChange={(e) => form.cambiar({ area: e.target.value })}
              >
                <option value="">Seleccione un área</option>
                {areas.map((a) => (
                  <option key={a.codigo} value={a.codigo}>
                    {a.nombre}
                  </option>
                ))}
              </SelectNativo>
            )}
          </Campo>
        )}
        <Campo etiqueta="Registro profesional" opcional>
          {(c) => (
            <Input
              {...c}
              maxLength={60}
              value={form.valores.registro}
              onChange={(e) => form.cambiar({ registro: e.target.value })}
            />
          )}
        </Campo>
      </DialogoFormulario>
    </section>
  )
}
