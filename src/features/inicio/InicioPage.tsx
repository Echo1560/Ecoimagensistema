import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowRight,
  CircleCheck,
  ClipboardList,
  FilePlus2,
  FileCheck,
  Inbox,
  LayoutDashboard,
  Loader,
  PackageX,
  Users,
  Wallet,
} from 'lucide-react'
import { AvisoReintentar } from '@/components/ui/aviso'
import { Button } from '@/components/ui/button'
import { CabeceraPagina } from '@/components/ui/cabecera-pagina'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/features/auth/auth-context'
import { esAdminONegocio, esRol, ETIQUETA_ROL, type Rol } from '@/features/auth/permisos'
import { mensajeDeError } from '@/lib/errores'
import { cn } from '@/lib/utils'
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

/** Carga una vez y expone `datos`, `error`, `reintentar` y el estado de carga (esqueletos). */
function useCarga<T>(cargar: () => Promise<T>) {
  const [estado, setEstado] = useState<{ datos: T | null; error: string | null }>({
    datos: null,
    error: null,
  })
  const [version, setVersion] = useState(0)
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
  }, [version])
  const reintentar = useCallback(() => {
    setEstado({ datos: null, error: null })
    setVersion((v) => v + 1)
  }, [])
  return { ...estado, cargando: !estado.datos && !estado.error, reintentar }
}

/** Cifra que lleva a su pantalla ya filtrada: allí se ven esos mismos registros. */
function Tarjeta({
  titulo,
  a,
  icono,
  cargando,
  atencion = false,
  children,
}: {
  titulo: string
  a: string
  icono: ReactNode
  cargando: boolean
  /** Hay algo que resolver: borde y cifra resaltados (el título ya lo dice con palabras). */
  atencion?: boolean
  /** Sin contenido (no se pudo cargar) muestra «—», nunca un cero. */
  children: ReactNode
}) {
  return (
    <Link to={a} className="group rounded-lg">
      <Card
        className={cn(
          'h-full transition-colors duration-rapido ease-estandar group-hover:border-primary group-hover:bg-muted/50',
          atencion && 'border-destructive/60',
        )}
      >
        <CardHeader className="flex-row items-center gap-2 pb-2 text-muted-foreground [&_svg]:size-4 [&_svg]:shrink-0">
          {icono}
          <h2 className="text-sm leading-tight font-medium">{titulo}</h2>
          <ArrowRight
            aria-hidden
            className="ml-auto opacity-60 transition-opacity duration-rapido ease-estandar group-hover:opacity-100"
          />
        </CardHeader>
        <CardContent>
          {cargando ? (
            <Skeleton data-testid="esqueleto" className="h-9 w-28" />
          ) : (
            <div
              className={cn(
                'text-3xl font-semibold',
                atencion ? 'text-destructive' : 'text-foreground',
              )}
            >
              {children ?? '—'}
            </div>
          )}
        </CardContent>
      </Card>
    </Link>
  )
}

/** En el PC, todas las tarjetas del rol en una sola fila. */
function Rejilla({ columnas, children }: { columnas: 4 | 5; children: ReactNode }) {
  return (
    <div
      className={cn(
        'grid gap-4 sm:grid-cols-2',
        columnas === 4 ? 'lg:grid-cols-4' : 'lg:grid-cols-3 xl:grid-cols-5',
      )}
    >
      {children}
    </div>
  )
}

function ErrorResumen({ error, reintentar }: { error: string; reintentar: () => void }) {
  return (
    <AvisoReintentar alReintentar={reintentar}>
      No se pudo cargar parte del resumen: {error}
    </AvisoReintentar>
  )
}

function EstadoDeCaja({ caja }: { caja: InicioRecepcion['caja'] }) {
  if (!caja || caja.estado === 'CERRADA') {
    return (
      <>
        <span className="text-base font-medium text-muted-foreground">Cerrada</span>
        <p className="text-sm font-normal text-muted-foreground">
          {caja ? 'El cierre de hoy ya está hecho.' : 'Ábrala para poder cobrar.'}
        </p>
      </>
    )
  }
  return (
    <>
      <span className="text-base font-medium text-estado-completado-fg">
        {caja.estado === 'REABIERTA' ? 'Reabierta' : 'Abierta'}
      </span>
      <div>
        <span className="mr-1 text-sm font-normal text-muted-foreground">fondo</span>
        <Cifra valor={caja.fondo_inicial} usd />
      </div>
    </>
  )
}

function Recepcion() {
  const { datos, error, cargando, reintentar } = useCarga<InicioRecepcion>(cargarInicioRecepcion)
  return (
    <>
      {error && <ErrorResumen error={error} reintentar={reintentar} />}
      <Rejilla columnas={4}>
        <Tarjeta
          titulo="En espera"
          a="/turnos?estado=EN_ESPERA"
          icono={<Users aria-hidden />}
          cargando={cargando}
        >
          {datos && (
            <>
              <Cifra valor={datos.enEspera} />
              <p className="text-sm font-medium text-muted-foreground">
                {['LAB', 'ECO', 'RX', 'DEN'].map((a, i) => (
                  <span key={a}>
                    {i > 0 && ' · '}
                    {a} <span className="tabular-nums">{datos.espera?.[a] ?? 0}</span>
                  </span>
                ))}
              </p>
            </>
          )}
        </Tarjeta>
        <Tarjeta
          titulo="Turnos listos para entregar"
          a="/turnos?estado=LISTO"
          icono={<FileCheck aria-hidden />}
          cargando={cargando}
        >
          {datos && <Cifra valor={datos.listos} />}
        </Tarjeta>
        <Tarjeta titulo="Caja" a="/caja" icono={<Wallet aria-hidden />} cargando={cargando}>
          {datos && <EstadoDeCaja caja={datos.caja} />}
        </Tarjeta>
        <Tarjeta
          titulo="Turnos de hoy"
          a="/turnos"
          icono={<ClipboardList aria-hidden />}
          cargando={cargando}
        >
          {datos && <Cifra valor={datos.turnos} />}
        </Tarjeta>
      </Rejilla>
    </>
  )
}

