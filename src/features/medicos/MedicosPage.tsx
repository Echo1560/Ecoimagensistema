import { useEffect, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { mensajeDeError } from '@/lib/errores'
import {
  actualizarMedico,
  crearMedico,
  fusionarMedicos,
  listarMedicos,
  type DatosMedico,
  type Medico,
} from './api'

interface Formulario extends DatosMedico {
  id: number | null
}

const VACIO: Formulario = { id: null, nombres: '', especialidad: '', telefono: '', institucion: '' }
const CLASE_CAMPO = 'w-full rounded border px-3 py-2'

/** Gestión del catálogo de médicos solicitantes y fusión de duplicados (admin y dueño). */
export function MedicosPage() {
  const [medicos, setMedicos] = useState<Medico[]>([])
  const [texto, setTexto] = useState('')
  const [verInactivos, setVerInactivos] = useState(false)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const [form, setForm] = useState<Formulario | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [fusion, setFusion] = useState<Medico | null>(null)
  const [destinoId, setDestinoId] = useState('')
  const [motivo, setMotivo] = useState('')
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let vigente = true
    const t = setTimeout(
      () => {
        listarMedicos(texto.trim())
          .then((m) => {
            if (!vigente) return
            setMedicos(m)
            setError('')
          })
          .catch((e: unknown) => {
            if (vigente) setError(mensajeDeError(e))
          })
          .finally(() => {
            if (vigente) setCargando(false)
          })
      },
      texto ? 200 : 0,
    )
    return () => {
      vigente = false
      clearTimeout(t)
    }
  }, [texto, version])

  const visibles = verInactivos ? medicos : medicos.filter((m) => m.activo)

  function cambiar<K extends keyof Formulario>(campo: K, valor: Formulario[K]) {
    setForm((f) => (f ? { ...f, [campo]: valor } : f))
  }

  async function guardar(e: FormEvent) {
    e.preventDefault()
    if (!form) return
    setGuardando(true)
    setError('')
    setAviso('')
    try {
      if (form.id === null) {
        const r = await crearMedico(form)
        setAviso(
          r.creado
            ? `Se agregó a ${r.nombres}.`
            : `${r.nombres} ya estaba en el catálogo; no se duplicó.`,
        )
      } else {
        const actual = medicos.find((m) => m.id === form.id)
        await actualizarMedico(form.id, form, actual?.activo ?? true)
        setAviso('Médico actualizado.')
      }
      setForm(null)
      setVersion((v) => v + 1)
    } catch (err) {
      setError(mensajeDeError(err))
    } finally {
      setGuardando(false)
    }
  }

  async function alternar(m: Medico) {
    setError('')
    setAviso('')
    try {
      await actualizarMedico(
        m.id,
        {
          nombres: m.nombres,
          especialidad: m.especialidad ?? '',
          telefono: m.telefono ?? '',
          institucion: m.institucion ?? '',
        },
        !m.activo,
      )
      setVersion((v) => v + 1)
    } catch (err) {
      setError(mensajeDeError(err))
    }
  }

  function abrirFusion(m: Medico) {
    setFusion(m)
    setDestinoId('')
    setMotivo('')
    setError('')
  }

  async function confirmarFusion(e: FormEvent) {
    e.preventDefault()
    if (!fusion || !destinoId) return
    setGuardando(true)
    setError('')
    try {
      const r = await fusionarMedicos(fusion.id, Number(destinoId), motivo)
      const destino = medicos.find((m) => m.id === r.destino_id)
      setAviso(
        `${fusion.nombres} se fusionó en ${destino?.nombres ?? 'el médico elegido'}: ${r.ordenes_reasignadas} orden(es) reasignada(s).`,
      )
      setFusion(null)
      setVersion((v) => v + 1)
    } catch (err) {
      setError(mensajeDeError(err))
    } finally {
      setGuardando(false)
    }
  }

  const candidatos = medicos.filter((m) => m.activo && m.id !== fusion?.id)

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">Médicos solicitantes</h1>
        <Button onClick={() => setForm({ ...VACIO })}>Nuevo médico</Button>
      </div>

      <div className="flex flex-wrap items-end gap-4">
        <label className="space-y-1 text-sm font-medium">
          Buscar
          <Input
            type="search"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="Nombre del médico"
            className="w-72"
          />
        </label>
        <label className="flex items-center gap-2 pb-2 text-sm">
          <input
            type="checkbox"
            checked={verInactivos}
            onChange={(e) => setVerInactivos(e.target.checked)}
          />
          Mostrar desactivados
        </label>
      </div>

      {error && (
        <p
          role="alert"
          className="rounded border border-destructive/40 bg-error p-3 text-sm text-error-fg"
        >
          {error}
        </p>
      )}
      {aviso && (
        <p role="status" className="rounded border bg-muted p-3 text-sm">
          {aviso}
        </p>
      )}

      {form && (
        <form
          onSubmit={(e) => void guardar(e)}
          aria-label={form.id ? 'Editar médico' : 'Nuevo médico'}
          className="grid max-w-xl gap-3 rounded-lg border bg-surface p-4"
        >
          <h2 className="font-semibold">{form.id ? 'Editar médico' : 'Nuevo médico'}</h2>
          <label className="space-y-1 text-sm font-medium">
            Nombres
            <input
              required
              maxLength={150}
              value={form.nombres}
              onChange={(e) => cambiar('nombres', e.target.value)}
              className={CLASE_CAMPO}
            />
          </label>
          <label className="space-y-1 text-sm font-medium">
            Especialidad (opcional)
            <input
              maxLength={100}
              value={form.especialidad}
              onChange={(e) => cambiar('especialidad', e.target.value)}
              className={CLASE_CAMPO}
            />
          </label>
          <label className="space-y-1 text-sm font-medium">
            Teléfono (opcional)
            <input
              maxLength={30}
              value={form.telefono}
              onChange={(e) => cambiar('telefono', e.target.value)}
              className={CLASE_CAMPO}
            />
          </label>
          <label className="space-y-1 text-sm font-medium">
            Institución (opcional)
            <input
              maxLength={150}
              value={form.institucion}
              onChange={(e) => cambiar('institucion', e.target.value)}
              className={CLASE_CAMPO}
            />
          </label>
          <div className="flex gap-2">
            <Button type="submit" disabled={guardando}>
              {guardando ? 'Guardando…' : 'Guardar'}
            </Button>
            <Button type="button" variant="contorno" onClick={() => setForm(null)}>
              Cancelar
            </Button>
          </div>
        </form>
      )}

      {cargando ? (
        <Skeleton data-testid="esqueleto" className="h-40 w-full" />
      ) : visibles.length === 0 ? (
        <EmptyState
          titulo="Sin médicos"
          descripcion="Los médicos se agregan al crear una orden o con «Nuevo médico»."
        />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nombres</TableHead>
              <TableHead>Especialidad</TableHead>
              <TableHead>Teléfono</TableHead>
              <TableHead>Institución</TableHead>
              <TableHead className="text-right">Órdenes</TableHead>
              <TableHead>Estado</TableHead>
              <TableHead>Acciones</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visibles.map((m) => (
              <TableRow key={m.id}>
                <TableCell className="font-medium">{m.nombres}</TableCell>
                <TableCell>{m.especialidad ?? '—'}</TableCell>
                <TableCell>{m.telefono ?? '—'}</TableCell>
                <TableCell>{m.institucion ?? '—'}</TableCell>
                <TableCell className="text-right tabular-nums">{m.ordenes}</TableCell>
                <TableCell>{m.activo ? 'Activo' : 'Desactivado'}</TableCell>
                <TableCell>
                  <div className="flex flex-wrap gap-1">
                    <Button
                      size="sm"
                      variant="contorno"
                      aria-label={`Editar ${m.nombres}`}
                      onClick={() =>
                        setForm({
                          id: m.id,
                          nombres: m.nombres,
                          especialidad: m.especialidad ?? '',
                          telefono: m.telefono ?? '',
                          institucion: m.institucion ?? '',
                        })
                      }
                    >
                      Editar
                    </Button>
                    {m.activo && (
                      <Button
                        size="sm"
                        variant="contorno"
                        aria-label={`Fusionar ${m.nombres} con otro médico`}
                        onClick={() => abrirFusion(m)}
                      >
                        Fusionar
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="contorno"
                      aria-label={`${m.activo ? 'Desactivar' : 'Activar'} ${m.nombres}`}
                      onClick={() => void alternar(m)}
                    >
                      {m.activo ? 'Desactivar' : 'Activar'}
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <Dialog open={fusion !== null} onOpenChange={(abierto) => !abierto && setFusion(null)}>
        <DialogContent>
          <form onSubmit={(e) => void confirmarFusion(e)} className="grid gap-4">
            <DialogHeader>
              <DialogTitle>Fusionar médicos duplicados</DialogTitle>
              <DialogDescription>
                Las órdenes de <strong>{fusion?.nombres}</strong> pasan al médico que elija y este
                queda desactivado. Queda registrado en la auditoría.
              </DialogDescription>
            </DialogHeader>
            <label className="space-y-1 text-sm font-medium">
              Fusionar en (el que se conserva)
              <select
                required
                value={destinoId}
                onChange={(e) => setDestinoId(e.target.value)}
                className={CLASE_CAMPO}
              >
                <option value="">Elija un médico…</option>
                {candidatos.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.nombres}
                    {m.institucion ? ` · ${m.institucion}` : ''} ({m.ordenes} órdenes)
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-sm font-medium">
              Motivo
              <input
                required
                maxLength={300}
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
                className={CLASE_CAMPO}
              />
            </label>
            {error && (
              <p role="alert" className="text-sm text-error-fg">
                {error}
              </p>
            )}
            <DialogFooter>
              <Button type="button" variant="contorno" onClick={() => setFusion(null)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={guardando || !destinoId || !motivo.trim()}>
                {guardando ? 'Fusionando…' : 'Fusionar'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  )
}
