// Tests de la lógica de `admin-usuarios` con un cliente de Supabase simulado.
import { manejar, textoOpcional, validarPerfil, type ClienteAdmin } from './logica.ts'

type Res = { data: unknown; error: { code?: string; message?: string } | null }

/** Cliente falso: registra las escrituras y responde lo configurado. */
function clienteFalso(
  opciones: {
    perfilLlamante?: Record<string, unknown> | null
    errorInsert?: Res['error']
    errorUpdate?: Res['error'] & { hint?: string }
    errorBorrar?: Res['error']
    errorBan?: Res['error']
    /** Perfil de la cuenta sobre la que se actúa. */
    objetivo?: Record<string, unknown> | null
    errorRpc?: Res['error']
    errorAviso?: Res['error']
    errorLlamante?: Res['error']
    correoEnUso?: boolean
    /** Segundo `update` (la reversión de `activo`): error, sin fila o excepción. */
    reversion?: { error: Res['error'] } | 'sin-fila' | 'lanza'
  } = {},
) {
  const inserts: Record<string, unknown>[] = []
  const updates: Record<string, unknown>[] = []
  const borrados: string[] = []
  const cambiosAuth: Record<string, unknown>[] = []
  const rpcs: string[] = []
  const auditorias: { argumentos: unknown; cabeceras: Record<string, string> | undefined }[] = []
  const retiradas: { argumentos: unknown; cabeceras: Record<string, string> | undefined }[] = []
  /** Cabeceras del cliente usado en cada escritura a una tabla. */
  const escrituras: { tabla: string; cabeceras: Record<string, string> | undefined }[] = []
  let cabecerasActuales: Record<string, string> | undefined

  function consulta(tabla: string) {
    const cabeceras = cabecerasActuales
    let resultado: Res = { data: null, error: null }
    // Tras insert/update, maybeSingle devuelve lo escrito (no el perfil del llamante).
    let escribio = false
    let filtroId: unknown
    const q = {
      select: () => q,
      eq: (_columna: string, valor: unknown) => {
        filtroId = valor
        return q
      },
      insert: (fila: Record<string, unknown>) => {
        inserts.push(fila)
        escrituras.push({ tabla, cabeceras })
        escribio = true
        resultado = { data: null, error: opciones.errorInsert ?? null }
        return q
      },
      update: (cambios: Record<string, unknown>) => {
        updates.push(cambios)
        escrituras.push({ tabla, cabeceras })
        escribio = true
        resultado = { data: { id: 'u2' }, error: opciones.errorUpdate ?? null }
        const r = opciones.reversion
        if (updates.length > 1 && r) {
          if (r === 'lanza') throw new Error('red caída')
          resultado =
            r === 'sin-fila' ? { data: null, error: null } : { data: null, error: r.error }
        }
        return q
      },
      maybeSingle: () =>
        Promise.resolve(
          escribio || resultado.data || tabla !== 'perfil_usuario'
            ? resultado
            : {
                data:
                  filtroId !== 'admin1'
                    ? opciones.objetivo === undefined
                      ? { nombre: 'Previo', rol: 'recepcion', area: null }
                      : opciones.objetivo
                    : opciones.perfilLlamante === undefined
                      ? { rol: 'admin', activo: true }
                      : opciones.perfilLlamante,
                error: (filtroId === 'admin1' && opciones.errorLlamante) || null,
              },
        ),
      then: (ok: (r: Res) => unknown, mal?: (e: unknown) => unknown) =>
        Promise.resolve(resultado).then(ok, mal),
    }
    return q
  }

  const base = {
    auth: {
      getUser: () => Promise.resolve({ data: { user: { id: 'admin1' } }, error: null }),
      admin: {
        createUser: () => Promise.resolve({ data: { user: { id: 'nuevo1' } }, error: null }),
        deleteUser: (id: string) => {
          borrados.push(id)
          return Promise.resolve({ data: null, error: opciones.errorBorrar ?? null })
        },
        updateUserById: (_id: string, datos: Record<string, unknown>) => {
          cambiosAuth.push(datos)
          return Promise.resolve({ data: null, error: opciones.errorBan ?? null })
        },
      },
    },
  }
  const rpc = (cabeceras: Record<string, string> | undefined) => {
    return (funcion: string, argumentos: unknown) => {
      rpcs.push(funcion)
      if (funcion === 'anunciar_cambio_acceso') {
        auditorias.push({ argumentos, cabeceras })
        return Promise.resolve({ data: null, error: opciones.errorAviso ?? null })
      }
      if (funcion === 'retirar_anuncio_cambio_acceso') {
        retiradas.push({ argumentos, cabeceras })
        return Promise.resolve({ data: null, error: null })
      }
      const data = funcion === 'correo_en_uso' && !!opciones.correoEnUso
      return Promise.resolve({ data, error: opciones.errorRpc ?? null })
    }
  }
  /** Equivale a `Entorno.crearCliente`: cada cliente recuerda sus cabeceras. */
  const crear = (cabeceras?: Record<string, string>) =>
    ({
      ...base,
      rpc: rpc(cabeceras),
      from: (tabla: string) => {
        cabecerasActuales = cabeceras
        return consulta(tabla)
      },
    }) as unknown as ClienteAdmin

  return { crear, inserts, updates, borrados, escrituras, cambiosAuth, rpcs, auditorias, retiradas }
}

