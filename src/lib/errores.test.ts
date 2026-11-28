import { ErrorApp, MENSAJES_POR_CODIGO, aErrorApp, mensajeDeError } from './errores'

describe('errores', () => {
  it('muestra el mensaje en español de un error de negocio lanzado en SQL', () => {
    const error = {
      code: 'P0001',
      message: 'La caja ya está cerrada.',
      details: null,
      hint: 'CAJA_CERRADA',
    }
    const app = aErrorApp(error)
    expect(app).toBeInstanceOf(ErrorApp)
    expect(app.codigo).toBe('CAJA_CERRADA')
    expect(app.message).toBe('La caja ya está cerrada.')
    expect(app.causa).toBe(error)
  })

  it('usa el mensaje de app.exigir_rol (42501 + PERMISO_DENEGADO)', () => {
    expect(
      mensajeDeError({
        code: '42501',
        message: 'No tiene permisos para realizar esta operación.',
        hint: 'PERMISO_DENEGADO',
      }),
    ).toBe('No tiene permisos para realizar esta operación.')
  })

  it('no muestra mensajes técnicos de Postgres', () => {
    const msg = mensajeDeError({
      code: '23505',
      message: 'duplicate key value violates unique constraint "area_nombre_unico"',
      details: 'Key (nombre)=(Laboratorio) already exists.',
      hint: null,
    })
    expect(msg).toBe(MENSAJES_POR_CODIGO.DUPLICADO)
    expect(msg).not.toMatch(/duplicate|constraint/)
  })

  it('ignora hints técnicos en inglés', () => {
    const app = aErrorApp({
      code: 'PGRST202',
      message: 'Could not find the function public.x without parameters in the schema cache',
      hint: 'Perhaps you meant to call the function public.y',
    })
    expect(app.codigo).toBe('DESCONOCIDO')
    expect(app.message).toBe(MENSAJES_POR_CODIGO.DESCONOCIDO)
  })

  it('P0001 sin código en hint se trata como desconocido', () => {
    expect(aErrorApp({ code: 'P0001', message: 'something broke', hint: '' }).codigo).toBe(
      'DESCONOCIDO',
    )
  })

  it.each<[unknown, keyof typeof MENSAJES_POR_CODIGO]>([
    [{ code: '42501', message: 'permission denied for table area' }, 'PERMISO_DENEGADO'],
    [{ code: '23503', message: 'fk' }, 'EN_USO'],
    [{ code: '23514', message: 'check' }, 'DATO_INVALIDO'],
    [{ code: '22P02', message: 'invalid input syntax' }, 'DATO_INVALIDO'],
    [{ code: '57014', message: 'canceling statement' }, 'TIEMPO_AGOTADO'],
    [{ code: 'PGRST116', message: 'JSON object requested' }, 'NO_ENCONTRADO'],
    [{ code: 'PGRST303', message: 'JWT expired' }, 'SESION_EXPIRADA'],
    [{ code: '', message: 'TypeError: Failed to fetch' }, 'SIN_CONEXION'],
    [new TypeError('Failed to fetch'), 'SIN_CONEXION'],
    [{ name: 'AuthRetryableFetchError', status: 0, message: 'Load failed' }, 'SIN_CONEXION'],
    [{ name: 'AuthRetryableFetchError', status: 503, message: 'HTTP 503' }, 'SIN_CONEXION'],
    [{ message: 'NetworkError when attempting to fetch resource.' }, 'SIN_CONEXION'],
    [
      { code: 'invalid_credentials', message: 'Invalid login credentials' },
      'CREDENCIALES_INVALIDAS',
    ],
    [{ code: 'user_banned', message: 'User is banned' }, 'CUENTA_DESACTIVADA'],
    [{ status: 401, message: 'Unauthorized' }, 'SESION_EXPIRADA'],
    ['texto suelto', 'DESCONOCIDO'],
    [null, 'DESCONOCIDO'],
  ])('traduce %j a %s', (error, codigo) => {
    const app = aErrorApp(error)
    expect(app.codigo).toBe(codigo)
    expect(app.message).toBe(MENSAJES_POR_CODIGO[codigo])
  })

  it('devuelve el mismo ErrorApp si ya lo es', () => {
    const e = new ErrorApp('NO_ENCONTRADO')
    expect(aErrorApp(e)).toBe(e)
    expect(e.message).toBe(MENSAJES_POR_CODIGO.NO_ENCONTRADO)
  })
})
