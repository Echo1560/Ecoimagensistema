import { describe, expect, it, vi } from 'vitest'
import {
  armarCorreo,
  urlResultados,
  elegirProveedor,
  escaparHtml,
  fechaLegible,
  iguales,
  leerSolicitud,
  manejar,
  proveedorResend,
  validarRemitente,
  CORREO_NO_CONFIGURADO,
  type Fetch,
  type Solicitud,
} from './logica'

const SECRETO = 'n'.repeat(40)

const TURNO = {
  id: 7,
  tipo: 'TURNO',
  destinatario: 'ana.prueba@ejemplo.test',
  datos: {
    paciente: 'Ana Prueba Ficticia',
    orden: 'ORD-000123',
    fecha: '2026-12-14',
    turnos: [
      { codigo: 'LAB-004', area: 'Laboratorio', servicios: ['Biometría hemática', 'Glucosa'] },
      { codigo: 'ECO-002', area: 'Ecografía', servicios: ['Ecografía abdominal'] },
    ],
    servicio: null,
    area: null,
  },
}

const RESULTADO = {
  id: 8,
  tipo: 'RESULTADO',
  destinatario: 'ana.prueba@ejemplo.test',
  datos: {
    paciente: 'Ana Prueba Ficticia',
    orden: 'ORD-000123',
    fecha: '2026-12-14',
    turnos: null,
    servicio: 'Glucosa',
    area: 'Laboratorio',
  },
}

function respuesta(estado: number, cuerpo: unknown = {}) {
  return new Response(JSON.stringify(cuerpo), {
    status: estado,
    headers: { 'Content-Type': 'application/json' },
  })
}

function entorno(fetch: Fetch, extra: Record<string, string | undefined> = {}) {
  const variables: Record<string, string | undefined> = {
    NOTIFICACIONES_SECRETO: SECRETO,
    CORREO_PROVEEDOR: 'resend',
    CORREO_API_KEY: 're_prueba',
    CORREO_REMITENTE: 'Ecoimagen Rocafuerte <notificaciones@ejemplo.test>',
    ...extra,
  }
  return { variable: (n: string) => variables[n], fetch }
}

function peticion(cuerpo: unknown, cabeceras: Record<string, string> = {}, metodo = 'POST') {
  return new Request('http://localhost/functions/v1/enviar-notificaciones', {
    method: metodo,
    headers: { 'Content-Type': 'application/json', ...cabeceras },
    body: metodo === 'POST' ? JSON.stringify(cuerpo) : undefined,
  })
}

const conSecreto = { 'x-notificaciones-secreto': SECRETO }

describe('leerSolicitud', () => {
  it('acepta un TURNO y un RESULTADO bien formados', () => {
    expect(leerSolicitud(TURNO)?.datos.turnos).toHaveLength(2)
    expect(leerSolicitud(RESULTADO)?.datos.servicio).toBe('Glucosa')
  })

  it.each([
    ['sin id', { ...TURNO, id: undefined }],
    ['id no entero', { ...TURNO, id: 1.5 }],
    ['tipo desconocido', { ...TURNO, tipo: 'OTRO' }],
    ['correo inválido', { ...TURNO, destinatario: 'no-es-correo' }],
    ['fecha inválida', { ...TURNO, datos: { ...TURNO.datos, fecha: '14/12/2026' } }],
    ['TURNO sin turnos', { ...TURNO, datos: { ...TURNO.datos, turnos: null } }],
    ['RESULTADO sin servicio', { ...RESULTADO, datos: { ...RESULTADO.datos, servicio: null } }],
    ['nulo', null],
  ])('rechaza %s', (_n, cuerpo) => {
    expect(leerSolicitud(cuerpo)).toBeNull()
  })

  it('quita saltos de línea (sin inyección de cabeceras en el asunto)', () => {
    const s = leerSolicitud({
      ...TURNO,
      datos: { ...TURNO.datos, paciente: 'Ana\r\nBcc: otro@ejemplo.test' },
    })
    expect(s?.datos.paciente).toBe('Ana Bcc: otro@ejemplo.test')
  })
})

