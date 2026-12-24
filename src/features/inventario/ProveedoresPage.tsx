import { useCallback, useEffect, useMemo, useState } from 'react'
import { Pencil, Plus, Truck } from 'lucide-react'
import { toast } from 'sonner'
import { Aviso, AvisoReintentar } from '@/components/ui/aviso'
import { BarraFiltros } from '@/components/ui/barra-filtros'
import { Button } from '@/components/ui/button'
import { CabeceraPagina } from '@/components/ui/cabecera-pagina'
import { Campo } from '@/components/ui/campo'
import { DialogoFormulario, DosColumnas } from '@/components/ui/dialogo-formulario'
import { EmptyState } from '@/components/ui/empty-state'
import { EstadoCarga } from '@/components/ui/estado-carga'
import { Input } from '@/components/ui/input'
import { Tabla } from '@/components/ui/tabla'
import { useAlternarActivo } from '@/lib/alternarActivo'
import { mensajeDeError } from '@/lib/errores'
import { useFormularioDialogo } from '@/lib/formulario'
import { contar } from '@/lib/utils'
import {
  actualizarProveedor,
  cambiarActivoProveedor,
  crearProveedor,
  listarProveedores,
  type Proveedor,
} from './api'

interface Formulario {
  id: number | null
  nombre: string
  ruc: string
  telefono: string
  correo: string
  contacto: string
}

const VACIO: Formulario = { id: null, nombre: '', ruc: '', telefono: '', correo: '', contacto: '' }

