import { describe, expect, it, vi } from 'vitest'
import { leerPeticion, manejar, type ClienteAuth, type ClienteServicio } from './logica'

const DISP = 'a'.repeat(64)
const USR = '00000000-0000-4000-a246-000000000002'

function dobles(veredicto: unknown, opciones: { hash?: string | null; sesion?: boolean } = {}) {
  const rpc = vi.fn((nombre: string) =>
    Promise.resolve({
      data: nombre === 'usuarios_cambio_rapido' ? [{ id: USR, nombre: 'Ana' }] : veredicto,
      error: null,
    }),
  )
  const generateLink = vi.fn(() =>
    Promise.resolve({
      data: opciones.hash === null ? null : { properties: { hashed_token: opciones.hash ?? 'h' } },
      error: null,
    }),
  )
  const verifyOtp = vi.fn(() =>
    Promise.resolve({
      data: {
        session: opciones.sesion === false ? null : { access_token: 'AT', refresh_token: 'RT' },
      },
      error: null,
    }),
  )
  const vars: Record<string, string> = {
    SUPABASE_URL: 'http://kong:8000',
    SUPABASE_ANON_KEY: 'anon',
    SUPABASE_SERVICE_ROLE_KEY: 'service',
  }
  return {
    rpc,
    generateLink,
    verifyOtp,
    entorno: {
      variable: (n: string) => vars[n],
      crearClienteServicio: () =>
        ({ rpc, auth: { admin: { generateLink } } }) as unknown as ClienteServicio,
      crearClienteAuth: () => ({ auth: { verifyOtp } }) as unknown as ClienteAuth,
    },
  }
}

const post = (cuerpo: unknown) =>
  new Request('http://localhost/functions/v1/cambiar-usuario', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(cuerpo),
  })
const entrar = { accion: 'entrar', dispositivo: DISP, usuario_id: USR, pin: '4826' }

describe('leerPeticion', () => {
  it('acepta listar y entrar', () => {
    expect(leerPeticion({ accion: 'listar', dispositivo: DISP })).toEqual({
      accion: 'listar',
      dispositivo: DISP,
    })
    expect(leerPeticion(entrar)).toEqual({
      accion: 'entrar',
      dispositivo: DISP,
      usuarioId: USR,
      pin: '4826',
    })
  })
  it('rechaza dispositivo, usuario o acción inválidos', () => {
    expect(leerPeticion({ accion: 'listar', dispositivo: 'x' })).toBeNull()
    expect(leerPeticion({ ...entrar, usuario_id: 'no-uuid' })).toBeNull()
    expect(leerPeticion({ ...entrar, accion: 'otra' })).toBeNull()
    expect(leerPeticion(null)).toBeNull()
    expect(leerPeticion([])).toBeNull()
  })
  it('un PIN que no es texto pasa como vacío (la base lo cuenta como fallo)', () => {
    expect(leerPeticion({ ...entrar, pin: 1234 })).toMatchObject({ pin: '' })
  })
})

describe('manejar', () => {
  it('lista los usuarios del navegador', async () => {
    const d = dobles(null)
    const r = await manejar(post({ accion: 'listar', dispositivo: DISP }), d.entorno)
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ estado: 'OK', usuarios: [{ id: USR, nombre: 'Ana' }] })
    expect(d.rpc).toHaveBeenCalledWith('usuarios_cambio_rapido', { p_dispositivo: DISP })
  })

  it('PIN correcto: emite la sesión y no devuelve el correo', async () => {
    const d = dobles({ estado: 'OK', correo: 'ana@ejemplo.test' })
    const r = await manejar(post(entrar), d.entorno)
    const cuerpo = await r.json()
    expect(cuerpo).toEqual({ estado: 'OK', sesion: { access_token: 'AT', refresh_token: 'RT' } })
    expect(JSON.stringify(cuerpo)).not.toContain('ana@')
    expect(d.generateLink).toHaveBeenCalledWith({ type: 'magiclink', email: 'ana@ejemplo.test' })
    expect(d.verifyOtp).toHaveBeenCalledWith({ type: 'magiclink', token_hash: 'h' })
  })

  it.each([
    [
      { estado: 'PIN_INCORRECTO', intentos_restantes: 3, correo: 'x@y.z' },
      { estado: 'PIN_INCORRECTO', intentos_restantes: 3 },
    ],
    [{ estado: 'BLOQUEADO' }, { estado: 'BLOQUEADO' }],
    [{ estado: 'SIN_PIN' }, { estado: 'SIN_PIN' }],
    [{ estado: 'NO_DISPONIBLE' }, { estado: 'NO_DISPONIBLE' }],
  ])('PIN que no sirve (%j): no emite sesión', async (veredicto, esperado) => {
    const d = dobles(veredicto)
    const r = await manejar(post(entrar), d.entorno)
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual(esperado)
    expect(d.generateLink).not.toHaveBeenCalled()
    expect(d.verifyOtp).not.toHaveBeenCalled()
  })

  it('502 si no se puede emitir la sesión', async () => {
    const sinEnlace = dobles({ estado: 'OK', correo: 'a@b.c' }, { hash: null })
    expect((await manejar(post(entrar), sinEnlace.entorno)).status).toBe(502)
    const sinSesion = dobles({ estado: 'OK', correo: 'a@b.c' }, { sesion: false })
    expect((await manejar(post(entrar), sinSesion.entorno)).status).toBe(502)
  })

  it('400, 405 y 500 de configuración', async () => {
    const d = dobles(null)
    expect((await manejar(post({ accion: 'listar' }), d.entorno)).status).toBe(400)
    expect((await manejar(new Request('http://x/', { method: 'GET' }), d.entorno)).status).toBe(405)
    expect((await manejar(post(entrar), { ...d.entorno, variable: () => undefined })).status).toBe(
      500,
    )
  })
})