describe('armarCorreo', () => {
  it('TURNO: asunto, turnos y servicios en español', () => {
    const c = armarCorreo(leerSolicitud(TURNO) as Solicitud)
    expect(c.para).toBe('ana.prueba@ejemplo.test')
    expect(c.asunto).toBe('Ecoimagen Rocafuerte: confirmación de su orden ORD-000123')
    expect(c.texto).toContain('Registramos su orden ORD-000123 del 14/12/2026.')
    expect(c.texto).toContain('- LAB-004 (Laboratorio): Biometría hemática, Glucosa')
    expect(c.texto).toContain('- ECO-002 (Ecografía): Ecografía abdominal')
    expect(c.html).toContain('<strong>LAB-004</strong>')
    expect(c.clave).toBe('notificacion-7')
  })

  it('RESULTADO: avisa sin incluir valores clínicos', () => {
    const c = armarCorreo(leerSolicitud(RESULTADO) as Solicitud)
    expect(c.asunto).toBe('Ecoimagen Rocafuerte: sus resultados están listos')
    expect(c.texto).toContain(
      'Su resultado de Glucosa (Laboratorio) de la orden ORD-000123 ya está listo.',
    )
    expect(c.clave).toBe('notificacion-8')
  })

  it('RESULTADO con enlace y RESULTADOS_URL: lleva el enlace (token en el #) y su vencimiento', () => {
    const token = 'b'.repeat(64)
    const s = leerSolicitud({
      ...RESULTADO,
      enlace: { token, expira_at: '2026-12-21T15:00:00+00:00' },
    }) as Solicitud
    const c = armarCorreo(s, 'https://usuario.github.io/Ecoimagensistema/')
    const url = `https://usuario.github.io/Ecoimagensistema/#/r/${token}`
    expect(c.texto).toContain(`Puede verlo y descargarlo aquí: ${url}`)
    expect(c.texto).toContain('El enlace vence el 21/12/2026.')
    expect(c.html).toContain(`<a href="${url}">`)
    expect(c.clave).toBe('notificacion-8')
  })

  it('RESULTADO sin RESULTADOS_URL o con enlace inválido: sale sin enlace', () => {
    const conEnlace = leerSolicitud({
      ...RESULTADO,
      enlace: { token: 'c'.repeat(64), expira_at: '2026-12-21T15:00:00Z' },
    }) as Solicitud
    expect(armarCorreo(conEnlace).texto).toContain('Puede retirarlo en el centro')
    expect(armarCorreo(conEnlace).texto).not.toContain('#/r/')
    expect(armarCorreo(conEnlace, 'javascript:alert(1)').texto).not.toContain('#/r/')
    const malo = leerSolicitud({ ...RESULTADO, enlace: { token: 'x', expira_at: 'y' } })
    expect(malo?.enlace).toBeNull()
  })

  it('urlResultados quita query y fragmento de la base', () => {
    expect(urlResultados('http://192.168.1.10:8080/?a=1#/x', 'd'.repeat(64))).toBe(
      `http://192.168.1.10:8080/#/r/${'d'.repeat(64)}`,
    )
    expect(urlResultados('  ', 'd'.repeat(64))).toBeNull()
  })

  it('escapa el HTML de los datos', () => {
    const s = leerSolicitud({
      ...RESULTADO,
      datos: { ...RESULTADO.datos, paciente: '<script>x</script>' },
    }) as Solicitud
    const c = armarCorreo(s)
    expect(c.html).not.toContain('<script>')
    expect(c.html).toContain('&lt;script&gt;')
  })
})

describe('proveedorResend', () => {
  const correo = armarCorreo(leerSolicitud(TURNO) as Solicitud)

  it('envía con la clave de idempotencia de la notificación', async () => {
    const fetch = vi.fn<Fetch>(() => Promise.resolve(respuesta(200, { id: 'abc' })))
    const r = await proveedorResend('re_x', 'Centro <a@ejemplo.test>', fetch).enviar(correo)
    expect(r).toEqual({ tipo: 'enviado', idProveedor: 'abc' })
    const [url, init] = fetch.mock.calls[0]
    expect(url).toBe('https://api.resend.com/emails')
    const cabeceras = init.headers as Record<string, string>
    expect(cabeceras['Idempotency-Key']).toBe('notificacion-7')
    expect(cabeceras.Authorization).toBe('Bearer re_x')
    expect(JSON.parse(init.body as string)).toMatchObject({
      from: 'Centro <a@ejemplo.test>',
      to: ['ana.prueba@ejemplo.test'],
      subject: correo.asunto,
    })
  })

  it('sin conexión es transitorio', async () => {
    const fetch = vi.fn<Fetch>(() => Promise.reject(new TypeError('fetch failed')))
    const r = await proveedorResend('re_x', 'c', fetch).enviar(correo)
    expect(r.tipo).toBe('transitorio')
  })

  it.each([429, 500, 503, 401, 403])('HTTP %i es transitorio', async (estado) => {
    const fetch = vi.fn<Fetch>(() => Promise.resolve(respuesta(estado, { message: 'x' })))
    expect((await proveedorResend('re_x', 'c', fetch).enviar(correo)).tipo).toBe('transitorio')
  })

  it.each([400, 422])('HTTP %i es un rechazo definitivo', async (estado) => {
    const fetch = vi.fn<Fetch>(() =>
      Promise.resolve(respuesta(estado, { message: 'Invalid `to` field' })),
    )
    const r = await proveedorResend('re_x', 'c', fetch).enviar(correo)
    expect(r).toEqual({
      tipo: 'rechazado',
      mensaje: `El proveedor de correo respondió ${estado}: Invalid \`to\` field.`,
    })
  })
})

