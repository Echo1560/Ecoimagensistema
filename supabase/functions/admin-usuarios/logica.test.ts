// Tests de la lógica de `admin-usuarios` con un cliente de Supabase simulado.
import { manejar, textoOpcional, validarPerfil, type ClienteAdmin } from './logica.ts'

type Res = { data: unknown; error: { code?: string; message?: string } | null }

/** Cliente falso: registra las escrituras y responde lo configurado. */
function clienteFalso(
  opciones: {
    perfilLlamante?: Record<string, unknown> | null
    errorInsert?: Res['error']
    errorBorrar?: Res['error']
  } = {},
) {
  const inserts: Record<string, unknown>[] = []
  const updates: Record<string, unknown>[] = []
  const borrados: string[] = []

  function consulta(tabla: string) {
    let resultado: Res = { data: null, error: null }
    const q = {
      select: () => q,
      eq: () => q,
      insert: (fila: Record<string, unknown>) => {
        inserts.push(fila)
        resultado = { data: null, error: opciones.errorInsert ?? null }
        return q
      },
      update: (cambios: Record<string, unknown>) => {
        updates.push(cambios)
        resultado = { data: { id: 'u2' }, error: null }
        return q
      },
      maybeSingle: () =>
        Promise.resolve(
          resultado.data || tabla !== 'perfil_usuario'
            ? resultado
            : {
                data:
                  opciones.perfilLlamante === undefined
                    ? { rol: 'admin', activo: true }
                    : opciones.perfilLlamante,
                error: null,
              },
        ),
      then: (ok: (r: Res) => unknown, mal?: (e: unknown) => unknown) =>
        Promise.resolve(resultado).then(ok, mal),
    }
    return q
  }

  const cliente = {
    from: consulta,
    auth: {
      getUser: () => Promise.resolve({ data: { user: { id: 'admin1' } }, error: null }),
      admin: {
        createUser: () => Promise.resolve({ data: { user: { id: 'nuevo1' } }, error: null }),
        deleteUser: (id: string) => {
          borrados.push(id)
          return Promise.resolve({ data: null, error: opciones.errorBorrar ?? null })
        },
        updateUserById: () => Promise.resolve({ data: null, error: null }),
      },
    },
  } as unknown as ClienteAdmin

  return { cliente, inserts, updates, borrados }
}

const VARIABLES: Record<string, string> = {
  SUPABASE_URL: 'http://localhost:54321',
  SUPABASE_SERVICE_ROLE_KEY: 'clave-ficticia',
}

async function llamar(cliente: ClienteAdmin, body: BodyInit) {
  const req = new Request('http://localhost/functions/v1/admin-usuarios', {
    method: 'POST',
    headers: { Authorization: 'Bearer token-ficticio', 'Content-Type': 'application/json' },
    body,
  })
  const res = await manejar(req, {
    variable: (n) => VARIABLES[n],
    crearCliente: () => cliente,
  })
  return { estado: res.status, cuerpo: (await res.json()) as { message?: string; hint?: string } }
}

const TECNICO = { nombre: 'Ana Pérez', rol: 'tecnico', registro_profesional: '' }

describe('admin-usuarios: body inválido', () => {
  it.each([['{no es json'], [''], ['null'], ['[1,2]'], ['"texto"']])(
    'responde 400 en español con el body %j',
    async (body) => {
      const { cliente } = clienteFalso()
      const { estado, cuerpo } = await llamar(cliente, body)
      expect(estado).toBe(400)
      expect(cuerpo).toEqual({
        message: 'La solicitud no tiene un formato válido. Recargue la página e intente de nuevo.',
        hint: 'DATO_INVALIDO',
      })
    },
  )

  it('no revela nada a quien no es admin aunque el body sea inválido (403 primero)', async () => {
    const { cliente } = clienteFalso({ perfilLlamante: { rol: 'recepcion', activo: true } })
    const { estado, cuerpo } = await llamar(cliente, '{no es json')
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
    const { cliente, inserts } = clienteFalso()
    const { estado } = await llamar(
      cliente,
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
    const { cliente, updates } = clienteFalso()
    const { estado } = await llamar(
      cliente,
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
    const { cliente, borrados } = clienteFalso({
      errorInsert: { code: '23503', message: 'violates foreign key constraint' },
    })
    const { estado, cuerpo } = await llamar(
      cliente,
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
    const { cliente } = clienteFalso({
      errorInsert: { code: '23503', message: 'fk' },
      errorBorrar: { message: 'boom' },
    })
    await llamar(
      cliente,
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
