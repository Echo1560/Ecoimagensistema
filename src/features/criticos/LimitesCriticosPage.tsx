import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Aviso } from '@/components/ui/aviso'
import { CabeceraPagina } from '@/components/ui/cabecera-pagina'
import { EstadoCarga } from '@/components/ui/estado-carga'
import { Button } from '@/components/ui/button'
import { Input, campoBase } from '@/components/ui/input'
import { mensajeDeError } from '@/lib/errores'
import {
  crearLimiteCritico,
  desactivarLimiteCritico,
  listarLimitesCriticos,
  listarParametrosNumericos,
  numeroOpcional,
  textoLimite,
  type LimiteCritico,
  type ParametroNumerico,
} from './api'

/**
 * Límites críticos por parámetro (TITA-243), con sexo y edad opcionales como los rangos normales.
 * Un parámetro sin límites críticos funciona igual que antes. Solo el administrador los edita.
 */
export function LimitesCriticosPage() {
  const [parametros, setParametros] = useState<ParametroNumerico[] | null>(null)
  const [limites, setLimites] = useState<LimiteCritico[]>([])
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const [version, setVersion] = useState(0)
  const [guardando, setGuardando] = useState(false)

  const [parametroId, setParametroId] = useState('')
  const [sexo, setSexo] = useState('')
  const [edadMin, setEdadMin] = useState('')
  const [edadMax, setEdadMax] = useState('')
  const [bajo, setBajo] = useState('')
  const [alto, setAlto] = useState('')

  useEffect(() => {
    let vigente = true
    Promise.all([listarParametrosNumericos(), listarLimitesCriticos()]).then(
      ([p, l]) => {
        if (!vigente) return
        setParametros(p)
        setLimites(l)
        setError('')
      },
      (e: unknown) => vigente && setError(mensajeDeError(e)),
    )
    return () => {
      vigente = false
    }
  }, [version])

  const porParametro = useMemo(() => {
    const m = new Map<number, LimiteCritico[]>()
    for (const l of limites) m.set(l.parametro_id, [...(m.get(l.parametro_id) ?? []), l])
    return m
  }, [limites])

  const conLimites = (parametros ?? []).filter((p) => porParametro.has(p.id))

  async function guardar(ev: FormEvent) {
    ev.preventDefault()
    setError('')
    setAviso('')
    const critBajo = numeroOpcional(bajo)
    const critAlto = numeroOpcional(alto)
    if (critBajo === null && critAlto === null) {
      setError('Indique al menos un límite crítico, bajo o alto.')
      return
    }
    if (critBajo !== null && critAlto !== null && critBajo >= critAlto) {
      setError('El límite bajo debe ser menor que el alto.')
      return
    }
    setGuardando(true)
    try {
      await crearLimiteCritico({
        parametro_id: Number(parametroId),
        sexo: sexo || null,
        edad_min_meses: numeroOpcional(edadMin),
        edad_max_meses: numeroOpcional(edadMax),
        critico_bajo: critBajo,
        critico_alto: critAlto,
      })
      setAviso('Límite crítico guardado.')
      setBajo('')
      setAlto('')
      setEdadMin('')
      setEdadMax('')
      setVersion((v) => v + 1)
    } catch (e) {
      setError(mensajeDeError(e))
    } finally {
      setGuardando(false)
    }
  }

  async function quitar(id: number) {
    setError('')
    setAviso('')
    try {
      await desactivarLimiteCritico(id)
      setAviso('Límite crítico desactivado.')
      setVersion((v) => v + 1)
    } catch (e) {
      setError(mensajeDeError(e))
    }
  }

  return (
    <section aria-label="Límites críticos" className="max-w-4xl space-y-4">
      <CabeceraPagina
        titulo="Límites críticos de laboratorio"
        ayuda={
          <>
            Un valor por debajo del límite bajo o por encima del alto se marca como crítico y, para
            validar el estudio, hay que registrar a quién se avisó. Los parámetros sin límites
            críticos no cambian. Las edades van en meses (12 meses = 1 año); sin sexo ni edad, el
            límite vale para todos.
          </>
        }
      />
      {aviso && <Aviso tipo="exito">{aviso}</Aviso>}
      {error && (
        <Aviso
          tipo="error"
          accion={
            !parametros && (
              <Button variant="contorno" size="sm" onClick={() => setVersion((v) => v + 1)}>
                Reintentar
              </Button>
            )
          }
        >
          {error}
        </Aviso>
      )}
      {!parametros && !error && (
        <EstadoCarga forma="ficha" filas={3} etiqueta="Cargando parámetros" />
      )}
      {parametros && (
        <>
          <form
            aria-label="Nuevo límite crítico"
            onSubmit={(ev) => void guardar(ev)}
            className="grid gap-3 rounded-lg border bg-card p-4 sm:grid-cols-3"
          >
            <div className="space-y-1 sm:col-span-3">
              <label htmlFor="lc-parametro" className="block text-sm font-medium">
                Parámetro
              </label>
              <select
                id="lc-parametro"
                className={`${campoBase} min-h-10`}
                required
                value={parametroId}
                onChange={(ev) => setParametroId(ev.target.value)}
              >
                <option value="">Elija un parámetro…</option>
                {parametros.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.servicio} · {p.nombre}
                    {p.unidad ? ` (${p.unidad})` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="lc-sexo" className="block text-sm font-medium">
                Sexo
              </label>
              <select
                id="lc-sexo"
                className={`${campoBase} min-h-10`}
                value={sexo}
                onChange={(ev) => setSexo(ev.target.value)}
              >
                <option value="">Ambos</option>
                <option value="F">Mujeres</option>
                <option value="M">Hombres</option>
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="lc-emin" className="block text-sm font-medium">
                Edad desde (meses)
              </label>
              <Input
                id="lc-emin"
                inputMode="numeric"
                value={edadMin}
                onChange={(ev) => setEdadMin(ev.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="lc-emax" className="block text-sm font-medium">
                Edad hasta, sin incluir (meses)
              </label>
              <Input
                id="lc-emax"
                inputMode="numeric"
                value={edadMax}
                onChange={(ev) => setEdadMax(ev.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="lc-bajo" className="block text-sm font-medium">
                Crítico bajo (menor que)
              </label>
              <Input
                id="lc-bajo"
                inputMode="decimal"
                value={bajo}
                onChange={(ev) => setBajo(ev.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="lc-alto" className="block text-sm font-medium">
                Crítico alto (mayor que)
              </label>
              <Input
                id="lc-alto"
                inputMode="decimal"
                value={alto}
                onChange={(ev) => setAlto(ev.target.value)}
              />
            </div>
            <div className="flex items-end">
              <Button type="submit" disabled={guardando || parametroId === ''}>
                Guardar límite
              </Button>
            </div>
          </form>

          {conLimites.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Aún no hay límites críticos: ningún resultado se marca como crítico.
            </p>
          ) : (
            <ul className="space-y-3">
              {conLimites.map((p) => (
                <li key={p.id} className="rounded-lg border bg-card p-4">
                  <p className="font-medium">
                    {p.nombre}{' '}
                    <span className="text-sm font-normal text-muted-foreground">
                      · {p.servicio}
                    </span>
                  </p>
                  <ul className="mt-1 space-y-1 text-sm">
                    {(porParametro.get(p.id) ?? []).map((l) => (
                      <li key={l.id} className="flex flex-wrap items-center gap-2">
                        <span>{textoLimite(l, p.unidad)}</span>
                        <Button
                          type="button"
                          size="sm"
                          variant="contorno"
                          aria-label={`Desactivar límite de ${p.nombre}`}
                          onClick={() => void quitar(l.id)}
                        >
                          Desactivar
                        </Button>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  )
}