const VARIABLES: Record<string, string> = {
  SUPABASE_URL: 'http://localhost:54321',
  SUPABASE_SERVICE_ROLE_KEY: 'clave-ficticia',
}

/** JWT de mentira (la firma la valida `getUser`, simulado) con el `amr` dado. */
function token(amr?: unknown): string {
  const carga = btoa(JSON.stringify({ sub: 'admin1', amr }))
  return `x.${carga}.y`
}
const CON_CONTRASENA = token([{ method: 'password', timestamp: 1 }])

async function llamar(
  crear: (cabeceras?: Record<string, string>) => ClienteAdmin,
  body: BodyInit,
  jwt = CON_CONTRASENA,
) {
  const req = new Request('http://localhost/functions/v1/admin-usuarios', {
    method: 'POST',
    headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
    body,
  })
  const res = await manejar(req, {
    variable: (n) => VARIABLES[n],
    crearCliente: (_url, _clave, cabeceras) => crear(cabeceras),
  })
  return { estado: res.status, cuerpo: (await res.json()) as { message?: string; hint?: string } }
}

const TECNICO = { nombre: 'Ana Pérez', rol: 'tecnico', registro_profesional: '' }

describe('admin-usuarios: body inválido', () => {
  it.each([['{no es json'], [''], ['null'], ['[1,2]'], ['"texto"']])(
    'responde 400 en español con el body %j',
    async (body) => {
      const { crear } = clienteFalso()
      const { estado, cuerpo } = await llamar(crear, body)
      expect(estado).toBe(400)
      expect(cuerpo).toEqual({
        message: 'La solicitud no tiene un formato válido. Recargue la página e intente de nuevo.',
        hint: 'DATO_INVALIDO',
      })
    },
  )

  it('no revela nada a quien no es admin aunque el body sea inválido (403 primero)', async () => {
    const { crear } = clienteFalso({ perfilLlamante: { rol: 'recepcion', activo: true } })
    const { estado, cuerpo } = await llamar(crear, '{no es json')
    expect(estado).toBe(403)
    expect(cuerpo.hint).toBe('PERMISO_DENEGADO')
  })
})

describe('admin-usuarios: normalización de area', () => {
  it.each([
    ['  lab  ', 'lab'],
    ['', null],
    ['   ', null],
    [undefined, null],
    [42, null],
  ])('textoOpcional(%j) → %j', (entrada, esperado) => {
    expect(textoOpcional(entrada)).toBe(esperado)
  })

  it('al crear guarda el area recortada', async () => {
    const { crear, inserts } = clienteFalso()
    const { estado } = await llamar(
      crear,
      JSON.stringify({
        accion: 'crear',
        correo: 'ana@ejemplo.ec',
        clave: 'clave-ficticia',
        ...TECNICO,
        area: '  eco ',
      }),
    )
    expect(estado).toBe(200)
    expect(inserts[0]).toMatchObject({ area: 'eco', registro_profesional: null })
  })

  it('al editar guarda un area vacía como null', async () => {
    const { crear, updates } = clienteFalso()
    const { estado } = await llamar(
      crear,
      JSON.stringify({ accion: 'editar', id: 'u2', nombre: 'Luis', rol: 'recepcion', area: '   ' }),
    )
    expect(estado).toBe(200)
    expect(updates[0]).toMatchObject({ area: null })
  })

  it('un técnico con area solo de espacios es rechazado', () => {
    expect(() => validarPerfil({ ...TECNICO, area: '   ' })).toThrow(
      'El técnico debe tener un área asignada.',
    )
  })
})

