import { esAdminONegocio } from '@/features/auth/permisos'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Pencil, Plus, Tags } from 'lucide-react'
import { toast } from 'sonner'
import { Aviso, AvisoReintentar } from '@/components/ui/aviso'
import { BarraFiltros } from '@/components/ui/barra-filtros'
import { Button } from '@/components/ui/button'
import { CabeceraPagina } from '@/components/ui/cabecera-pagina'
import { Campo } from '@/components/ui/campo'
import { Casilla } from '@/components/ui/casilla'
import { DialogoFormulario, DosColumnas } from '@/components/ui/dialogo-formulario'
import { EmptyState } from '@/components/ui/empty-state'
import { EstadoCarga } from '@/components/ui/estado-carga'
import { Input } from '@/components/ui/input'
import { ListaPestanas, PanelPestana, Pestana, Pestanas } from '@/components/ui/pestanas'
import { SelectNativo } from '@/components/ui/select-nativo'
import { Tabla, type ColumnaTabla } from '@/components/ui/tabla'
import { useAlternarActivo } from '@/lib/alternarActivo'
import { aMonto, esMontoValido, formatearUSD } from '@/lib/dinero'
import { mensajeDeError } from '@/lib/errores'
import { useFormularioDialogo } from '@/lib/formulario'
import { contar } from '@/lib/utils'
import { useAuth } from '@/features/auth/auth-context'
import { listarAreas, type Area } from '@/features/usuarios/api'
import { PerfilesCatalogo } from './PerfilesCatalogo'
import {
  actualizarServicio,
  cambiarActivoServicio,
  crearServicio,
  listarServicios,
  type DatosServicio,
  type Servicio,
} from './api'

interface Formulario {
  id: number | null
  codigo: string
  nombre: string
  area: string
  precio: string
  tiempo_entrega: string
  horas: string
  activo: boolean
}

const VACIO: Formulario = {
  id: null,
  codigo: '',
  nombre: '',
  area: '',
  precio: '',
  tiempo_entrega: 'RUTINA',
  horas: '1',
  activo: true,
}

const ETIQUETA_ENTREGA: Record<string, string> = { RUTINA: 'Rutina', ESPECIAL: 'Especial' }

