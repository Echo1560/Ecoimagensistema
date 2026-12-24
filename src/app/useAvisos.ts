import { useCallback, useEffect, useRef, useState } from 'react'
import { resumenCriticosHoy, type ResumenCriticos } from '@/features/criticos/api'
import { cargarEstadoRespaldo, type ResumenRespaldo } from '@/features/inicio/respaldo'
import {
  cargarAlertas,
  clavesDeAlertas,
  contarAlertas,
  type Alertas,
} from '@/features/inventario/alertas'
import { guardarVistas, leerVistas } from '@/features/inventario/alertasVistas'

const CADA = 5 * 60_000

/** Cada fuente va por su lado: si una falla, conserva su último dato y las otras se muestran. */
interface Fuente<T> {
  dato: T | null
  fallo: boolean
}
const VACIA = { dato: null, fallo: false }

/**
 * Avisos de la campana (Dueño y Administrador). Se cargan al entrar, al pedirlo (`refrescar`)
 * y cada 5 minutos mientras la pestaña está visible.
 */
export function useAvisos(perfilId: string) {
  const [criticos, setCriticos] = useState<Fuente<ResumenCriticos>>(VACIA)
  const [respaldo, setRespaldo] = useState<Fuente<ResumenRespaldo>>(VACIA)
  const [inventario, setInventario] = useState<Fuente<Alertas>>(VACIA)
  const [vistas, setVistas] = useState(() => leerVistas(perfilId))
  // Solo vale la respuesta de la última carga; al desmontar, ninguna.
  const carga = useRef(0)
  const ultima = useRef(0)

  const cargar = useCallback(
    (revisar: boolean) => {
      const id = ++carga.current
      ultima.current = Date.now()
      const pedir = <T>(
        promesa: Promise<T>,
        guardar: (f: (antes: Fuente<T>) => Fuente<T>) => void,
        alLlegar?: (dato: T) => void,
      ) =>
        promesa.then(
          (dato) => {
            if (id !== carga.current) return
            guardar(() => ({ dato, fallo: false }))
            alLlegar?.(dato)
          },
          () => {
            if (id === carga.current) guardar((antes) => ({ ...antes, fallo: true }))
          },
        )
      void pedir(resumenCriticosHoy(), setCriticos)
      void pedir(cargarEstadoRespaldo(), setRespaldo)
      void pedir(cargarAlertas(revisar), setInventario, (a) => {
        // Se olvidan las que ya no están vigentes: si una reaparece, vuelve a avisar.
        const vigentes = new Set(clavesDeAlertas(a))
        const quedan = new Set([...leerVistas(perfilId)].filter((c) => vigentes.has(c)))
        guardarVistas(perfilId, quedan)
        setVistas(quedan)
      })
    },
    [perfilId],
  )

  useEffect(() => {
    const contador = carga
    // Al entrar se revisa además la lista de reposición; los refrescos solo leen.
    cargar(true)
    const siToca = () => {
      if (!document.hidden && Date.now() - ultima.current >= CADA) cargar(false)
    }
    const reloj = window.setInterval(siToca, 30_000)
    document.addEventListener('visibilitychange', siToca)
    return () => {
      contador.current++
      window.clearInterval(reloj)
      document.removeEventListener('visibilitychange', siToca)
    }
  }, [cargar])

  const claves = inventario.dato ? clavesDeAlertas(inventario.dato) : []
  const nuevas = claves.filter((c) => !vistas.has(c)).length
  const sinAvisar = criticos.dato?.estudios_sin_aviso ?? 0
  const r = respaldo.dato
  const respaldoMal = r?.aplica && r.estado !== 'OK' ? r : null

  return {
    sinAvisar,
    respaldoMal,
    alertas: inventario.dato ? contarAlertas(inventario.dato) : 0,
    nuevas,
    pendientes: sinAvisar + (respaldoMal ? 1 : 0) + nuevas,
    cargando: [criticos, respaldo, inventario].some((f) => !f.dato && !f.fallo),
    fallos: [
      criticos.fallo && 'valores críticos',
      respaldo.fallo && 'respaldos',
      inventario.fallo && 'inventario',
    ].filter((f) => f !== false),
    refrescar: () => cargar(false),
    /** Las alertas de inventario que se mostraron dejan de contar en el globo. */
    marcarVistas: () => {
      if (claves.length === 0) return
      guardarVistas(perfilId, claves)
      setVistas(new Set(claves))
    },
  }
}