describe('admin-usuarios: compensación al fallar el perfil', () => {
  afterEach(() => vi.restoreAllMocks())

  it('borra el usuario de Auth, lo registra con console.error y responde 400', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { crear, borrados } = clienteFalso({
      errorInsert: { code: '23503', message: 'violates foreign key constraint' },
    })
    const { estado, cuerpo } = await llamar(
      crear,
      JSON.stringify({
        accion: 'crear',
        correo: 'ana@ejemplo.ec',
        clave: 'clave-ficticia',
        ...TECNICO,
        area: 'inexistente',
      }),
    )
    expect(estado).toBe(400)
    expect(cuerpo.message).toBe('No se pudo crear el perfil. Verifique el área y el rol.')
    expect(borrados).toEqual(['nuevo1'])
    expect(log).toHaveBeenCalledTimes(1)
    expect(log.mock.calls[0]?.[1]).toMatchObject({
      usuario: 'nuevo1',
      codigo: '23503',
      borrado: true,
    })
    // El log no incluye el correo del usuario.
    expect(JSON.stringify(log.mock.calls)).not.toContain('ana@ejemplo.ec')
  })

  it('registra también si el borrado de Auth falla', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { crear } = clienteFalso({
      errorInsert: { code: '23503', message: 'fk' },
      errorBorrar: { message: 'boom' },
    })
    await llamar(
      crear,
      JSON.stringify({
        accion: 'crear',
        correo: 'ana@ejemplo.ec',
        clave: 'clave-ficticia',
        ...TECNICO,
        area: 'x',
      }),
    )
    expect(log.mock.calls[0]?.[1]).toMatchObject({ borrado: false, errorBorrado: 'boom' })
  })
})

describe('admin-usuarios: actor de auditoría (x-actor-id)', () => {
  afterEach(() => vi.restoreAllMocks())
  const ACTOR = { 'x-actor-id': 'admin1' }

  it('crear escribe el perfil con el cliente que envía x-actor-id del llamante', async () => {
    const { crear, escrituras } = clienteFalso()
    await llamar(
      crear,
      JSON.stringify({
        accion: 'crear',
        correo: 'ana@ejemplo.ec',
        clave: 'clave-ficticia',
        ...TECNICO,
        area: 'eco',
      }),
    )
    expect(escrituras).toEqual([{ tabla: 'perfil_usuario', cabeceras: ACTOR }])
  })

  it.each([
    [{ accion: 'editar', id: 'u2', nombre: 'Luis', rol: 'recepcion' }],
    [{ accion: 'desactivar', id: 'u2' }],
  ])('%j actualiza con x-actor-id', async (body) => {
    const { crear, escrituras } = clienteFalso()
    const { estado } = await llamar(crear, JSON.stringify(body))
    expect(estado).toBe(200)
    expect(escrituras).toEqual([{ tabla: 'perfil_usuario', cabeceras: ACTOR }])
  })

  it('la reversión de activo (falla el ban en Auth) también envía x-actor-id', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { crear, escrituras } = clienteFalso({ errorBan: { message: 'boom' } })
    const { estado } = await llamar(crear, JSON.stringify({ accion: 'desactivar', id: 'u2' }))
    expect(estado).toBe(500)
    expect(escrituras).toEqual([
      { tabla: 'perfil_usuario', cabeceras: ACTOR },
      { tabla: 'perfil_usuario', cabeceras: ACTOR },
    ])
  })
})

