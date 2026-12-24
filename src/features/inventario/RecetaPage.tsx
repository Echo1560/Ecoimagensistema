import { esAdminONegocio } from '@/features/auth/permisos'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Pencil, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { Aviso, AvisoReintentar } from '@/components/ui/aviso'
import { BarraFiltros } from '@/components/ui/barra-filtros'
import { Button } from '@/components/ui/button'
import { CabeceraPagina } from '@/components/ui/cabecera-pagina'
import { Campo } from '@/components/ui/campo'
import { DialogoFormulario } from '@/components/ui/dialogo-formulario'
import { EmptyState } from '@/components/ui/empty-state'
import { EstadoCarga } from '@/components/ui/estado-carga'
import { Input } from '@/components/ui/input'
import { SelectNativo } from '@/components/ui/select-nativo'
import { Tabla } from '@/components/ui/tabla'
import { useAlternarActivo } from '@/lib/alternarActivo'
import { mensajeDeError } from '@/lib/errores'
import { useFormularioDialogo } from '@/lib/formulario'
import { contar } from '@/lib/utils'
import { useAuth } from '@/features/auth/auth-context'
import { listarServicios, type Servicio } from '@/features/catalogo/api'
import { esCantidadValida } from './api'
import {
  actualizarLinea,
  agregarLinea,
  listarInsumos,
  listarRecetaDeInsumo,
  listarRecetaDeServicio,
  type Insumo,
  type LineaReceta,
} from './recetaApi'

