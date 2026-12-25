import { useEffect, useMemo, useRef, useState } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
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
import { MenuAcciones } from '@/components/ui/menu-acciones'
import { SelectNativo } from '@/components/ui/select-nativo'
import { Tabla } from '@/components/ui/tabla'
import { useAuth } from '@/features/auth/auth-context'
import { ETIQUETA_ROL, esRol, type Perfil } from '@/features/auth/permisos'
import { coincide } from '@/lib/busqueda'
import { ErrorApp, mensajeDeError } from '@/lib/errores'
import { useFormularioDialogo } from '@/lib/formulario'
import { contar } from '@/lib/utils'
import {
  administrarUsuario,
  eliminarUsuario,
  listarAreas,
  listarCorreos,
  listarUsuarios,
  type Area,
} from './api'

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
  const [correos, setCorreos] = useState<Record<string, string>>({})
  // Cuenta elegida para eliminar y dónde tiene registros (vacío = se puede).
  const [porEliminar, setPorEliminar] = useState<{ u: Perfil; historial: string[] } | null>(null)
  const [eliminando, setEliminando] = useState(false)
  const soyDueno = yo?.rol === 'dueno'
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
    // Sin los correos la pantalla sigue sirviendo: el campo sale vacío.
    Promise.all([listarUsuarios(), listarAreas(), listarCorreos().catch(() => ({}))])
      .then(([u, a, c]) => {
        if (!vigente) return
        setCorreos(c)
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
    return usuarios.filter((u) => coincide(busqueda, u.nombre, nombreRol(u.rol)))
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
      const correo = f.correo.trim().toLowerCase()
      await administrarUsuario(
        f.id
          ? {
              accion: 'editar',
              id: f.id,
              ...datos,
              // Solo lo que cambia.
              ...(correo && correo !== correos[f.id]?.toLowerCase() ? { correo } : {}),
              ...(f.clave ? { clave: f.clave } : {}),
            }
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

  async function pedirEliminar(u: Perfil) {
    setErrorActivar('')
    try {
      const { historial } = await eliminarUsuario(u.id, true)
      setPorEliminar({ u, historial })
      setEliminando(true)
    } catch (e) {
      setErrorActivar(mensajeDeError(e))
    }
  }

  async function eliminar(u: Perfil) {
    try {
      const { eliminado, historial } = await eliminarUsuario(u.id)
      // Ganó historial entre la revisión y la confirmación.
      if (!eliminado) {
        throw new ErrorApp(
          'DATO_INVALIDO',
          `${u.nombre} ya tiene registros (${historial.join(', ')}). Desactive la cuenta.`,
        )
      }
      toast.success(`${u.nombre} eliminado.`)
    } finally {
      recargar()
    }
  }

  const conHistorial = porEliminar !== null && porEliminar.historial.length > 0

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
          acciones={(u) =>
            soyDueno && u.rol === 'admin' ? (
              <span className="text-sm text-muted-foreground">Solo el Administrador</span>
            ) : (
              <>
                <Button
                  variant="contorno"
                  size="sm"
                  aria-label={`Editar a ${u.nombre}`}
                  onClick={() =>
                    abrir({
                      id: u.id,
                      correo: correos[u.id] ?? '',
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
                {u.id !== yo?.id && (
                  <MenuAcciones
                    registro={u.nombre}
                    acciones={[
                      {
                        etiqueta: 'Eliminar cuenta',
                        icono: <Trash2 aria-hidden />,
                        peligro: true,
                        alElegir: () => void pedirEliminar(u),
                      },
                    ]}
                  />
                )}
              </>
            )
          }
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

      {porEliminar && (
        <DialogoConfirmar
          abierto={eliminando}
          alCambiar={setEliminando}
          titulo={
            conHistorial
              ? `No se puede eliminar a ${porEliminar.u.nombre}`
              : `¿Eliminar la cuenta de ${porEliminar.u.nombre}?`
          }
          descripcion={
            conHistorial
              ? `La cuenta tiene historial (${porEliminar.historial.join(', ')}) y en el sistema nada se borra. ${
                  porEliminar.u.activo
                    ? 'Puede desactivarla: pierde el acceso y sus registros se conservan.'
                    : 'Ya está desactivada: no puede entrar y sus registros se conservan.'
                }`
              : 'La cuenta no tiene registros. Se borrará definitivamente y quedará anotado en la auditoría.'
          }
          confirmar={
            !conHistorial ? 'Sí, eliminar' : porEliminar.u.activo ? 'Sí, desactivar' : 'Entendido'
          }
          alConfirmar={() => {
            if (!conHistorial) return eliminar(porEliminar.u)
            if (porEliminar.u.activo) return desactivar(porEliminar.u)
          }}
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
        <Campo etiqueta="Correo">
          {(c) => (
            <Input
              {...c}
              type="email"
              autoComplete="off"
              required={form.valores.id === null}
              value={form.valores.correo}
              onChange={(e) => form.cambiar({ correo: e.target.value })}
            />
          )}
        </Campo>
        <Campo
          etiqueta={form.valores.id === null ? 'Contraseña inicial' : 'Contraseña nueva'}
          opcional={form.valores.id !== null}
          ayuda={
            form.valores.id === null
              ? 'Mínimo 8 caracteres.'
              : 'Mínimo 8 caracteres. Déjela vacía para no cambiarla.'
          }
        >
          {(c) => (
            <Input
              {...c}
              type="password"
              required={form.valores.id === null}
              minLength={8}
              autoComplete="new-password"
              value={form.valores.clave}
              onChange={(e) => form.cambiar({ clave: e.target.value })}
            />
          )}
        </Campo>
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
              {(Object.keys(ETIQUETA_ROL) as (keyof typeof ETIQUETA_ROL)[])
                .filter((r) => !soyDueno || r !== 'admin')
                .map((r) => (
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