describe('admin-usuarios: reversión de activo al fallar el ban en Auth', () => {
  afterEach(() => vi.restoreAllMocks())

  it('revierte activo, lo registra sin datos sensibles y responde 500', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { crear, updates } = clienteFalso({
      errorBan: { code: 'unexpected_failure', message: 'detalle interno ana@ejemplo.ec' },
    })
    const { estado, cuerpo } = await llamar(
      crear,
      JSON.stringify({ accion: 'desactivar', id: 'u2' }),
    )
    expect(estado).toBe(500)
    expect(cuerpo).toEqual({
      message: 'No se pudo actualizar el acceso del usuario. Intente de nuevo.',
      hint: 'DESCONOCIDO',
    })
    expect(updates).toEqual([{ activo: false }, { activo: true }])
    expect(log).toHaveBeenCalledTimes(1)
    expect(log.mock.calls[0]?.[1]).toEqual({
      usuario: 'u2',
      activo: false,
      codigoAuth: 'unexpected_failure',
      revertido: true,
      codigoReversion: null,
    })
    expect(JSON.stringify(log.mock.calls)).not.toContain('ana@ejemplo.ec')
  })

  it.each([
    [
      'devuelve error',
      { error: { code: '42501', message: 'Failing row contains (Ana Pérez)' } },
      '42501',
    ],
    ['no encuentra la fila', 'sin-fila' as const, 'SIN_FILA'],
    ['lanza una excepción', 'lanza' as const, 'EXCEPCION'],
  ])(
    'si la reversión %s: lo registra sin datos y responde un error claro en español',
    async (_caso, reversion, codigo) => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      const { crear } = clienteFalso({ errorBan: { message: 'boom' }, reversion })
      const { estado, cuerpo } = await llamar(
        crear,
        JSON.stringify({ accion: 'desactivar', id: 'u2' }),
      )
      expect(estado).toBe(500)
      expect(cuerpo.hint).toBe('DESCONOCIDO')
      expect(cuerpo.message).toBe(
        'El usuario quedó marcado como inactivo, pero no se pudo bloquear su inicio de sesión. Vuelva a desactivarlo; si persiste, avise al administrador.',
      )
      expect(log).toHaveBeenCalledTimes(1)
      expect(log.mock.calls[0]?.[1]).toMatchObject({
        usuario: 'u2',
        revertido: false,
        codigoReversion: codigo,
      })
      const registrado = JSON.stringify(log.mock.calls)
      expect(registrado).not.toContain('Ana Pérez')
      expect(registrado).not.toContain('boom')
    },
  )

  it('al activar, el mensaje de inconsistencia habla de habilitar el inicio de sesión', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { crear } = clienteFalso({ errorBan: { message: 'boom' }, reversion: 'sin-fila' })
    const { cuerpo } = await llamar(crear, JSON.stringify({ accion: 'activar', id: 'u2' }))
    expect(cuerpo.message).toMatch(
      /^El usuario quedó marcado como activo, pero no se pudo habilitar/,
    )
  })
})

describe('admin-usuarios: el dueño (TITA-285)', () => {
  const DUENO = { rol: 'dueno', activo: true }
  const editar = (extra: Record<string, unknown> = {}) =>
    JSON.stringify({ accion: 'editar', id: 'u2', nombre: 'Rosa', rol: 'recepcion', ...extra })

  it('crea y edita cuentas que no son admin', async () => {
    const f = clienteFalso({ perfilLlamante: DUENO })
    expect((await llamar(f.crear, editar())).estado).toBe(200)
    const nuevo = JSON.stringify({
      accion: 'crear',
      correo: 'n@ejemplo.test',
      clave: 'clave-larga',
      nombre: 'Nuevo',
      rol: 'dueno',
    })
    expect((await llamar(f.crear, nuevo)).estado).toBe(200)
  })

  it.each([
    ['crear un admin', { accion: 'crear', correo: 'n@ejemplo.test', clave: 'clave-larga' }, {}],
    ['ascender a admin', { accion: 'editar', id: 'u2' }, {}],
    [
      'cambiar la contraseña de un admin',
      { accion: 'editar', id: 'u2', rol: 'recepcion', clave: 'clave-larga' },
      { rol: 'admin' },
    ],
    ['desactivar un admin', { accion: 'desactivar', id: 'u2' }, { rol: 'admin' }],
    ['activar un admin', { accion: 'activar', id: 'u2' }, { rol: 'admin' }],
  ])('no puede %s y no toca nada', async (_caso, cuerpo, objetivo) => {
    const f = clienteFalso({
      perfilLlamante: DUENO,
      objetivo: { nombre: 'X', rol: 'recepcion', ...objetivo },
    })
    const r = await llamar(f.crear, JSON.stringify({ nombre: 'X', rol: 'admin', ...cuerpo }))
    expect(r.estado).toBe(403)
    expect(r.cuerpo.hint).toBe('PERMISO_DENEGADO')
    expect([...f.inserts, ...f.updates, ...f.cambiosAuth]).toEqual([])
  })
})