export function ProveedoresPage() {
  const [proveedores, setProveedores] = useState<Proveedor[]>([])
  const [cargando, setCargando] = useState(true)
  const [errorCarga, setErrorCarga] = useState('')
  const [busqueda, setBusqueda] = useState('')
  const [errorGuardar, setErrorGuardar] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [version, setVersion] = useState(0)
  const form = useFormularioDialogo(VACIO)
  const recargar = useCallback(() => setVersion((v) => v + 1), [])
  const { alternar, errorAlternar, limpiarError } = useAlternarActivo(recargar)

  useEffect(() => {
    let vigente = true
    listarProveedores()
      .then((p) => {
        if (!vigente) return
        setProveedores(p)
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

  const visibles = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    return proveedores.filter(
      (p) =>
        !q ||
        p.nombre.toLowerCase().includes(q) ||
        (p.ruc ?? '').includes(q) ||
        (p.contacto ?? '').toLowerCase().includes(q),
    )
  }, [proveedores, busqueda])

  function abrir(datos: Formulario) {
    limpiarError()
    setErrorGuardar('')
    form.abrir(datos)
  }

  async function guardar() {
    const f = form.valores
    const vacioANulo = (v: string) => v.trim() || null
    const datos = {
      nombre: f.nombre.trim(),
      ruc: vacioANulo(f.ruc),
      telefono: vacioANulo(f.telefono),
      correo: vacioANulo(f.correo),
      contacto: vacioANulo(f.contacto),
    }
    setGuardando(true)
    setErrorGuardar('')
    try {
      if (f.id === null) {
        await crearProveedor({ ...datos, activo: true })
      } else {
        const actual = proveedores.find((p) => p.id === f.id)
        await actualizarProveedor(f.id, { ...datos, activo: actual?.activo ?? true })
      }
      form.cerrar()
      toast.success('Proveedor guardado.')
      recargar()
    } catch (err) {
      setErrorGuardar(mensajeDeError(err))
    } finally {
      setGuardando(false)
    }
  }

  return (
    <section className="space-y-4">
      <CabeceraPagina
        titulo="Proveedores"
        ayuda="A quién se le compran los insumos."
        acciones={
          <Button onClick={() => abrir(VACIO)}>
            <Plus aria-hidden />
            Nuevo proveedor
          </Button>
        }
      />

      {errorCarga && <AvisoReintentar alReintentar={recargar}>{errorCarga}</AvisoReintentar>}
      {errorAlternar && <Aviso tipo="error">{errorAlternar}</Aviso>}

      <BarraFiltros
        etiqueta="Filtrar proveedores"
        busqueda={{
          etiqueta: 'Buscar proveedor',
          valor: busqueda,
          alCambiar: setBusqueda,
          placeholder: 'Nombre, RUC o contacto',
        }}
        activos={busqueda !== ''}
        alLimpiar={() => setBusqueda('')}
        resultados={cargando ? undefined : contar(visibles.length, 'proveedor', 'proveedores')}
      />

      {cargando ? (
        <EstadoCarga />
      ) : errorCarga && proveedores.length === 0 ? null : (
        <Tabla
          titulo="Proveedores"
          tarjetas
          columnas={[
            {
              clave: 'nombre',
              titulo: 'Nombre',
              className: 'font-medium',
              celda: (p) => p.nombre,
            },
            { clave: 'ruc', titulo: 'RUC', className: 'tabular-nums', celda: (p) => p.ruc ?? '—' },
            {
              clave: 'telefono',
              titulo: 'Teléfono',
              className: 'tabular-nums',
              celda: (p) => p.telefono ?? '—',
            },
            { clave: 'contacto', titulo: 'Contacto', celda: (p) => p.contacto ?? '—' },
            {
              clave: 'estado',
              titulo: 'Estado',
              celda: (p) => (p.activo ? 'Activo' : 'Desactivado'),
            },
          ]}
          filas={visibles}
          claveFila={(p) => p.id}
          acciones={(p) => (
            <>
              <Button
                variant="contorno"
                size="sm"
                aria-label={`Editar a ${p.nombre}`}
                onClick={() =>
                  abrir({
                    id: p.id,
                    nombre: p.nombre,
                    ruc: p.ruc ?? '',
                    telefono: p.telefono ?? '',
                    correo: p.correo ?? '',
                    contacto: p.contacto ?? '',
                  })
                }
              >
                <Pencil aria-hidden />
                Editar
              </Button>
              <Button
                variant="fantasma"
                size="sm"
                aria-label={`${p.activo ? 'Desactivar' : 'Activar'} a ${p.nombre}`}
                onClick={() =>
                  void alternar({
                    clave: p.id,
                    activar: !p.activo,
                    ejecutar: (activo) => cambiarActivoProveedor(p.id, activo),
                    activado: `${p.nombre} activado.`,
                    desactivado: `${p.nombre} desactivado.`,
                  })
                }
              >
                {p.activo ? 'Desactivar' : 'Activar'}
              </Button>
            </>
          )}
          vacio={
            busqueda ? (
              <EmptyState
                titulo="Ningún proveedor coincide"
                descripcion="Pruebe con otro nombre, RUC o contacto."
                accion={
                  <Button variant="contorno" onClick={() => setBusqueda('')}>
                    Limpiar filtros
                  </Button>
                }
              />
            ) : (
              <EmptyState
                icono={<Truck aria-hidden />}
                titulo="Aún no hay proveedores"
                descripcion="Agregue el primero con «Nuevo proveedor»: se elige al ingresar mercadería."
              />
            )
          }
        />
      )}

      <DialogoFormulario
        abierto={form.abierto}
        alCerrar={form.cerrar}
        titulo={form.valores.id === null ? 'Nuevo proveedor' : 'Editar proveedor'}
        conCambios={form.conCambios}
        guardando={guardando}
        error={errorGuardar}
        alEnviar={() => void guardar()}
      >
        <Campo etiqueta="Nombre">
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
        <DosColumnas>
          <Campo etiqueta="RUC" opcional ayuda="13 dígitos.">
            {(c) => (
              <Input
                {...c}
                inputMode="numeric"
                pattern="[0-9]{13}"
                title="El RUC tiene 13 dígitos"
                maxLength={13}
                value={form.valores.ruc}
                onChange={(e) => form.cambiar({ ruc: e.target.value })}
              />
            )}
          </Campo>
          <Campo etiqueta="Teléfono" opcional>
            {(c) => (
              <Input
                {...c}
                maxLength={30}
                value={form.valores.telefono}
                onChange={(e) => form.cambiar({ telefono: e.target.value })}
              />
            )}
          </Campo>
          <Campo etiqueta="Correo" opcional>
            {(c) => (
              <Input
                {...c}
                type="email"
                maxLength={120}
                value={form.valores.correo}
                onChange={(e) => form.cambiar({ correo: e.target.value })}
              />
            )}
          </Campo>
          <Campo etiqueta="Contacto" opcional>
            {(c) => (
              <Input
                {...c}
                maxLength={120}
                value={form.valores.contacto}
                onChange={(e) => form.cambiar({ contacto: e.target.value })}
              />
            )}
          </Campo>
        </DosColumnas>
      </DialogoFormulario>
    </section>
  )
}
