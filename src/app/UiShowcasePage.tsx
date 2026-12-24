import { useState } from 'react'
import { Inbox, Pencil, Printer, UserX } from 'lucide-react'
import { toast } from 'sonner'
import { Aviso } from '@/components/ui/aviso'
import { BadgeEstado, type EstadoEstudio } from '@/components/ui/badge-estado'
import { BarraFiltros } from '@/components/ui/barra-filtros'
import { Button } from '@/components/ui/button'
import { Casilla } from '@/components/ui/casilla'
import { CabeceraPagina } from '@/components/ui/cabecera-pagina'
import { Campo } from '@/components/ui/campo'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { DialogoConfirmar } from '@/components/ui/dialogo-confirmar'
import { DialogoFormulario } from '@/components/ui/dialogo-formulario'
import { EmptyState } from '@/components/ui/empty-state'
import { EstadoCarga } from '@/components/ui/estado-carga'
import { FranjaPaciente } from '@/components/ui/franja-paciente'
import { Input } from '@/components/ui/input'
import { MenuAcciones } from '@/components/ui/menu-acciones'
import { ListaPestanas, PanelPestana, Pestana, Pestanas } from '@/components/ui/pestanas'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { SelectNativo } from '@/components/ui/select-nativo'
import { SelectorArchivo } from '@/components/ui/selector-archivo'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabla } from '@/components/ui/tabla'
import { Textarea } from '@/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { coincide } from '@/lib/busqueda'
import { formatearFecha, formatearFechaHora, formatearFechaLarga } from '@/lib/fechas'
import { useFormularioDialogo } from '@/lib/formulario'
import { notificarConDeshacer } from '@/lib/notificaciones'
import { ConmutadorTema } from '@/theme/ConmutadorTema'
import { useTema } from '@/theme/theme-context'

const ESTADOS: EstadoEstudio[] = ['pendiente', 'en_proceso', 'por_validar', 'completado', 'anulado']

const SERVICIOS = [
  {
    id: 1,
    nombre: 'Hemograma completo',
    area: 'Laboratorio',
    precio: '$ 8,00',
    estado: 'por_validar',
  },
  {
    id: 2,
    nombre: 'Ecografía abdominal',
    area: 'Ecografía',
    precio: '$ 25,00',
    estado: 'completado',
  },
  {
    id: 3,
    nombre: 'Radiografía de tórax',
    area: 'Radiología',
    precio: '$ 18,50',
    estado: 'pendiente',
  },
] as const

/** Fecha fija: la captura de esta página no debe cambiar cada día. */
const FECHA = '2026-12-24T19:05:00Z'

function Seccion({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">{titulo}</h2>
      {children}
    </section>
  )
}

/** Galería de componentes base (solo admin) para revisarlos en claro y noche. */
const FORMULARIO = { nombre: '', area: 'lab', activo: true }