describe('admin-usuarios: correo y contraseña (TITA-285)', () => {
  const editar = (extra: Record<string, unknown>) =>
    JSON.stringify({ accion: 'editar', id: 'u2', nombre: 'Rosa', rol: 'recepcion', ...extra })

  it('sin correo ni contraseña no toca Auth', async () => {
    const f = clienteFalso()
    await llamar(f.crear, editar({ correo: '', clave: '' }))
    expect(f.cambiosAuth).toEqual([])
    expect(f.rpcs).toEqual([])
  })

  it('cambia ambos y cierra las sesiones de la otra persona', async () => {
    const f = clienteFalso()
    const r = await llamar(f.crear, editar({ correo: ' Rosa@Ejemplo.test ', clave: 'clave-larga' }))
    expect(r.estado).toBe(200)
    expect(f.cambiosAuth).toEqual([
      { email: 'rosa@ejemplo.test', email_confirm: true, password: 'clave-larga' },
    ])
    expect(f.rpcs).toEqual(['correo_en_uso', 'anunciar_cambio_acceso', 'revocar_sesiones_usuario'])
  })

  it.each([[{ correo: 'mal' }], [{ clave: 'corta' }]])('valida %j antes de escribir', async (e) => {
    const f = clienteFalso()
    expect((await llamar(f.crear, editar(e))).estado).toBe(400)
    expect(f.updates).toEqual([])
  })

  it('correo repetido: responde 409 sin escribir nada', async () => {
    const f = clienteFalso({ correoEnUso: true })
    const r = await llamar(f.crear, editar({ correo: 'otro@ejemplo.test' }))
    expect(r.estado).toBe(409)
    expect([...f.updates, ...f.cambiosAuth]).toEqual([])
  })

  it('si Auth falla, devuelve el perfil a como estaba', async () => {
    const f = clienteFalso({ errorBan: {} })
    const r = await llamar(f.crear, editar({ clave: 'clave-larga' }))
    expect(r.estado).toBe(400)
    expect(f.updates.at(-1)).toEqual({ nombre: 'Previo', rol: 'recepcion', area: null })
    expect(f.rpcs).toEqual(['anunciar_cambio_acceso', 'retirar_anuncio_cambio_acceso'])
  })
})