export function RecetaPage() {
  const { perfil } = useAuth()
  const esAdmin = esAdminONegocio(perfil?.rol)
  const [servicios, setServicios] = useState<Servicio[]>([])
  const [insumos, setInsumos] = useState<Insumo[]>([])
  const [error, setError] = useState('')
  const [cargando, setCargando] = useState(true)
  const [version, setVersion] = useState(0)
  /** Cambia al guardar una receta: la lista por insumo se vuelve a leer. */
  const [recarga, setRecarga] = useState(0)
  const alCambiar = useCallback(() => setRecarga((r) => r + 1), [])

  useEffect(() => {
    let vigente = true
    Promise.all([listarServicios(), listarInsumos()])
      .then(([s, i]) => {
        if (!vigente) return
        setServicios(s)
        setInsumos(i)
        setError('')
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
  }, [version])

  const insumoPorId = useMemo(() => new Map(insumos.map((i) => [i.id, i])), [insumos])
  const servicioPorId = useMemo(() => new Map(servicios.map((s) => [s.id, s])), [servicios])

  return (
    <section className="space-y-6">
      <CabeceraPagina
        titulo="Receta de insumos por servicio"
        ayuda="Cada línea indica cuánto de un insumo se descuenta del inventario al iniciar un estudio de ese servicio."
      />
      {error ? (
        <AvisoReintentar alReintentar={() => setVersion((v) => v + 1)}>{error}</AvisoReintentar>
      ) : cargando ? (
        <EstadoCarga />
      ) : (
        <>
          <RecetaDeServicio
            esAdmin={esAdmin}
            servicios={servicios}
            insumos={insumos}
            insumoPorId={insumoPorId}
            alCambiar={alCambiar}
          />
          <UsoDeInsumo insumos={insumos} servicioPorId={servicioPorId} recarga={recarga} />
        </>
      )}
    </section>
  )
}

/** Líneas de lo elegido. Al recargar, las anteriores siguen a la vista; al cambiar de elección, no. */
function useLineas(
  id: string,
  leer: (id: number) => Promise<LineaReceta[]>,
  version: number,
): { lineas: LineaReceta[] | null; error: string } {
  const [leido, setLeido] = useState<{ id: string; lineas: LineaReceta[] | null; error: string }>({
    id: '',
    lineas: null,
    error: '',
  })
  useEffect(() => {
    if (!id) return
    let vigente = true
    leer(Number(id))
      .then((lineas) => {
        if (vigente) setLeido({ id, lineas, error: '' })
      })
      .catch((e: unknown) => {
        if (!vigente) return
        setLeido((l) => ({ id, lineas: l.id === id ? l.lineas : null, error: mensajeDeError(e) }))
      })
    return () => {
      vigente = false
    }
  }, [id, leer, version])
  return leido.id === id ? leido : { lineas: null, error: '' }
}

const VACIO = { id: null as number | null, nombre: '', insumoId: '', cantidad: '', activo: true }

function RecetaDeServicio({
  esAdmin,
  servicios,
  insumos,
  insumoPorId,
  alCambiar,
}: {
  esAdmin: boolean
  servicios: Servicio[]
  insumos: Insumo[]
  insumoPorId: Map<number, Insumo>
  alCambiar: () => void
}) {
  const [servicioId, setServicioId] = useState('')
  const [version, setVersion] = useState(0)
  const [errorCantidad, setErrorCantidad] = useState('')
  const [errorGuardar, setErrorGuardar] = useState('')
  const [guardando, setGuardando] = useState(false)
  const form = useFormularioDialogo(VACIO)
  const { lineas, error } = useLineas(servicioId, listarRecetaDeServicio, version)
  const recargar = useCallback(() => {
    setVersion((v) => v + 1)
    alCambiar()
  }, [alCambiar])
  const { alternar, errorAlternar, limpiarError } = useAlternarActivo(recargar)

  const usados = new Set(lineas?.map((l) => l.insumo_id))
  const disponibles = insumos.filter((i) => i.activo && !usados.has(i.id))
  const unidad = (id: number) => insumoPorId.get(id)?.unidad ?? ''
  const nombreDe = (l: LineaReceta) =>
    insumoPorId.get(l.insumo_id)?.nombre ?? `Insumo ${l.insumo_id}`
  const { id, nombre, insumoId, cantidad, activo } = form.valores
  const unidadElegida = insumoId ? unidad(Number(insumoId)) : ''

  function abrir(datos: typeof VACIO) {
    limpiarError()
    setErrorCantidad('')
    setErrorGuardar('')
    form.abrir(datos)
  }

  async function guardar() {
    const valida = esCantidadValida(cantidad)
    setErrorCantidad(valida ? '' : 'La cantidad debe ser mayor que cero, con hasta 3 decimales.')
    setErrorGuardar('')
    if (!valida) return
    setGuardando(true)
    try {
      if (id === null) {
        await agregarLinea({
          servicioId: Number(servicioId),
          insumoId: Number(insumoId),
          cantidad: cantidad.trim(),
        })
        toast.success('Insumo agregado a la receta.')
      } else {
        await actualizarLinea(id, { cantidad: cantidad.trim(), activo })
        toast.success('Cantidad guardada.')
      }
      form.cerrar()
      recargar()
    } catch (err) {
      setErrorGuardar(mensajeDeError(err))
    } finally {
      setGuardando(false)
    }
  }

  function cambiarActivo(l: LineaReceta) {
    const deServicio = l.servicio_id
    void alternar({
      clave: l.id,
      activar: !l.activo,
      ejecutar: async (nuevo, deshaciendo) => {
        // La cantidad viaja con el cambio: al deshacer se lee otra vez, por si se editó.
        const actual = deshaciendo
          ? (await listarRecetaDeServicio(deServicio)).find((x) => x.id === l.id)
          : l
        await actualizarLinea(l.id, {
          cantidad: String((actual ?? l).cantidad),
          activo: nuevo,
        })
      },
      activado: `${nombreDe(l)} activado en la receta.`,
      desactivado: `${nombreDe(l)} desactivado en la receta.`,
    })
  }

  return (
    <section aria-labelledby="receta-servicio" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="receta-servicio" className="text-lg font-semibold">
          Receta de un servicio
        </h2>
        {esAdmin && servicioId && lineas && (
          <Button onClick={() => abrir(VACIO)}>
            <Plus aria-hidden />
            Agregar insumo
          </Button>
        )}
      </div>
      <BarraFiltros
        etiqueta="Elegir servicio"
        resultados={lineas ? contar(lineas.length, 'insumo', 'insumos') : undefined}
      >
        <Campo etiqueta="Servicio" className="w-full sm:w-96">
          {(c) => (
            <SelectNativo {...c} value={servicioId} onChange={(e) => setServicioId(e.target.value)}>
              <option value="">Seleccione un servicio</option>
              {servicios.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.codigo} · {s.nombre}
                </option>
              ))}
            </SelectNativo>
          )}
        </Campo>
      </BarraFiltros>

      {errorAlternar && <Aviso tipo="error">{errorAlternar}</Aviso>}
      {error && <AvisoReintentar alReintentar={recargar}>{error}</AvisoReintentar>}

      {servicioId && !lineas && !error && <EstadoCarga filas={3} />}
      {servicioId && lineas && (
        <Tabla
          titulo="Receta del servicio"
          tarjetas
          columnas={[
            { clave: 'insumo', titulo: 'Insumo', className: 'font-medium', celda: nombreDe },
            {
              clave: 'cantidad',
              titulo: 'Cantidad por estudio',
              numerica: true,
              celda: (l) => `${l.cantidad} ${unidad(l.insumo_id)}`,
            },
            {
              clave: 'estado',
              titulo: 'Estado',
              celda: (l) => (l.activo ? 'Activo' : 'Inactivo'),
            },
          ]}
          filas={lineas}
          claveFila={(l) => l.id}
          acciones={
            esAdmin
              ? (l) => (
                  <>
                    <Button
                      variant="contorno"
                      size="sm"
                      aria-label={`Editar cantidad de ${nombreDe(l)}`}
                      onClick={() =>
                        abrir({
                          id: l.id,
                          nombre: nombreDe(l),
                          insumoId: String(l.insumo_id),
                          cantidad: String(l.cantidad),
                          activo: l.activo,
                        })
                      }
                    >
                      <Pencil aria-hidden />
                      Editar
                    </Button>
                    <Button
                      variant="fantasma"
                      size="sm"
                      aria-label={`${l.activo ? 'Desactivar' : 'Activar'} ${nombreDe(l)}`}
                      onClick={() => cambiarActivo(l)}
                    >
                      {l.activo ? 'Desactivar' : 'Activar'}
                    </Button>
                  </>
                )
              : undefined
          }
          vacio={
            <EmptyState
              titulo="Este servicio no tiene insumos configurados"
              descripcion={
                esAdmin
                  ? 'Con «Agregar insumo» indica qué se descuenta en cada estudio.'
                  : 'Pida al administrador que configure la receta.'
              }
            />
          }
        />
      )}

      <DialogoFormulario
        abierto={form.abierto}
        alCerrar={form.cerrar}
        titulo={id === null ? 'Agregar insumo a la receta' : `Editar cantidad de ${nombre}`}
        conCambios={form.conCambios}
        guardando={guardando}
        error={errorGuardar}
        guardar={id === null ? 'Agregar a la receta' : 'Guardar'}
        deshabilitado={id !== null && !form.conCambios}
        alEnviar={() => void guardar()}
      >
        {id === null && (
          <Campo etiqueta="Insumo">
            {(c) => (
              <SelectNativo
                {...c}
                required
                value={insumoId}
                onChange={(e) => form.cambiar({ insumoId: e.target.value })}
              >
                <option value="">Seleccione un insumo</option>
                {disponibles.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.nombre} ({i.unidad})
                  </option>
                ))}
              </SelectNativo>
            )}
          </Campo>
        )}
        <Campo
          etiqueta="Cantidad"
          error={errorCantidad}
          ayuda={unidadElegida ? `En ${unidadElegida}, por cada estudio.` : 'Por cada estudio.'}
        >
          {(c) => (
            <Input
              {...c}
              required
              inputMode="decimal"
              className="tabular-nums"
              value={cantidad}
              onChange={(e) => form.cambiar({ cantidad: e.target.value })}
            />
          )}
        </Campo>
      </DialogoFormulario>
    </section>
  )
}

