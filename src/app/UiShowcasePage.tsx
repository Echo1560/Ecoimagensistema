import { useState } from 'react'
import { Inbox } from 'lucide-react'
import { toast } from 'sonner'
import { BadgeEstado, type EstadoEstudio } from '@/components/ui/badge-estado'
import { Button } from '@/components/ui/button'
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
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { ConmutadorTema } from '@/theme/ConmutadorTema'
import { useTema } from '@/theme/theme-context'

const ESTADOS: EstadoEstudio[] = ['pendiente', 'en_proceso', 'por_validar', 'completado', 'anulado']

function Seccion({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">{titulo}</h2>
      {children}
    </section>
  )
}

/** Galería de componentes base (solo admin) para revisarlos en claro y noche. */
export function UiShowcasePage() {
  const { tema, efectivo } = useTema()
  const [cargando, setCargando] = useState(false)

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">Componentes base</h1>
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          Tema: {tema} ({efectivo}) <ConmutadorTema />
        </div>
      </div>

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
        <div className="grid gap-3 sm:grid-cols-2">
          <Input placeholder="Cédula o nombre" aria-label="Búsqueda" />
          <Input placeholder="Con error" aria-label="Campo con error" aria-invalid />
          <Select>
            <SelectTrigger aria-label="Área">
              <SelectValue placeholder="Elegir área" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="lab">Laboratorio</SelectItem>
              <SelectItem value="eco">Ecografía</SelectItem>
              <SelectItem value="rx">Radiología</SelectItem>
            </SelectContent>
          </Select>
          <Textarea placeholder="Observaciones" aria-label="Observaciones" />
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

      <Seccion titulo="Tabla">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Paciente</TableHead>
              <TableHead>Estudio</TableHead>
              <TableHead>Estado</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell>Ana Pérez</TableCell>
              <TableCell>Hemograma</TableCell>
              <TableCell>
                <BadgeEstado estado="por_validar" />
              </TableCell>
            </TableRow>
            <TableRow>
              <TableCell>Luis Mora</TableCell>
              <TableCell>Eco abdominal</TableCell>
              <TableCell>
                <BadgeEstado estado="completado" />
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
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
            <CardContent className="space-y-2 pt-5">
              <Skeleton className="h-5 w-2/3" />
              <Skeleton className="h-5 w-full" />
              <Skeleton className="h-5 w-1/2" />
            </CardContent>
          </Card>
        </div>
        <EmptyState
          icono={<Inbox aria-hidden />}
          titulo="Sin resultados"
          descripcion="No hay estudios que coincidan con el filtro. Prueba con otra fecha."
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
          <Button variant="contorno" onClick={() => toast('Aviso informativo')}>
            Mostrar aviso
          </Button>
          <Button
            variant="contorno"
            onClick={() => toast.error('No se pudo guardar. Revisa la conexión.')}
          >
            Mostrar error
          </Button>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="fantasma">Pasa el cursor</Button>
            </TooltipTrigger>
            <TooltipContent>Ayuda breve</TooltipContent>
          </Tooltip>
        </div>
      </Seccion>
    </div>
  )
}