describe('admin-usuarios: auditoría y sesión con contraseña (TITA-287, TITA-288)', () => {
  const editar = (extra: Record<string, unknown>, id = 'u2') =>
    JSON.stringify({ accion: 'editar', id, nombre: 'Rosa', rol: 'recepcion', ...extra })

  it.each([
    [{ correo: 'rosa@ejemplo.test' }, true, false],
    [{ clave: 'clave-larga' }, false, true],
    [{ correo: 'rosa@ejemplo.test', clave: 'clave-larga' }, true, true],
  ])(
    'anuncia qué se va a cambiar (%j), con el actor y sin la contraseña',
    async (e, correo, clave) => {
      const f = clienteFalso()
      expect((await llamar(f.crear, editar(e))).estado).toBe(200)
      expect(f.auditorias).toEqual([
        {
          argumentos: { p_id: 'u2', p_correo: correo, p_clave: clave },
          cabeceras: { 'x-actor-id': 'admin1' },
        },
      ])
    },
  )

  it('sin cambio de acceso no anuncia nada', async () => {
    const f = clienteFalso()
    await llamar(f.crear, editar({}))
    expect(f.auditorias).toEqual([])
  })

  it('si no se puede anunciar, no escribe nada', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const f = clienteFalso({ errorAviso: { code: '42501' } })
    const r = await llamar(f.crear, editar({ clave: 'clave-larga' }))
    expect(r.estado).toBe(500)
    expect([...f.updates, ...f.cambiosAuth]).toEqual([])
    expect(JSON.stringify(log.mock.calls)).not.toContain('clave-larga')
    log.mockRestore()
  })

  it.each([
    ['cambio por PIN', token([{ method: 'otp', timestamp: 1 }])],
    ['sin amr', token()],
    ['token ilegible', 'no-es-un-jwt'],
  ])('%s: no cambia correo ni contraseña', async (_caso, jwt) => {
    for (const e of [{ correo: 'rosa@ejemplo.test' }, { clave: 'clave-larga' }]) {
      for (const id of ['u2', 'admin1']) {
        const f = clienteFalso()
        const cuerpo = editar(id === 'admin1' ? { ...e, rol: 'admin' } : e, id)
        const r = await llamar(f.crear, cuerpo, jwt)
        expect(r.estado).toBe(403)
        expect(r.cuerpo.hint).toBe('REQUIERE_CONTRASENA')
        expect([...f.updates, ...f.cambiosAuth, ...f.auditorias]).toEqual([])
      }
    }
  })

  it.each([
    ['cambio por PIN', token([{ method: 'otp', timestamp: 1 }])],
    ['sin amr', token()],
  ])('%s: no crea cuentas', async (_caso, jwt) => {
    const f = clienteFalso()
    const cuerpo = JSON.stringify({
      accion: 'crear',
      correo: 'n@ejemplo.test',
      clave: 'clave-larga',
      nombre: 'Nueva',
      rol: 'recepcion',
    })
    const r = await llamar(f.crear, cuerpo, jwt)
    expect(r.estado).toBe(403)
    expect(r.cuerpo.hint).toBe('REQUIERE_CONTRASENA')
    expect(f.inserts).toEqual([])
  })

  const RETIRADA = [{ argumentos: { p_id: 'u2' }, cabeceras: { 'x-actor-id': 'admin1' } }]

  it('si Auth falla, retira el aviso con el mismo actor', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const f = clienteFalso({ errorBan: {} })
    await llamar(f.crear, editar({ clave: 'clave-larga' }))
    expect(f.retiradas).toEqual(RETIRADA)
    log.mockRestore()
  })

  it.each([
    ['la base rechaza el perfil', { errorUpdate: { hint: 'PERMISO_DENEGADO' } }],
    ['falla el perfil', { errorUpdate: { code: '23514' } }],
  ])('si %s, retira el aviso y no toca Auth', async (_caso, opciones) => {
    const f = clienteFalso(opciones)
    const r = await llamar(f.crear, editar({ clave: 'clave-larga' }))
    expect(r.estado).toBeGreaterThanOrEqual(400)
    expect(f.retiradas).toEqual(RETIRADA)
    expect(f.cambiosAuth).toEqual([])
  })

  it('si el cambio sale bien, no retira nada', async () => {
    const f = clienteFalso()
    await llamar(f.crear, editar({ clave: 'clave-larga' }))
    expect(f.retiradas).toEqual([])
  })

  it.each([
    ['cambio por PIN', token([{ method: 'otp', timestamp: 1 }])],
    ['sin amr', token()],
  ])('%s: no cambia roles ni (des)activa', async (_caso, jwt) => {
    for (const cuerpo of [
      editar({ rol: 'admin' }),
      JSON.stringify({ accion: 'activar', id: 'u2' }),
      JSON.stringify({ accion: 'desactivar', id: 'u2' }),
    ]) {
      const f = clienteFalso()
      const r = await llamar(f.crear, cuerpo, jwt)
      expect(r.estado).toBe(403)
      expect(r.cuerpo.hint).toBe('REQUIERE_CONTRASENA')
      expect([...f.updates, ...f.cambiosAuth]).toEqual([])
    }
  })

  it('con PIN sí edita el resto del perfil', async () => {
    const f = clienteFalso()
    const r = await llamar(f.crear, editar({}), token([{ method: 'otp', timestamp: 1 }]))
    expect(r.estado).toBe(200)
  })
})

describe('admin-usuarios: fallo al leer el perfil del llamante', () => {
  it('responde 500, no «sin permisos», y no escribe', async () => {
    const f = clienteFalso({ perfilLlamante: null, errorLlamante: { code: '42501' } })
    const r = await llamar(f.crear, JSON.stringify({ accion: 'desactivar', id: 'u2' }))
    expect(r.estado).toBe(500)
    expect(r.cuerpo.hint).toBe('DESCONOCIDO')
    expect(f.updates).toEqual([])
  })
})