function UsoDeInsumo({
  insumos,
  servicioPorId,
  recarga,
}: {
  insumos: Insumo[]
  servicioPorId: Map<number, Servicio>
  recarga: number
}) {
  const [insumoId, setInsumoId] = useState('')
  const [reintento, setReintento] = useState(0)
  const { lineas, error } = useLineas(insumoId, listarRecetaDeInsumo, recarga + reintento)
  const unidad = insumos.find((i) => String(i.id) === insumoId)?.unidad ?? ''

  return (
    <section aria-labelledby="uso-insumo" className="space-y-4">
      <h2 id="uso-insumo" className="text-lg font-semibold">
        Servicios que usan un insumo
      </h2>
      <BarraFiltros
        etiqueta="Elegir insumo"
        resultados={lineas ? contar(lineas.length, 'servicio', 'servicios') : undefined}
      >
        <Campo etiqueta="Insumo" className="w-full sm:w-96">
          {(c) => (
            <SelectNativo {...c} value={insumoId} onChange={(e) => setInsumoId(e.target.value)}>
              <option value="">Seleccione un insumo</option>
              {insumos.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.nombre}
                </option>
              ))}
            </SelectNativo>
          )}
        </Campo>
      </BarraFiltros>
      {error && (
        <AvisoReintentar alReintentar={() => setReintento((r) => r + 1)}>{error}</AvisoReintentar>
      )}
      {insumoId && !lineas && !error && <EstadoCarga filas={3} />}
      {insumoId && lineas && (
        <Tabla
          titulo="Servicios que usan el insumo"
          tarjetas
          columnas={[
            {
              clave: 'servicio',
              titulo: 'Servicio',
              className: 'font-medium',
              celda: (l) => {
                const s = servicioPorId.get(l.servicio_id)
                return s ? `${s.codigo} · ${s.nombre}` : `Servicio ${l.servicio_id}`
              },
            },
            {
              clave: 'cantidad',
              titulo: 'Cantidad por estudio',
              numerica: true,
              celda: (l) => `${l.cantidad} ${unidad}`,
            },
            {
              clave: 'estado',
              titulo: 'Estado',
              celda: (l) => (l.activo ? 'Activo' : 'Inactivo'),
            },
          ]}
          filas={lineas}
          claveFila={(l) => l.id}
          vacio={<EmptyState titulo="Ningún servicio usa este insumo" />}
        />
      )}
    </section>
  )
}