export function CatalogoPage() {
  const { perfil } = useAuth()
  const esAdmin = esAdminONegocio(perfil?.rol)
  const [servicios, setServicios] = useState<Servicio[]>([])
  const [areas, setAreas] = useState<Area[]>([])
  const [cargando, setCargando] = useState(true)
  const [errorCarga, setErrorCarga] = useState('')
  const [busqueda, setBusqueda] = useState('')
  const [filtroArea, setFiltroArea] = useState('')
  const [pestana, setPestana] = useState('servicios')
  const [errores, setErrores] = useState<{ precio?: string; horas?: string }>({})
  const [errorGuardar, setErrorGuardar] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [version, setVersion] = useState(0)
  const form = useFormularioDialogo(VACIO)
  const recargar = useCallback(() => setVersion((v) => v + 1), [])
  const { alternar, errorAlternar, limpiarError } = useAlternarActivo(recargar)

  useEffect(() => {
    let vigente = true
    Promise.all([listarServicios(), listarAreas()])
      .then(([s, a]) => {
        if (!vigente) return
        setServicios(s)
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

  const visibles = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    return servicios.filter(
      (s) =>
        (esAdmin || s.activo) &&
        (!filtroArea || s.area === filtroArea) &&
        (!q || s.nombre.toLowerCase().includes(q) || s.codigo.toLowerCase().includes(q)),
    )
  }, [servicios, busqueda, filtroArea, esAdmin])

  const nombreArea = (codigo: string) => areas.find((a) => a.codigo === codigo)?.nombre ?? codigo
  const hayFiltros = busqueda !== '' || filtroArea !== ''

  function limpiarFiltros() {
    setBusqueda('')
    setFiltroArea('')
  }

  function abrir(datos: Formulario) {
    limpiarError()
    setErrores({})
    setErrorGuardar('')
    form.abrir(datos)
  }

  function editar(s: Servicio) {
    abrir({
      id: s.id,
      codigo: s.codigo,
      nombre: s.nombre,
      area: s.area,
      precio: aMonto(s.precio),
      tiempo_entrega: s.tiempo_entrega,
      horas: String(s.horas_estimadas),
      activo: s.activo,
    })
  }

  async function guardar() {
    const f = form.valores
    const precio = f.precio.trim()
    const horas = Number(f.horas)
    const nuevos: typeof errores = {}
    if (!esMontoValido(precio) || precio.startsWith('-')) {
      nuevos.precio = 'El precio debe ser un monto válido con hasta 2 decimales, por ejemplo 12.50.'
    }
    if (!Number.isInteger(horas) || horas < 1 || horas > 720) {
      nuevos.horas = 'Las horas estimadas deben ser un número entero entre 1 y 720.'
    }
    setErrores(nuevos)
    setErrorGuardar('')
    if (nuevos.precio || nuevos.horas) return
    const datos: DatosServicio = {
      codigo: f.codigo.trim().toUpperCase(),
      nombre: f.nombre.trim(),
      area: f.area,
      precio,
      tiempo_entrega: f.tiempo_entrega,
      horas_estimadas: horas,
      activo: f.activo,
    }
    setGuardando(true)
    try {
      if (f.id === null) await crearServicio(datos)
      else await actualizarServicio(f.id, datos)
      form.cerrar()
      toast.success('Servicio guardado.')
      recargar()
    } catch (err) {
      setErrorGuardar(mensajeDeError(err))
    } finally {
      setGuardando(false)
    }
  }

  const columnas: ColumnaTabla<Servicio>[] = [
    {
      clave: 'codigo',
      titulo: 'Código',
      className: 'font-mono text-xs whitespace-nowrap',
      celda: (s) => s.codigo,
    },
    { clave: 'nombre', titulo: 'Servicio', className: 'font-medium', celda: (s) => s.nombre },
    { clave: 'area', titulo: 'Área', celda: (s) => nombreArea(s.area) },
    {
      clave: 'precio',
      titulo: 'Precio',
      numerica: true,
      celda: (s) => formatearUSD(s.precio),
    },
    {
      clave: 'entrega',
      titulo: 'Entrega',
      className: 'whitespace-nowrap',
      celda: (s) =>
        `${ETIQUETA_ENTREGA[s.tiempo_entrega] ?? s.tiempo_entrega} · ${s.horas_estimadas} h`,
    },
  ]
  if (esAdmin) {
    columnas.push({
      clave: 'estado',
      titulo: 'Estado',
      celda: (s) => (s.activo ? 'Activo' : 'Inactivo'),
    })
  }

  return (
    <section className="space-y-4">
      <CabeceraPagina
        titulo="Catálogo de servicios"
        ayuda="Lo que se ofrece en Recepción, con su precio y tiempo de entrega."
        acciones={
          esAdmin &&
          pestana === 'servicios' && (
            <Button onClick={() => abrir({ ...VACIO, area: areas[0]?.codigo ?? '' })}>
              <Plus aria-hidden />
              Nuevo servicio
            </Button>
          )
        }
      />

      {errorCarga && <AvisoReintentar alReintentar={recargar}>{errorCarga}</AvisoReintentar>}
      {errorAlternar && <Aviso tipo="error">{errorAlternar}</Aviso>}

      <Pestanas value={pestana} onValueChange={setPestana}>
        <ListaPestanas aria-label="Secciones del catálogo">
          <Pestana value="servicios">Servicios</Pestana>
          <Pestana value="perfiles">Perfiles de laboratorio</Pestana>
        </ListaPestanas>

        <PanelPestana value="servicios" className="space-y-4">
          <BarraFiltros
            etiqueta="Filtrar servicios"
            busqueda={{
              etiqueta: 'Buscar servicio',
              valor: busqueda,
              alCambiar: setBusqueda,
              placeholder: 'Nombre o código',
            }}
            activos={hayFiltros}
            alLimpiar={limpiarFiltros}
            resultados={cargando ? undefined : contar(visibles.length, 'servicio', 'servicios')}
          >
            <Campo etiqueta="Filtrar por área" className="max-sm:w-full">
              {(c) => (
                <SelectNativo
                  {...c}
                  value={filtroArea}
                  onChange={(e) => setFiltroArea(e.target.value)}
                >
                  <option value="">Todas las áreas</option>
                  {areas.map((a) => (
                    <option key={a.codigo} value={a.codigo}>
                      {a.nombre}
                    </option>
                  ))}
                </SelectNativo>
              )}
            </Campo>
          </BarraFiltros>

          {cargando ? (
            <EstadoCarga filas={8} />
          ) : errorCarga && servicios.length === 0 ? null : (
            <Tabla
              titulo="Servicios"
              tarjetas
              columnas={columnas}
              filas={visibles}
              claveFila={(s) => s.id}
              acciones={
                esAdmin
                  ? (s) => (
                      <>
                        <Button
                          variant="contorno"
                          size="sm"
                          aria-label={`Editar ${s.nombre}`}
                          onClick={() => editar(s)}
                        >
                          <Pencil aria-hidden />
                          Editar
                        </Button>
                        <Button
                          variant="fantasma"
                          size="sm"
                          aria-label={`${s.activo ? 'Desactivar' : 'Activar'} ${s.nombre}`}
                          onClick={() =>
                            void alternar({
                              clave: s.id,
                              activar: !s.activo,
                              ejecutar: (activo) => cambiarActivoServicio(s.id, activo),
                              activado: `${s.nombre} activado.`,
                              desactivado: `${s.nombre} desactivado.`,
                            })
                          }
                        >
                          {s.activo ? 'Desactivar' : 'Activar'}
                        </Button>
                      </>
                    )
                  : undefined
              }
              vacio={
                hayFiltros ? (
                  <EmptyState
                    titulo="No hay servicios que coincidan."
                    descripcion="Pruebe con otro nombre, código o área."
                    accion={
                      <Button variant="contorno" onClick={limpiarFiltros}>
                        Limpiar filtros
                      </Button>
                    }
                  />
                ) : (
                  <EmptyState
                    icono={<Tags aria-hidden />}
                    titulo="Aún no hay servicios"
                    descripcion={
                      esAdmin
                        ? 'Agregue el primero con «Nuevo servicio» o impórtelos desde Excel.'
                        : 'Pida al administrador que agregue los servicios.'
                    }
                  />
                )
              }
            />
          )}
        </PanelPestana>

        <PanelPestana value="perfiles">
          <PerfilesCatalogo servicios={servicios} esAdmin={esAdmin} />
        </PanelPestana>
      </Pestanas>

      <DialogoFormulario
        abierto={form.abierto}
        alCerrar={form.cerrar}
        titulo={form.valores.id === null ? 'Nuevo servicio' : 'Editar servicio'}
        conCambios={form.conCambios}
        guardando={guardando}
        error={errorGuardar}
        alEnviar={() => void guardar()}
      >
        <DosColumnas>
          <Campo etiqueta="Código">
            {(c) => (
              <Input
                {...c}
                required
                maxLength={30}
                pattern="[A-Za-z0-9]+(-[A-Za-z0-9]+)*"
                title="Letras y números separados por guiones, por ejemplo ECO-ABD"
                value={form.valores.codigo}
                onChange={(e) => form.cambiar({ codigo: e.target.value })}
              />
            )}
          </Campo>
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
        </DosColumnas>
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
        <Campo
          etiqueta="Precio (USD)"
          error={errores.precio}
          ayuda="El nuevo precio se aplica solo a órdenes nuevas; las anteriores conservan el suyo."
        >
          {(c) => (
            <Input
              {...c}
              required
              inputMode="decimal"
              className="tabular-nums"
              value={form.valores.precio}
              onChange={(e) => form.cambiar({ precio: e.target.value })}
            />
          )}
        </Campo>
        <DosColumnas>
          <Campo etiqueta="Tiempo de entrega">
            {(c) => (
              <SelectNativo
                {...c}
                value={form.valores.tiempo_entrega}
                onChange={(e) => form.cambiar({ tiempo_entrega: e.target.value })}
              >
                <option value="RUTINA">Rutina</option>
                <option value="ESPECIAL">Especial</option>
              </SelectNativo>
            )}
          </Campo>
          <Campo etiqueta="Horas estimadas de entrega" error={errores.horas}>
            {(c) => (
              <Input
                {...c}
                required
                type="number"
                min={1}
                max={720}
                step={1}
                value={form.valores.horas}
                onChange={(e) => form.cambiar({ horas: e.target.value })}
              />
            )}
          </Campo>
        </DosColumnas>
        <Casilla
          checked={form.valores.activo}
          onChange={(e) => form.cambiar({ activo: e.target.checked })}
        >
          Activo (se ofrece en órdenes nuevas)
        </Casilla>
      </DialogoFormulario>
    </section>
  )
}
