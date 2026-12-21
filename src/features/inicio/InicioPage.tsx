import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  ClipboardList,
  FilePlus2,
  Inbox,
  LayoutDashboard,
  Users,
  Wallet,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/features/auth/auth-context'
import { esRol, ETIQUETA_ROL } from '@/features/auth/permisos'
import { mensajeDeError } from '@/lib/errores'
import {
  cargarInicioAdmin,
  cargarInicioRecepcion,
  cargarInicioTecnico,
  type InicioAdmin,
  type InicioRecepcion,
} from './api'
import { PanelNegocioContenido } from '@/features/panel/PanelNegocioPage'
import { AvisoCriticos } from '@/features/criticos/AvisoCriticos'
import { AvisoRespaldo } from './AvisoRespaldo'
import { ResumenAyer } from './ResumenAyer'
import { Cifra } from './Cifra'
import type { ResumenBandeja } from './resumen'

/** Carga una vez y expone `datos`, `error` y el estado de carga (esqueletos). */
function useCarga<T>(cargar: () => Promise<T>) {
  const [estado, setEstado] = useState<{ datos: T | null; error: string | null }>({
    datos: null,
    error: null,
  })
  useEffect(() => {
    let vigente = true
    cargar().then(
      (datos) => vigente && setEstado({ datos, error: null }),
      (e: unknown) => vigente && setEstado({ datos: null, error: mensajeDeError(e) }),
    )
    return () => {
      vigente = false
    }
    // `cargar` es una función de módulo estable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return { ...estado, cargando: !estado.datos && !estado.error }
}

function Tarjeta({
  titulo,
  icono,
  cargando,
  children,
}: {
  titulo: string
  icono: ReactNode
  cargando: boolean
  children: ReactNode
}) {
  const cuerpo = (
    <Card className="h-full transition-colors duration-150 ease-[var(--easing)] hover:border-primary/40">
      <CardHeader className="flex-row items-center gap-2 pb-2 text-muted-foreground [&_svg]:size-4">
        {icono}
        <CardTitle className="text-sm font-medium">{titulo}</CardTitle>
      </CardHeader>
      <CardContent>
        {cargando ? (
          <Skeleton data-testid="esqueleto" className="h-9 w-28" />
        ) : (
          <div className="text-3xl font-semibold text-foreground">{children}</div>
        )}
      </CardContent>
    </Card>
  )
  return cuerpo
}

function Rejilla({ children }: { children: ReactNode }) {
  return <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{children}</div>
}

function Recepcion() {
  const { datos, error, cargando } = useCarga<InicioRecepcion>(cargarInicioRecepcion)
  const caja = datos?.caja
  return (
    <>
      {error && <Aviso texto={error} />}
      <Rejilla>
        <Tarjeta titulo="Caja" icono={<Wallet />} cargando={cargando}>
          {caja ? (
            <>
              <span className="text-base font-medium text-estado-completado-fg">
                {caja.estado === 'REABIERTA' ? 'Reabierta' : 'Abierta'}
              </span>
              <div>
                <span className="mr-1 text-sm font-normal text-muted-foreground">fondo</span>
                <Cifra valor={caja.fondo_inicial} usd />
              </div>
            </>
          ) : (
            <span className="text-base font-medium text-muted-foreground">Cerrada</span>
          )}
        </Tarjeta>
        <Tarjeta titulo="Turnos de hoy" icono={<ClipboardList />} cargando={cargando}>
          <Cifra valor={datos?.turnos ?? 0} />
        </Tarjeta>
        <Link
          to="/turnos"
          className="rounded-xl focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          <Tarjeta titulo="En espera" icono={<Users />} cargando={cargando}>
            <span className="text-base font-medium">
              {['LAB', 'ECO', 'RX', 'DEN'].map((a, i) => (
                <span key={a}>
                  {i > 0 && ' · '}
                  {a} <Cifra valor={datos?.espera?.[a] ?? 0} />
                </span>
              ))}
            </span>
          </Tarjeta>
        </Link>
        <Tarjeta titulo="Resultados listos para entregar" icono={<Inbox />} cargando={cargando}>
          <Cifra valor={datos?.listos ?? 0} />
        </Tarjeta>
      </Rejilla>
      <Button asChild size="lg" className="w-fit">
        <Link to="/recepcion">
          <FilePlus2 aria-hidden /> Nueva orden
        </Link>
      </Button>
    </>
  )
}

function Tecnico() {
  const { datos, error, cargando } = useCarga<ResumenBandeja>(cargarInicioTecnico)
  const filas: [string, keyof ResumenBandeja][] = [
    ['Pendientes', 'pendientes'],
    ['En proceso', 'enProceso'],
    ['Por validar', 'porValidar'],
    ['Completados', 'completados'],
    ['Atrasados', 'atrasados'],
  ]
  return (
    <>
      {error && <Aviso texto={error} />}
      <Rejilla>
        {filas.map(([titulo, clave]) => (
          <Tarjeta
            key={clave}
            titulo={titulo}
            icono={clave === 'atrasados' ? <AlertTriangle /> : <Inbox />}
            cargando={cargando}
          >
            <Cifra valor={datos?.[clave] ?? 0} />
          </Tarjeta>
        ))}
      </Rejilla>
    </>
  )
}

function Admin() {
  const { datos, error, cargando } = useCarga<InicioAdmin>(cargarInicioAdmin)
  const a = datos?.alertas
  return (
    <>
      {error && <Aviso texto={error} />}
      <Button asChild variant="contorno" className="w-fit">
        <Link to="/panel">
          <LayoutDashboard aria-hidden /> Panel del negocio
        </Link>
      </Button>
      <Rejilla>
        <Tarjeta titulo="Ingresos de hoy" icono={<Wallet />} cargando={cargando}>
          <Cifra valor={datos?.ingresosDia ?? 0} usd />
        </Tarjeta>
        <Tarjeta titulo="Ingresos de la semana" icono={<Wallet />} cargando={cargando}>
          <Cifra valor={datos?.ingresosSemana ?? 0} usd />
        </Tarjeta>
        <Tarjeta titulo="Cajas abiertas" icono={<Wallet />} cargando={cargando}>
          <Cifra valor={datos?.cajasAbiertas ?? 0} />
        </Tarjeta>
        <Tarjeta titulo="Alertas de stock" icono={<AlertTriangle />} cargando={cargando}>
          <Cifra valor={(a?.lotes ?? 0) + (a?.reposicion ?? 0)} />
        </Tarjeta>
        <Tarjeta titulo="Faltantes de consumo" icono={<AlertTriangle />} cargando={cargando}>
          <Cifra valor={a?.faltantes ?? 0} />
        </Tarjeta>
      </Rejilla>
    </>
  )
}

function Aviso({ texto }: { texto: string }) {
  return (
    <p
      role="alert"
      className="rounded-md border border-error-fg/40 bg-error p-3 text-sm text-error-fg"
    >
      No se pudo cargar parte del resumen: {texto}
    </p>
  )
}

export function InicioPage() {
  const { perfil } = useAuth()
  if (!perfil || !esRol(perfil.rol)) return null
  const rol = perfil.rol
  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-2xl font-semibold">Inicio</h1>
        <p className="text-sm text-muted-foreground">
          {ETIQUETA_ROL[rol]} · {perfil.nombre}
        </p>
      </header>
      {(rol === 'admin' || rol === 'dueno') && <AvisoCriticos />}
      {(rol === 'admin' || rol === 'dueno') && <AvisoRespaldo />}
      {rol === 'recepcion' && <Recepcion />}
      {rol === 'tecnico' && <Tecnico />}
      {(rol === 'admin' || rol === 'dueno') && <ResumenAyer />}
      {rol === 'admin' && <Admin />}
      {rol === 'dueno' && <PanelNegocioContenido />}
    </div>
  )
}
