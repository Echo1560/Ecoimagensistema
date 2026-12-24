import { useCallback, useEffect, useMemo, useState } from 'react'
import { Layers, Pencil, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { AvisoReintentar } from '@/components/ui/aviso'
import { BarraFiltros } from '@/components/ui/barra-filtros'
import { Button } from '@/components/ui/button'
import { Campo } from '@/components/ui/campo'
import { Casilla } from '@/components/ui/casilla'
import { DialogoFormulario } from '@/components/ui/dialogo-formulario'
import { EmptyState } from '@/components/ui/empty-state'
import { EstadoCarga } from '@/components/ui/estado-carga'
import { Input } from '@/components/ui/input'
import { Tabla, type ColumnaTabla } from '@/components/ui/tabla'
import { aMonto, formatearUSD, sumar } from '@/lib/dinero'
import { mensajeDeError } from '@/lib/errores'
import { useFormularioDialogo } from '@/lib/formulario'
import { contar } from '@/lib/utils'
import { guardarPerfil, listarPerfiles, type PerfilExamen, type Servicio } from './api'

interface Props {
  servicios: Servicio[]
  esAdmin: boolean
}

interface Formulario {
  id: number | null
  nombre: string
  activo: boolean
  /** Identificadores en orden, para que marcar y desmarcar no cuente como cambio. */
  seleccion: number[]
}

const VACIO: Formulario = { id: null, nombre: '', activo: true, seleccion: [] }

const enOrden = (ids: number[]) => [...ids].sort((a, b) => a - b)

function totalPerfil(p: PerfilExamen): string {
  return formatearUSD(sumar(...p.servicios.filter((s) => s.activo).map((s) => aMonto(s.precio))))
}

/** Perfiles de laboratorio: agrupan servicios; cada uno conserva su precio. */
export function PerfilesCatalogo({ servicios, esAdmin }: Props) {
  const [perfiles, setPerfiles] = useState<PerfilExamen[]>([])
  const [cargando, setCargando] = useState(true)
  const [errorCarga, setErrorCarga] = useState('')
  const [busqueda, setBusqueda] = useState('')
  const [filtro, setFiltro] = useState('')
  const [errorNombre, setErrorNombre] = useState('')
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [version, setVersion] = useState(0)
  const form = useFormularioDialogo(VACIO)
  const { seleccion } = form.valores
  const recargar = useCallback(() => setVersion((v) => v + 1), [])

  useEffect(() => {
    let vigente = true
    listarPerfiles()
      .then((p) => {
        if (!vigente) return
        setPerfiles(p)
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

  const q = busqueda.trim().toLowerCase()
  const visibles = perfiles.filter(
    (p) =>
      (esAdmin || p.activo) &&
      (!q ||
        p.nombre.toLowerCase().includes(q) ||
        p.servicios.some((s) => s.nombre.toLowerCase().includes(q))),
  )

  // Un servicio desactivado solo se ofrece si ya está en el perfil (la BD no deja agregarlo).
  const opciones = useMemo(() => {
    const t = filtro.trim().toLowerCase()
    return servicios.filter(
      (s) =>
        (s.activo || seleccion.includes(s.id)) &&
        (!t || s.nombre.toLowerCase().includes(t) || s.codigo.toLowerCase().includes(t)),
    )
  }, [servicios, filtro, seleccion])

  function abrir(datos: Formulario) {
    setErrorNombre('')
    setError('')
    setFiltro('')
    form.abrir(datos)
  }

  function alternarServicio(id: number) {
    form.cambiar({
      seleccion: seleccion.includes(id)
        ? seleccion.filter((x) => x !== id)
        : enOrden([...seleccion, id]),
    })
  }

  async function guardar() {
    const nombre = form.valores.nombre.trim()
    setErrorNombre('')
    setError('')
    if (nombre === '' || nombre.length > 80) {
      setErrorNombre('El nombre del perfil es obligatorio y admite hasta 80 caracteres.')
      return
    }
    if (seleccion.length === 0) {
      setError('Elija al menos un servicio para el perfil.')
      return
    }
    if (seleccion.length > 50) {
      setError('Un perfil admite hasta 50 servicios.')
      return
    }
    setGuardando(true)
    try {
      await guardarPerfil({
        id: form.valores.id,
        nombre,
        activo: form.valores.activo,
        servicios: seleccion,
      })
      form.cerrar()
      toast.success('Perfil guardado.')
      recargar()
    } catch (err) {
      setError(mensajeDeError(err))
    } finally {
      setGuardando(false)
    }
  }

  const columnas: ColumnaTabla<PerfilExamen>[] = [
    {
      clave: 'nombre',
      titulo: 'Perfil',
      className: 'font-medium',
      celda: (p) => p.nombre,
    },
    {
      clave: 'servicios',
      titulo: 'Servicios',
      celda: (p) => p.servicios.map((s) => s.nombre).join(', ') || '—',
    },
    { clave: 'total', titulo: 'Total', numerica: true, celda: totalPerfil },
  ]
  if (esAdmin) {
    columnas.push({
      clave: 'estado',
      titulo: 'Estado',
      celda: (p) => (p.activo ? 'Activo' : 'Inactivo'),
    })
  }

  return (
    <section aria-labelledby="titulo-perfiles" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 id="titulo-perfiles" className="text-lg font-semibold">
            Perfiles de laboratorio
          </h2>
          <p className="text-sm text-muted-foreground">
            Un perfil agrupa servicios; cada uno conserva su precio y el total es la suma.
          </p>
        </div>
        {esAdmin && (
          <Button onClick={() => abrir(VACIO)}>
            <Plus aria-hidden />
            Nuevo perfil
          </Button>
        )}
      </div>

      {errorCarga && <AvisoReintentar alReintentar={recargar}>{errorCarga}</AvisoReintentar>}

      <BarraFiltros
        etiqueta="Filtrar perfiles"
        busqueda={{
          etiqueta: 'Buscar perfil',
          valor: busqueda,
          alCambiar: setBusqueda,
          placeholder: 'Perfil o servicio',
        }}
        activos={busqueda !== ''}
        alLimpiar={() => setBusqueda('')}
        resultados={cargando ? undefined : contar(visibles.length, 'perfil', 'perfiles')}
      />

      {cargando ? (
        <EstadoCarga etiqueta="Cargando perfiles…" />
      ) : errorCarga && perfiles.length === 0 ? null : (
        <Tabla
          titulo="Perfiles de laboratorio"
          tarjetas
          columnas={columnas}
          filas={visibles}
          claveFila={(p) => p.id}
          acciones={
            esAdmin
              ? (p) => (
                  <Button
                    variant="contorno"
                    size="sm"
                    aria-label={`Editar perfil ${p.nombre}`}
                    onClick={() =>
                      abrir({
                        id: p.id,
                        nombre: p.nombre,
                        activo: p.activo,
                        seleccion: enOrden(p.servicios.map((s) => s.id)),
                      })
                    }
                  >
                    <Pencil aria-hidden />
                    Editar
                  </Button>
                )
              : undefined
          }
          vacio={
            q ? (
              <EmptyState
                titulo="Ningún perfil coincide"
                descripcion="Pruebe con otro perfil o servicio."
                accion={
                  <Button variant="contorno" onClick={() => setBusqueda('')}>
                    Limpiar filtros
                  </Button>
                }
              />
            ) : (
              <EmptyState
                icono={<Layers aria-hidden />}
                titulo="No hay perfiles"
                descripcion={
                  esAdmin
                    ? 'Agrupe los exámenes que se piden juntos con «Nuevo perfil».'
                    : 'Pida al administrador que cree los perfiles.'
                }
              />
            )
          }
        />
      )}

      <DialogoFormulario
        abierto={form.abierto}
        alCerrar={form.cerrar}
        titulo={form.valores.id === null ? 'Nuevo perfil' : 'Editar perfil'}
        conCambios={form.conCambios}
        guardando={guardando}
        error={error}
        guardar="Guardar perfil"
        alEnviar={() => void guardar()}
      >
        <Campo etiqueta="Nombre del perfil" error={errorNombre}>
          {(c) => (
            <Input
              {...c}
              required
              maxLength={80}
              value={form.valores.nombre}
              onChange={(e) => form.cambiar({ nombre: e.target.value })}
            />
          )}
        </Campo>
        <Casilla
          checked={form.valores.activo}
          onChange={(e) => form.cambiar({ activo: e.target.checked })}
        >
          Activo (se ofrece en Recepción)
        </Casilla>
        <fieldset className="min-w-0 space-y-2">
          <legend className="text-sm font-medium">Servicios del perfil ({seleccion.length})</legend>
          <Input
            type="search"
            aria-label="Buscar servicio para el perfil"
            placeholder="Buscar por nombre o código"
            value={filtro}
            onChange={(e) => setFiltro(e.target.value)}
          />
          <ul className="max-h-60 divide-y overflow-y-auto rounded-md border">
            {opciones.length === 0 && (
              <li className="p-3 text-sm text-muted-foreground">No hay servicios que coincidan.</li>
            )}
            {opciones.map((s) => (
              <li key={s.id}>
                <Casilla
                  className="px-3 py-1.5"
                  checked={seleccion.includes(s.id)}
                  onChange={() => alternarServicio(s.id)}
                >
                  <span className="shrink-0 font-mono text-xs max-sm:hidden">{s.codigo}</span>
                  <span className="min-w-0 flex-1 break-words">
                    {s.nombre}
                    {!s.activo && ' (desactivado)'}
                  </span>
                  <span className="tabular-nums">{formatearUSD(aMonto(s.precio))}</span>
                </Casilla>
              </li>
            ))}
          </ul>
        </fieldset>
      </DialogoFormulario>
    </section>
  )
}
