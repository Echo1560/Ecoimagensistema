import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { ErrorApp, aErrorApp } from '@/lib/errores'
import { clienteSupabase, resolver } from '@/lib/supabase'
import { AuthContext, type EstadoAuth } from './auth-context'
import { olvidarDispositivo, registrarDispositivo } from './cambioUsuario'
import type { Perfil } from './permisos'

async function cargarPerfil(id: string): Promise<Perfil | null> {
  return resolver(clienteSupabase().from('perfil_usuario').select('*').eq('id', id).maybeSingle())
}

export function AuthProvider({ children }: { children: ReactNode }) {
  // Id del usuario con sesión (undefined = aún no se sabe). El perfil se carga en
  // un efecto aparte: no se llama a Supabase dentro de onAuthStateChange (bloqueos).
  const [usuarioId, setUsuarioId] = useState<string | null | undefined>(undefined)
  const [cargado, setCargado] = useState<{ id: string; perfil: Perfil | null } | null>(null)

  useEffect(() => {
    let cancelado = false
    let cancelar = () => {}
    Promise.resolve()
      .then(() => {
        const cliente = clienteSupabase()
        const { data } = cliente.auth.onAuthStateChange((_evento, sesion) => {
          if (!cancelado) setUsuarioId(sesion?.user.id ?? null)
        })
        cancelar = () => data.subscription.unsubscribe()
        return cliente.auth.getSession()
      })
      .then(({ data }) => {
        if (!cancelado) setUsuarioId(data.session?.user.id ?? null)
      })
      .catch(() => {
        if (!cancelado) setUsuarioId(null)
      })
    return () => {
      cancelado = true
      cancelar()
    }
  }, [])

  useEffect(() => {
    if (!usuarioId) return
    let vigente = true
    cargarPerfil(usuarioId)
      .then(async (p) => {
        if (!vigente) return
        if (p && !p.activo) {
          // Desactivado: no puede usar el sistema.
          await clienteSupabase().auth.signOut()
          return
        }
        setCargado({ id: usuarioId, perfil: p })
      })
      .catch(() => {
        if (vigente) setCargado({ id: usuarioId, perfil: null })
      })
    return () => {
      vigente = false
    }
  }, [usuarioId])

  const sesionVigente = !!usuarioId && cargado?.id === usuarioId
  const cargando = usuarioId === undefined || (!!usuarioId && !sesionVigente)
  const perfil = sesionVigente ? cargado.perfil : null

  const iniciarSesion = useCallback(async (correo: string, clave: string) => {
    let resultado
    try {
      resultado = await clienteSupabase().auth.signInWithPassword({
        email: correo.trim(),
        password: clave,
      })
    } catch (e) {
      throw aErrorApp(e)
    }
    if (resultado.error) throw aErrorApp(resultado.error)
    let p: Perfil | null
    try {
      p = await cargarPerfil(resultado.data.user.id)
    } catch (e) {
      // Sin perfil no hay sesión usable. Un corte de red aquí no es "cuenta desactivada".
      await clienteSupabase()
        .auth.signOut({ scope: 'local' })
        .catch(() => {})
      const error = aErrorApp(e)
      if (error.codigo === 'SIN_CONEXION') throw error
      p = null
    }
    if (!p || !p.activo) {
      await clienteSupabase().auth.signOut()
      throw new ErrorApp('CUENTA_DESACTIVADA')
    }
    // Registra este navegador para el cambio rápido con PIN (si falla, el ingreso sigue valiendo).
    await registrarDispositivo()
    setCargado({ id: resultado.data.user.id, perfil: p })
  }, [])

  const cerrarSesion = useCallback(async () => {
    await olvidarDispositivo()
    await clienteSupabase().auth.signOut({ scope: 'local' })
  }, [])

  const valor = useMemo<EstadoAuth>(
    () => ({ cargando, perfil, iniciarSesion, cerrarSesion }),
    [cargando, perfil, iniciarSesion, cerrarSesion],
  )
  return <AuthContext.Provider value={valor}>{children}</AuthContext.Provider>
}