describe('manejar', () => {
  it('solo acepta POST', async () => {
    const fetch = vi.fn<Fetch>()
    const r = await manejar(peticion(null, conSecreto, 'GET'), entorno(fetch))
    expect(r.status).toBe(405)
  })

  it('sin secreto configurado (o débil) responde 500 y no envía', async () => {
    const fetch = vi.fn<Fetch>()
    const r = await manejar(
      peticion(TURNO, { 'x-notificaciones-secreto': 'corto' }),
      entorno(fetch, { NOTIFICACIONES_SECRETO: 'corto' }),
    )
    expect(r.status).toBe(500)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('rechaza sin el secreto correcto y no envía', async () => {
    const fetch = vi.fn<Fetch>()
    const sin = await manejar(peticion(TURNO), entorno(fetch))
    const mal = await manejar(
      peticion(TURNO, { 'x-notificaciones-secreto': 'otro' }),
      entorno(fetch),
    )
    expect(sin.status).toBe(401)
    expect(mal.status).toBe(401)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('una notificación inválida es definitiva (422)', async () => {
    const fetch = vi.fn<Fetch>()
    const r = await manejar(peticion({ id: 1 }, conSecreto), entorno(fetch))
    expect(r.status).toBe(422)
    expect(fetch).not.toHaveBeenCalled()
  })

  it.each([
    ['sin API key', { CORREO_API_KEY: undefined }],
    ['sin remitente', { CORREO_REMITENTE: undefined }],
    ['remitente con salto de línea', { CORREO_REMITENTE: 'a@ejemplo.test\r\nBcc: x@ejemplo.test' }],
    ['remitente inválido', { CORREO_REMITENTE: 'no-es-un-correo' }],
    ['API key con salto de línea', { CORREO_API_KEY: 're_abc\nX-Otra: 1' }],
    ['proveedor desconocido', { CORREO_PROVEEDOR: 'otro' }],
  ])(
    '%s: responde 503 con código CORREO_NO_CONFIGURADO y no llama al proveedor',
    async (_, env) => {
      const fetch = vi.fn<Fetch>()
      const r = await manejar(peticion(TURNO, conSecreto), entorno(fetch, env))
      expect(r.status).toBe(503)
      const cuerpo = await r.json()
      expect(cuerpo.codigo).toBe(CORREO_NO_CONFIGURADO)
      expect(cuerpo.message).toMatch(/no está configurado/)
      expect(fetch).not.toHaveBeenCalled()
    },
  )

  it('un proveedor caído responde 503 sin el código de no configurado (se reintenta)', async () => {
    const fetch = vi.fn<Fetch>(() => Promise.resolve(respuesta(503, {})))
    const r = await manejar(peticion(TURNO, conSecreto), entorno(fetch))
    expect(r.status).toBe(503)
    expect((await r.json()).codigo).toBeUndefined()
  })

  it('envía y responde 200', async () => {
    const fetch = vi.fn<Fetch>(() => Promise.resolve(respuesta(200, { id: 'abc' })))
    const r = await manejar(peticion(TURNO, conSecreto), entorno(fetch))
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ enviada: true, id_proveedor: 'abc' })
  })

  it('proveedor caído → 503; rechazo → 422', async () => {
    const caido = vi.fn<Fetch>(() => Promise.resolve(respuesta(503, {})))
    expect((await manejar(peticion(TURNO, conSecreto), entorno(caido))).status).toBe(503)
    const sinRed = vi.fn<Fetch>(() => Promise.reject(new TypeError('fetch failed')))
    expect((await manejar(peticion(TURNO, conSecreto), entorno(sinRed))).status).toBe(503)
    const rechazo = vi.fn<Fetch>(() => Promise.resolve(respuesta(422, { message: 'x' })))
    expect((await manejar(peticion(TURNO, conSecreto), entorno(rechazo))).status).toBe(422)
  })
})

describe('auxiliares', () => {
  it('elegirProveedor exige clave y remitente, y un proveedor conocido', () => {
    const f = vi.fn<Fetch>()
    expect(elegirProveedor(entorno(f))).not.toBeNull()
    expect(elegirProveedor(entorno(f, { CORREO_PROVEEDOR: undefined }))).not.toBeNull()
    expect(elegirProveedor(entorno(f, { CORREO_REMITENTE: '' }))).toBeNull()
    expect(elegirProveedor(entorno(f, { CORREO_PROVEEDOR: 'otro' }))).toBeNull()
  })

  it('fechaLegible, escaparHtml e iguales', () => {
    expect(fechaLegible('2026-01-05')).toBe('05/01/2026')
    expect(escaparHtml(`<a href="x">'&'</a>`)).toBe(
      '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;',
    )
    expect(iguales(SECRETO, SECRETO)).toBe(true)
    expect(iguales(SECRETO, `${SECRETO}x`)).toBe(false)
  })
})

describe('validarRemitente', () => {
  it.each([
    'notificaciones@ejemplo.test',
    'Ecoimagen Rocafuerte <notificaciones@ejemplo.test>',
    '"Ecoimagen, Rocafuerte" <notificaciones@ejemplo.test>',
    '  Ecoimagen <n@ejemplo.test>  ',
  ])('acepta %j', (valor) => {
    expect(validarRemitente(valor)).toBe(valor.trim())
  })

  it.each([
    undefined,
    '',
    '   ',
    'sin-arroba',
    'a@b',
    'Ecoimagen <a@ejemplo.test>\r\nBcc: x@ejemplo.test',
    'a@ejemplo.test\n',
    'a@ejemplo.test\r',
    'Eco\nimagen <a@ejemplo.test>',
    'Eco\timagen <a@ejemplo.test>',
    '<a@ejemplo.test>',
    'Eco <a@ejemplo.test> <b@ejemplo.test>',
    'Eco "x" <a@ejemplo.test>',
    'a@ejemplo.test, b@ejemplo.test',
    `${'x'.repeat(200)} <a@ejemplo.test>`,
  ])('rechaza %j', (valor) => {
    expect(validarRemitente(valor)).toBeNull()
  })

  it('un remitente rechazado deja el correo sin configurar', () => {
    const entorno = {
      variable: (n: string) =>
        ({ CORREO_API_KEY: 're_prueba', CORREO_REMITENTE: 'Eco <a@ejemplo.test>\nBcc: x@y.z' })[n],
      fetch: vi.fn<Fetch>(),
    }
    expect(elegirProveedor(entorno)).toBeNull()
  })
})

describe('RESUMEN_DIARIO (TITA-250)', () => {
  const RESUMEN = {
    id: 9,
    tipo: 'RESUMEN_DIARIO',
    destinatario: 'dueno@ejemplo.test',
    datos: {
      fecha: '2020-05-10',
      usuario: 'Dueño Prueba',
      version: 2,
      ingresos: '80.00',
      egresos: '20.00',
      utilidad: '60.00',
      ordenes: 2,
      estudios: 4,
      otros_ingresos: '5.00',
      formas_pago: [
        { metodo: 'EFECTIVO', monto: '50.00' },
        { metodo: 'TRANSFERENCIA', monto: '30.00' },
      ],
      areas: [{ area: 'LAB', nombre: 'Laboratorio', ingresos: '10.00', ordenes: 1, estudios: 1 }],
      alertas: { atrasados: 3, cajas_abiertas: 0, inventario: { lotes_vencidos: 1, faltantes: 0 } },
    },
  }

  it('lee el resumen y arma el correo con cifras y alertas', () => {
    const s = leerSolicitud(RESUMEN)
    expect(s?.resumen?.ingresos).toBe(80)
    const c = armarCorreo(s as Solicitud)
    expect(c.asunto).toContain('10/05/2020')
    expect(c.asunto).toContain('versión 2')
    expect(c.texto).toContain('Utilidad del día: $60.00')
    expect(c.texto).toContain('3 estudio(s) atrasado(s)')
    expect(c.texto).toContain('1 lote(s) vencido(s)')
    expect(c.html).toContain('<li>Laboratorio:')
  })

  it('incluye los valores críticos y los lee como 0 si faltan', () => {
    const con = leerSolicitud({
      ...RESUMEN,
      datos: {
        ...RESUMEN.datos,
        alertas: { ...RESUMEN.datos.alertas, criticos: 2, criticos_sin_aviso: 1 },
      },
    })
    expect(armarCorreo(con as Solicitud).texto).toContain(
      '2 estudio(s) con valores críticos (1 sin aviso registrado)',
    )
    const sin = leerSolicitud(RESUMEN)
    expect(sin?.resumen?.criticos).toBe(0)
    expect(armarCorreo(sin as Solicitud).texto).not.toContain('críticos')
  })

  it('rechaza un resumen con cifras inválidas', () => {
    expect(leerSolicitud({ ...RESUMEN, datos: { ...RESUMEN.datos, ingresos: 'x' } })).toBeNull()
    expect(leerSolicitud({ ...RESUMEN, datos: { ...RESUMEN.datos, areas: null } })).toBeNull()
  })

  it('escapa el HTML del nombre', () => {
    const s = leerSolicitud({ ...RESUMEN, datos: { ...RESUMEN.datos, usuario: '<b>x</b>' } })
    expect(armarCorreo(s as Solicitud).html).not.toContain('<b>x</b>')
  })
})