const FILAS_TECNICO: {
  titulo: string
  clave: keyof ResumenBandeja
  estado: string
  icono: ReactNode
}[] = [
  {
    titulo: 'Atrasados',
    clave: 'atrasados',
    estado: 'ATRASADO',
    icono: <AlertTriangle aria-hidden />,
  },
  { titulo: 'Pendientes', clave: 'pendientes', estado: 'PENDIENTE', icono: <Inbox aria-hidden /> },
  { titulo: 'En proceso', clave: 'enProceso', estado: 'EN_PROCESO', icono: <Loader aria-hidden /> },
  {
    titulo: 'Por validar',
    clave: 'porValidar',
    estado: 'POR_VALIDAR',
    icono: <FileCheck aria-hidden />,
  },
  {
    titulo: 'Completados',
    clave: 'completados',
    estado: 'COMPLETADO',
    icono: <CircleCheck aria-hidden />,
  },
]

function Tecnico() {
  const { datos, error, cargando, reintentar } = useCarga<ResumenBandeja>(cargarInicioTecnico)
  return (
    <>
      {error && <ErrorResumen error={error} reintentar={reintentar} />}
      <Rejilla columnas={5}>
        {FILAS_TECNICO.map(({ titulo, clave, estado, icono }) => (
          <Tarjeta
            key={clave}
            titulo={titulo}
            a={`/bandeja?estado=${estado}`}
            icono={icono}
            cargando={cargando}
            atencion={clave === 'atrasados' && (datos?.atrasados ?? 0) > 0}
          >
            {datos && <Cifra valor={datos[clave]} />}
          </Tarjeta>
        ))}
      </Rejilla>
    </>
  )
}

/** Cifras de hoy para Administrador y Dueño. */
function Negocio() {
  const { datos, error, cargando, reintentar } = useCarga<InicioAdmin>(cargarInicioAdmin)
  const a = datos?.alertas
  return (
    <>
      {error && <ErrorResumen error={error} reintentar={reintentar} />}
      <Rejilla columnas={5}>
        <Tarjeta
          titulo="Ingresos de hoy"
          a="/estado-resultados?periodo=HOY"
          icono={<Wallet aria-hidden />}
          cargando={cargando}
        >
          {datos && <Cifra valor={datos.ingresosDia} usd />}
        </Tarjeta>
        <Tarjeta
          titulo="Ingresos de la semana"
          a="/estado-resultados?periodo=SEMANA"
          icono={<Wallet aria-hidden />}
          cargando={cargando}
        >
          {datos && <Cifra valor={datos.ingresosSemana} usd />}
        </Tarjeta>
        <Tarjeta
          titulo="Cajas abiertas"
          a="/caja?sesiones=abiertas"
          icono={<Wallet aria-hidden />}
          cargando={cargando}
        >
          {datos && <Cifra valor={datos.cajasAbiertas} />}
        </Tarjeta>
        <Tarjeta
          titulo="Alertas de stock"
          a="/alertas?tipo=stock"
          icono={<AlertTriangle aria-hidden />}
          cargando={cargando}
        >
          {a && <Cifra valor={a.lotes + a.reposicion} />}
        </Tarjeta>
        <Tarjeta
          titulo="Faltantes de consumo"
          a="/alertas?tipo=faltantes"
          icono={<PackageX aria-hidden />}
          cargando={cargando}
        >
          {a && <Cifra valor={a.faltantes} />}
        </Tarjeta>
      </Rejilla>
    </>
  )
}

const PANEL = { a: '/panel', etiqueta: 'Panel del negocio', icono: <LayoutDashboard aria-hidden /> }

/** Lo primero que hace cada rol al empezar. */
const ACCION: Record<Rol, { a: string; etiqueta: string; icono: ReactNode }> = {
  recepcion: { a: '/recepcion', etiqueta: 'Nueva orden', icono: <FilePlus2 aria-hidden /> },
  tecnico: { a: '/bandeja', etiqueta: 'Abrir bandeja', icono: <Inbox aria-hidden /> },
  admin: PANEL,
  dueno: PANEL,
}

export function InicioPage() {
  const { perfil } = useAuth()
  if (!perfil || !esRol(perfil.rol)) return null
  const rol = perfil.rol
  const accion = ACCION[rol]
  return (
    <div className="flex flex-col gap-4">
      <CabeceraPagina
        titulo="Inicio"
        ayuda={`${ETIQUETA_ROL[rol]} · ${perfil.nombre}`}
        acciones={
          <Button asChild>
            <Link to={accion.a}>
              {accion.icono} {accion.etiqueta}
            </Link>
          </Button>
        }
      />
      {rol === 'recepcion' && <Recepcion />}
      {rol === 'tecnico' && <Tecnico />}
      {esAdminONegocio(rol) && (
        <>
          <AvisoCriticos />
          <AvisoRespaldo />
          <Negocio />
          {rol === 'dueno' && <PanelNegocioContenido enInicio />}
          <ResumenAyer />
        </>
      )}
    </div>
  )
}