export function UiShowcasePage() {
  const { tema, efectivo } = useTema()
  const [cargando, setCargando] = useState(false)
  const [busqueda, setBusqueda] = useState('')
  const [archivos, setArchivos] = useState<File[]>([])
  const formulario = useFormularioDialogo(FORMULARIO)
  const [confirmar, setConfirmar] = useState(false)
  const servicios = SERVICIOS.filter((x) => coincide(busqueda, x.nombre))

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <CabeceraPagina
        titulo="Componentes base"
        ayuda="Referencia de los componentes comunes, en claro y noche."
        volver={{ a: '/', etiqueta: 'Volver a Inicio' }}
        acciones={
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            Tema: {tema} ({efectivo}) <ConmutadorTema />
          </div>
        }
      />

      <Seccion titulo="Botones">
        <div className="flex flex-wrap items-center gap-3">
          <Button>Principal</Button>
          <Button variant="secundaria">Secundaria</Button>
          <Button variant="contorno">Contorno</Button>
          <Button variant="fantasma">Fantasma</Button>
          <Button variant="peligro">Peligro</Button>
          <Button disabled>Deshabilitado</Button>
          <Button
            cargando={cargando}
            onClick={() => {
              setCargando(true)
              window.setTimeout(() => {
                setCargando(false)
                toast.success('Guardado correctamente')
              }, 1200)
            }}
          >
            {cargando ? 'Guardando…' : 'Con carga'}
          </Button>
        </div>
      </Seccion>

      <Seccion titulo="Campos">
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <Campo etiqueta="Cédula" ayuda="10 dígitos, sin guion">
            {(c) => <Input {...c} inputMode="numeric" placeholder="0912345678" />}
          </Campo>
          <Campo etiqueta="Celular" error="El celular tiene 10 dígitos.">
            {(c) => <Input {...c} inputMode="tel" defaultValue="09912" />}
          </Campo>
          <Campo etiqueta="Área">
            {(c) => (
              <Select>
                <SelectTrigger {...c}>
                  <SelectValue placeholder="Elegir área" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="lab">Laboratorio</SelectItem>
                  <SelectItem value="eco">Ecografía</SelectItem>
                  <SelectItem value="rx">Radiología</SelectItem>
                </SelectContent>
              </Select>
            )}
          </Campo>
          <Campo etiqueta="Código">{(c) => <Input {...c} defaultValue="LAB-001" disabled />}</Campo>
          <Campo etiqueta="Observaciones" opcional>
            {(c) => <Textarea {...c} />}
          </Campo>
          <div className="space-y-4">
            <SelectorArchivo
              etiqueta="Logo"
              ayuda="PNG o JPG, hasta 2 MB"
              accept="image/png,image/jpeg"
              archivos={archivos}
              alElegir={setArchivos}
            />
            <SelectorArchivo
              etiqueta="Orden médica"
              error="El archivo pesa más de 10 MB."
              archivos={[]}
              alElegir={() => {}}
            />
          </div>
        </div>
      </Seccion>

      <Seccion titulo="Estados">
        <div className="flex flex-wrap gap-2">
          {ESTADOS.map((e) => (
            <BadgeEstado key={e} estado={e} />
          ))}
          <span className="rounded-full bg-error px-2.5 py-0.5 text-xs font-medium text-error-fg">
            Error
          </span>
        </div>
      </Seccion>

      <Seccion titulo="Avisos">
        <div className="grid gap-3 sm:grid-cols-2">
          <Aviso tipo="info">La agenda abre a las 08:00.</Aviso>
          <Aviso tipo="exito">El informe quedó firmado.</Aviso>
          <Aviso tipo="atencion" titulo="Respaldo atrasado">
            El último es de hace 30 horas.
          </Aviso>
          <Aviso tipo="error" accion={<Button variant="contorno">Reintentar</Button>}>
            No se pudieron cargar los egresos.
          </Aviso>
        </div>
      </Seccion>

      <Seccion titulo="Franja del paciente">
        <FranjaPaciente
          nombre="Pérez Mora Ana Lucía"
          identificacion="0912345678"
          edad="34 años"
          sexo="Femenino"
          orden="ORD-0012"
        >
          <BadgeEstado estado="en_proceso" />
        </FranjaPaciente>
      </Seccion>

      <Seccion titulo="Filtros y tabla">
        <BarraFiltros
          etiqueta="Filtrar servicios"
          busqueda={{ etiqueta: 'Buscar servicio', valor: busqueda, alCambiar: setBusqueda }}
          activos={busqueda !== ''}
          alLimpiar={() => setBusqueda('')}
          resultados={servicios.length === 1 ? '1 servicio' : `${servicios.length} servicios`}
        />
        <Tabla
          titulo="Servicios"
          tarjetas
          columnas={[
            { clave: 'nombre', titulo: 'Servicio', celda: (f) => f.nombre },
            { clave: 'area', titulo: 'Área', celda: (f) => f.area },
            { clave: 'estado', titulo: 'Estado', celda: (f) => <BadgeEstado estado={f.estado} /> },
            { clave: 'precio', titulo: 'Precio', numerica: true, celda: (f) => f.precio },
          ]}
          filas={servicios}
          claveFila={(f) => f.id}
          acciones={(f) => (
            <>
              <Button variant="contorno" size="sm" aria-label={`Editar ${f.nombre}`}>
                <Pencil aria-hidden />
                Editar
              </Button>
              <MenuAcciones
                registro={f.nombre}
                acciones={[
                  { etiqueta: 'Imprimir', icono: <Printer aria-hidden />, alElegir: () => {} },
                  {
                    etiqueta: 'Desactivar',
                    icono: <UserX aria-hidden />,
                    peligro: true,
                    alElegir: () => notificarConDeshacer(`${f.nombre} desactivado`, () => {}),
                  },
                ]}
              />
            </>
          )}
          vacio={
            <EmptyState
              titulo="Ningún servicio coincide"
              descripcion="Pruebe con otro nombre."
              accion={
                <Button variant="contorno" onClick={() => setBusqueda('')}>
                  Limpiar filtros
                </Button>
              }
            />
          }
        />
      </Seccion>

      <Seccion titulo="Pestañas">
        <Pestanas defaultValue="dia">
          <ListaPestanas aria-label="Vista de la agenda">
            <Pestana value="dia">Día</Pestana>
            <Pestana value="semana">Semana</Pestana>
            <Pestana value="mes" disabled>
              Mes
            </Pestana>
          </ListaPestanas>
          <PanelPestana value="dia">Citas del día.</PanelPestana>
          <PanelPestana value="semana">Citas de la semana.</PanelPestana>
        </Pestanas>
      </Seccion>

      <Seccion titulo="Fechas">
        <ul className="space-y-1 text-sm tabular-nums">
          <li>{formatearFecha(FECHA)}</li>
          <li>{formatearFechaHora(FECHA)}</li>
          <li>{formatearFechaLarga(FECHA)}</li>
        </ul>
      </Seccion>

      <Seccion titulo="Tarjeta, cargando y vacío">
        <div className="grid gap-4 sm:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Ingresos del día</CardTitle>
              <CardDescription>Actualizado hace un momento</CardDescription>
            </CardHeader>
            <CardContent className="text-3xl font-semibold">$ 1.250,00</CardContent>
          </Card>
          <Card>
            <CardContent className="space-y-2 pt-4">
              <Skeleton className="h-5 w-2/3" />
              <Skeleton className="h-5 w-full" />
              <Skeleton className="h-5 w-1/2" />
            </CardContent>
          </Card>
        </div>
        <EstadoCarga forma="tabla" filas={3} etiqueta="Ejemplo de carga" />
        <EmptyState
          icono={<Inbox aria-hidden />}
          titulo="Sin resultados"
          descripcion="No hay estudios que coincidan con el filtro. Pruebe con otra fecha."
          accion={<Button variant="contorno">Limpiar filtros</Button>}
        />
      </Seccion>

      <Seccion titulo="Diálogo, aviso y ayuda">
        <div className="flex flex-wrap gap-3">
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="contorno">Abrir diálogo</Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Confirmar acción</DialogTitle>
                <DialogDescription>Esta acción queda registrada en la auditoría.</DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button variant="peligro">Anular</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
          <Button variant="peligro" onClick={() => setConfirmar(true)}>
            Cerrar caja
          </Button>
          <DialogoConfirmar
            abierto={confirmar}
            alCambiar={setConfirmar}
            titulo="¿Cerrar la caja?"
            descripcion="Después no se podrán registrar cobros en esta sesión."
            confirmar="Sí, cerrar caja"
            alConfirmar={() => {}}
          />
          <Button variant="contorno" onClick={() => formulario.abrir(FORMULARIO)}>
            Abrir formulario
          </Button>
          <DialogoFormulario
            abierto={formulario.abierto}
            alCerrar={formulario.cerrar}
            titulo="Nuevo servicio de ejemplo"
            conCambios={formulario.conCambios}
            alEnviar={formulario.cerrar}
          >
            <Campo etiqueta="Nombre del servicio">
              {(c) => (
                <Input
                  {...c}
                  required
                  value={formulario.valores.nombre}
                  onChange={(e) => formulario.cambiar({ nombre: e.target.value })}
                />
              )}
            </Campo>
            <Campo etiqueta="Área del servicio">
              {(c) => (
                <SelectNativo
                  {...c}
                  value={formulario.valores.area}
                  onChange={(e) => formulario.cambiar({ area: e.target.value })}
                >
                  <option value="lab">Laboratorio</option>
                  <option value="eco">Ecografía</option>
                </SelectNativo>
              )}
            </Campo>
            <Casilla
              checked={formulario.valores.activo}
              onChange={(e) => formulario.cambiar({ activo: e.target.checked })}
            >
              Activo
            </Casilla>
          </DialogoFormulario>
          <Button variant="contorno" onClick={() => toast('Aviso informativo')}>
            Mostrar aviso
          </Button>
          <Button
            variant="contorno"
            onClick={() => toast.error('No se pudo guardar. Revise la conexión.')}
          >
            Mostrar error
          </Button>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="fantasma">Pase el cursor</Button>
            </TooltipTrigger>
            <TooltipContent>Ayuda breve</TooltipContent>
          </Tooltip>
        </div>
      </Seccion>
    </div>
  )
}
