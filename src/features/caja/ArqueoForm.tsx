import { useEffect, useMemo, useState } from 'react'
import { formatearUSD } from '@/lib/dinero'
import { mensajeDeError } from '@/lib/errores'
import { cerrarCaja, cuadreCaja, type Cuadre } from './api'
import {
  DENOMINACIONES,
  aLineas,
  cantidadValida,
  clave,
  diferencia,
  resultado,
  subtotal,
  totalContado,
} from './conteo'

const MAX_OBS = 300

/** Arqueo por denominación con total y diferencia en vivo; cierra la caja con confirmación. */
export function ArqueoForm({ sesionId, onCerrada }: { sesionId: number; onCerrada: () => void }) {
  const [cuadre, setCuadre] = useState<Cuadre | null>(null)
  const [error, setError] = useState('')
  const [textos, setTextos] = useState<Record<string, string>>({})
  const [observacion, setObservacion] = useState('')
  const [confirmando, setConfirmando] = useState(false)
  const [cerrando, setCerrando] = useState(false)
  const [verificando, setVerificando] = useState(false)

  useEffect(() => {
    let vigente = true
    cuadreCaja(sesionId)
      .then((c) => vigente && setCuadre(c))
      .catch((e: unknown) => vigente && setError(mensajeDeError(e)))
    return () => {
      vigente = false
    }
  }, [sesionId])

  const { cantidades, invalido } = useMemo(() => {
    const c: Record<string, number> = {}
    let malo = false
    for (const d of DENOMINACIONES) {
      const n = cantidadValida(textos[clave(d)] ?? '')
      if (n === null) malo = true
      else c[clave(d)] = n
    }
    return { cantidades: c, invalido: malo }
  }, [textos])

  if (!cuadre) {
    return error ? (
      <p role="alert" className="rounded bg-error p-3 text-error-fg">
        {error}
      </p>
    ) : (
      <p>Cargando caja…</p>
    )
  }

  const contado = invalido ? '0.00' : totalContado(cantidades)
  const dif = diferencia(contado, cuadre.efectivo_esperado)
  const res = resultado(dif)
  const textoDif =
    res === 'CUADRA'
      ? 'La caja cuadra'
      : `${res === 'FALTANTE' ? 'Faltante' : 'Sobrante'} de ${formatearUSD(dif.replace('-', ''))}`
  const claseDif =
    res === 'CUADRA'
      ? 'bg-estado-completado text-estado-completado-fg'
      : res === 'FALTANTE'
        ? 'bg-error text-error-fg'
        : 'bg-estado-validar text-estado-validar-fg'

  // Vuelve a pedir el cuadre: pudo entrar un cobro desde que se abrió la pantalla.
  async function pedirConfirmacion() {
    setVerificando(true)
    setError('')
    try {
      setCuadre(await cuadreCaja(sesionId))
      setConfirmando(true)
    } catch (e) {
      setError(mensajeDeError(e))
    } finally {
      setVerificando(false)
    }
  }

  async function cerrar() {
    setCerrando(true)
    setError('')
    try {
      await cerrarCaja(sesionId, aLineas(cantidades), observacion)
      onCerrada()
    } catch (e) {
      setError(mensajeDeError(e))
      setConfirmando(false)
    } finally {
      setCerrando(false)
    }
  }

  return (
    <div className="mx-auto grid max-w-4xl gap-4 md:grid-cols-2">
      <form
        aria-label="Arqueo de caja"
        className="space-y-3 rounded border bg-surface p-4"
        onSubmit={(ev) => ev.preventDefault()}
      >
        <h2 className="text-lg font-semibold">Contar el efectivo</h2>
        <p className="text-sm text-muted-foreground">
          Escriba cuántos billetes y monedas hay de cada valor. Lo que no tenga, déjelo vacío.
        </p>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th className="py-1">Denominación</th>
              <th className="py-1">Cantidad</th>
              <th className="py-1 text-right">Subtotal</th>
            </tr>
          </thead>
          <tbody>
            {DENOMINACIONES.map((d) => {
              const k = clave(d)
              const malo = cantidadValida(textos[k] ?? '') === null
              return (
                <tr key={k} className="border-t">
                  <td className="py-1">
                    <label htmlFor={`cant-${k}`}>{d.etiqueta}</label>
                  </td>
                  <td className="py-1">
                    <input
                      id={`cant-${k}`}
                      inputMode="numeric"
                      autoComplete="off"
                      value={textos[k] ?? ''}
                      onChange={(ev) => setTextos((t) => ({ ...t, [k]: ev.target.value }))}
                      aria-invalid={malo}
                      className={`w-24 rounded border px-2 py-1 ${malo ? 'border-destructive' : ''}`}
                    />
                  </td>
                  <td className="py-1 text-right tabular-nums">
                    {formatearUSD(subtotal(d, cantidades[k] ?? 0))}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {invalido && (
          <p role="alert" className="text-sm text-error-fg">
            Use solo números enteros (0 a 100000) en las cantidades.
          </p>
        )}
        <div>
          <label htmlFor="obs-cierre" className="block text-sm font-medium">
            Observación (opcional)
          </label>
          <textarea
            id="obs-cierre"
            value={observacion}
            maxLength={MAX_OBS}
            onChange={(ev) => setObservacion(ev.target.value)}
            rows={2}
            className="w-full rounded border px-3 py-2"
          />
        </div>
      </form>

      <div className="space-y-3 md:sticky md:top-4 md:self-start">
        <section
          aria-label="Resumen del cuadre"
          className="space-y-2 rounded border bg-surface p-4"
        >
          <h2 className="text-lg font-semibold">Cuadre</h2>
          <dl className="space-y-1 text-sm">
            <Linea t="Fondo inicial" v={cuadre.fondo_inicial} />
            <Linea t="+ Cobros en efectivo" v={cuadre.pagos_efectivo} />
            <Linea t="− Devoluciones en efectivo" v={cuadre.devoluciones_efectivo} />
            <Linea t="− Egresos de caja chica" v={cuadre.egresos_efectivo} />
            <Linea t="+ Ingresos extraordinarios" v={cuadre.ingresos_efectivo} />
            <Linea t="Efectivo esperado" v={cuadre.efectivo_esperado} fuerte />
            <Linea t="Efectivo contado" v={contado} fuerte />
          </dl>
          <p role="status" className={`rounded p-3 text-center text-lg font-bold ${claseDif}`}>
            {textoDif}
          </p>
          <p className="text-xs text-muted-foreground">
            Transferencias cobradas: {formatearUSD(cuadre.pagos_transferencia)} (no entran en el
            efectivo).
          </p>
        </section>
        {error && (
          <p role="alert" className="rounded bg-error p-3 text-error-fg">
            {error}
          </p>
        )}
        <button
          type="button"
          disabled={invalido || verificando}
          onClick={() => void pedirConfirmacion()}
          className="w-full rounded bg-primary transition-[background-color,transform] duration-150 active:scale-[.98] hover:bg-primary/90 px-4 py-2 font-medium text-primary-foreground disabled:opacity-50"
        >
          Cerrar caja
        </button>
      </div>

      {confirmando && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="titulo-confirmar-cierre"
          onKeyDown={(e) => {
            if (e.key === 'Escape' && !cerrando) setConfirmando(false)
          }}
          className="fixed inset-0 z-10 flex items-center justify-center bg-foreground/40 p-4"
        >
          <div className="w-full max-w-md space-y-3 rounded bg-surface p-4 shadow-lg">
            <h2 id="titulo-confirmar-cierre" className="text-lg font-semibold">
              ¿Cerrar la caja{cuadre.cajero ? ` de ${cuadre.cajero}` : ''}?
            </h2>
            <p>
              Contó {formatearUSD(contado)} y se esperaban {formatearUSD(cuadre.efectivo_esperado)}:{' '}
              <strong>{textoDif.toLowerCase()}</strong>.
            </p>
            <p className="text-sm text-muted-foreground">
              Al cerrar ya no se podrán registrar cobros ni cambios en esta caja. Solo el
              administrador puede reabrirla.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                autoFocus
                disabled={cerrando}
                onClick={() => setConfirmando(false)}
                className="rounded border px-4 py-2 hover:bg-muted"
              >
                Volver a contar
              </button>
              <button
                type="button"
                disabled={cerrando}
                onClick={() => void cerrar()}
                className="rounded bg-primary transition-[background-color,transform] duration-150 active:scale-[.98] hover:bg-primary/90 px-4 py-2 font-medium text-primary-foreground disabled:opacity-50"
              >
                {cerrando ? 'Cerrando…' : 'Sí, cerrar caja'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function Linea({ t, v, fuerte }: { t: string; v: string; fuerte?: boolean }) {
  return (
    <div className={`flex justify-between ${fuerte ? 'border-t pt-1 font-semibold' : ''}`}>
      <dt>{t}</dt>
      <dd className="tabular-nums">{formatearUSD(v)}</dd>
    </div>
  )
}
