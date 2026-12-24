import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { Lock } from 'lucide-react'
import { Aviso, AvisoReintentar } from '@/components/ui/aviso'
import { Button } from '@/components/ui/button'
import { Campo } from '@/components/ui/campo'
import { EstadoCarga } from '@/components/ui/estado-carga'
import { Input } from '@/components/ui/input'
import { mensajeDeError } from '@/lib/errores'
import { useAuth } from './auth-context'
import { bloquearSesion, entrarConPin, listarUsuarios, type UsuarioTarjeta } from './cambioUsuario'
import { ETIQUETA_ROL, esRol } from './permisos'

const MENSAJE_CONTRASENA = 'Use su correo y contraseña para entrar.'

/** Pantalla de bloqueo: tarjetas de quienes ya entraron con contraseña en este navegador (12 h). */
export function BloqueoPage() {
  const { cargando, perfil } = useAuth()
  const bloqueando = (useLocation().state as { bloqueando?: boolean } | null)?.bloqueando === true
  const [usuarios, setUsuarios] = useState<UsuarioTarjeta[] | null>(null)
  const [elegido, setElegido] = useState<UsuarioTarjeta | null>(null)
  const [pin, setPin] = useState('')
  const [aviso, setAviso] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [errorCarga, setErrorCarga] = useState('')
  const [version, setVersion] = useState(0)
  const campoPin = useRef<HTMLInputElement>(null)

  // El botón estuvo deshabilitado y perdió el foco: vuelve al PIN para intentarlo otra vez.
  useEffect(() => {
    if (aviso && !enviando) campoPin.current?.focus()
  }, [aviso, enviando])

  useEffect(() => {
    let vigente = true
    listarUsuarios()
      .then((u) => {
        if (!vigente) return
        setUsuarios(u)
        setErrorCarga('')
      })
      .catch((e) => vigente && setErrorCarga(mensajeDeError(e)))
    return () => {
      vigente = false
    }
  }, [version])

  // Llegó desde el botón de la barra con la sesión viva: se cierra aquí, ya con esta pantalla
  // montada y una sola vez (la sesión que entra después con PIN no se vuelve a cerrar).
  const cerrada = useRef(false)
  const [entro, setEntro] = useState(false)
  useEffect(() => {
    if (!bloqueando || cargando || !perfil || cerrada.current) return
    cerrada.current = true
    void bloquearSesion().catch(() => undefined)
  }, [bloqueando, cargando, perfil])

  // Con sesión se vuelve a Inicio, salvo mientras se cierra la que se está bloqueando.
  if (!cargando && perfil && (!bloqueando || entro)) return <Navigate to="/" replace />

  async function enviar(e: FormEvent) {
    e.preventDefault()
    if (!elegido) return
    setAviso('')
    setEnviando(true)
    try {
      const r = await entrarConPin(elegido.id, pin)
      setPin('')
      if (r.estado === 'OK') {
        setEntro(true)
      } else if (r.estado === 'PIN_INCORRECTO') {
        setAviso(
          `PIN incorrecto. Le quedan ${r.intentos_restantes} intento${r.intentos_restantes === 1 ? '' : 's'}.`,
        )
      } else if (r.estado === 'BLOQUEADO') {
        setAviso(`PIN bloqueado por intentos fallidos. ${MENSAJE_CONTRASENA}`)
      } else {
        setAviso(`No hay un PIN disponible para este usuario en este equipo. ${MENSAJE_CONTRASENA}`)
      }
    } catch (err) {
      setAviso(mensajeDeError(err))
    } finally {
      setEnviando(false)
    }
  }

  function elegir(u: UsuarioTarjeta) {
    setElegido(u)
    setPin('')
    setAviso(u.bloqueado ? `El PIN de ${u.nombre} está bloqueado. ${MENSAJE_CONTRASENA}` : '')
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-gradient-to-br from-primary/15 via-background to-marca/15 p-4">
      <div className="w-full max-w-md animate-in overflow-hidden rounded-lg border bg-surface shadow-md duration-panel ease-entrada fade-in-0 slide-in-from-bottom-2 motion-reduce:animate-none">
        <div aria-hidden className="h-1.5 bg-marca" />
        <div className="space-y-4 p-6">
          <div className="flex items-center gap-2">
            <Lock aria-hidden className="size-4 text-marca" />
            <h1 className="text-xl font-semibold">Sesión bloqueada</h1>
          </div>
          {errorCarga && (
            <AvisoReintentar alReintentar={() => setVersion((v) => v + 1)}>
              {errorCarga}
            </AvisoReintentar>
          )}
          {usuarios === null ? (
            !errorCarga && <EstadoCarga forma="ficha" filas={2} />
          ) : usuarios.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nadie ha iniciado sesión con contraseña en este equipo en las últimas 12 horas.
            </p>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">Elija quién va a trabajar.</p>
              <ul className="grid grid-cols-2 gap-2">
                {usuarios.map((u) => (
                  <li key={u.id}>
                    <button
                      type="button"
                      onClick={() => elegir(u)}
                      aria-pressed={elegido?.id === u.id}
                      className="w-full rounded-md border p-3 text-left transition-colors duration-rapido ease-estandar hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none aria-pressed:border-primary aria-pressed:bg-primary/10"
                    >
                      <span className="block truncate text-sm font-medium">{u.nombre}</span>
                      <span className="block text-xs text-muted-foreground">
                        {esRol(u.rol) ? ETIQUETA_ROL[u.rol] : u.rol}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {elegido && !elegido.bloqueado && elegido.pin_definido && (
            <form onSubmit={(e) => void enviar(e)} className="space-y-2">
              <Campo etiqueta={`PIN de ${elegido.nombre}`}>
                {(c) => (
                  <Input
                    {...c}
                    ref={campoPin}
                    type="password"
                    inputMode="numeric"
                    autoComplete="off"
                    pattern="[0-9]{4,6}"
                    minLength={4}
                    maxLength={6}
                    required
                    autoFocus
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                  />
                )}
              </Campo>
              <Button type="submit" cargando={enviando} className="w-full">
                {enviando ? 'Verificando…' : 'Entrar'}
              </Button>
            </form>
          )}
          {elegido && !elegido.bloqueado && !elegido.pin_definido && (
            <Aviso tipo="atencion" role="alert">
              {elegido.nombre} no tiene PIN definido. {MENSAJE_CONTRASENA}
            </Aviso>
          )}
          {aviso && <Aviso tipo="error">{aviso}</Aviso>}
          <p className="text-center text-sm">
            <Link to="/login" className="text-primary underline-offset-4 hover:underline">
              Entrar con correo y contraseña
            </Link>
          </p>
        </div>
      </div>
    </main>
  )
}
