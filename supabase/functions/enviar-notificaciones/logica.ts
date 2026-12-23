// Lógica de la Edge Function `enviar-notificaciones` (M6-01, TITA-173).
//
// La invoca la base de datos (pg_cron → app.despachar_notificaciones → pg_net),
// una vez por notificación, con el secreto compartido `NOTIFICACIONES_SECRETO`
// en la cabecera `x-notificaciones-secreto`. Arma el correo y lo entrega al
// proveedor. No toca la base de datos: el estado de la cola lo lleva SQL según
// el código HTTP que devuelve esta función:
//
//   200  enviada                       → ENVIADA
//   422  rechazo definitivo            → FALLIDA (p. ej. dirección inválida)
//   503  proveedor caído / sin internet → reintento
//   503 + codigo CORREO_NO_CONFIGURADO → NO_CONFIGURADA (sin reintentos; se
//        reanuda con app.reanudar_notificaciones_no_configuradas())
//   401/405/500                        → reintento (configuración)
//
// El proveedor se elige con variables de entorno (ver docs/notificaciones.md):
//   CORREO_PROVEEDOR  'resend' (único por ahora; por defecto 'resend')
//   CORREO_API_KEY    clave del proveedor
//   CORREO_REMITENTE  'Ecoimagen Rocafuerte <notificaciones@dominio>'
//   RESULTADOS_URL    URL pública del sistema (p. ej. https://usuario.github.io/repo/);
//                     con ella el aviso de RESULTADO lleva el enlace de descarga
//                     (M6-02). Sin ella, el aviso dice que se retire en el centro.
//
// Sin imports de Deno ni npm: `index.ts` inyecta `fetch` y las variables de
// entorno, y los tests (Vitest) inyectan dobles.

export const CENTRO = 'Ecoimagen Rocafuerte'
const LARGO_MINIMO_SECRETO = 32
const ESPERA_PROVEEDOR_MS = 15000

export type Tipo = 'TURNO' | 'RESULTADO' | 'RESUMEN_DIARIO'

export interface Turno {
  codigo: string
  area: string
  servicios: string[]
}

/** Resumen diario para el dueño (TITA-250). Solo cifras del negocio. */
export interface Resumen {
  fecha: string
  usuario: string
  version: number
  ingresos: number
  egresos: number
  utilidad: number
  ordenes: number
  estudios: number
  formasPago: { metodo: string; monto: number }[]
  areas: { nombre: string; ingresos: number; ordenes: number; estudios: number }[]
  otrosIngresos: number
  atrasados: number
  criticos: number
  criticosSinAviso: number
  cajasAbiertas: number
  inventario: { vencidos: number; porVencer: number; bajoMinimo: number; faltantes: number }
}

export interface Datos {
  paciente: string
  orden: string
  fecha: string
  turnos?: Turno[] | null
  servicio?: string | null
  area?: string | null
}

/** Enlace seguro a los resultados (M6-02). Solo en RESULTADO. */
export interface Enlace {
  token: string
  expiraAt: string
}

export interface Solicitud {
  id: number
  tipo: Tipo
  destinatario: string
  datos: Datos
  enlace?: Enlace | null
  /** Solo en RESUMEN_DIARIO. */
  resumen?: Resumen
}

export interface Correo {
  para: string
  asunto: string
  texto: string
  html: string
  /** Clave de idempotencia: un reintento de la misma notificación no duplica el correo. */
  clave: string
}

export type ResultadoEnvio =
  | { tipo: 'enviado'; idProveedor?: string }
  | { tipo: 'rechazado'; mensaje: string }
  | { tipo: 'transitorio'; mensaje: string }

export interface ProveedorCorreo {
  enviar(correo: Correo): Promise<ResultadoEnvio>
}

export type Fetch = (url: string, init: RequestInit) => Promise<Response>

export interface Entorno {
  variable(nombre: string): string | undefined
  fetch: Fetch
}

function responder(cuerpo: unknown, estado = 200): Response {
  return new Response(JSON.stringify(cuerpo), {
    status: estado,
    headers: { 'Content-Type': 'application/json' },
  })
}

/** Comparación en tiempo constante (para el secreto compartido). */
export function iguales(a: string, b: string): boolean {
  const ca = new TextEncoder().encode(a)
  const cb = new TextEncoder().encode(b)
  let dif = ca.length ^ cb.length
  for (let i = 0; i < Math.max(ca.length, cb.length); i++) {
    dif |= (ca[i] ?? 0) ^ (cb[i] ?? 0)
  }
  return dif === 0
}

export function escaparHtml(texto: string): string {
  return texto
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

const CORREO_VALIDO = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

function texto(valor: unknown, max = 200): string | null {
  if (typeof valor !== 'string') return null
  const limpio = valor.replace(/[\r\n\t]+/g, ' ').trim()
  return limpio && limpio.length <= max ? limpio : null
}

/** Valida el cuerpo que envía la base de datos. Devuelve null si no es válido. */
export function leerSolicitud(cuerpo: unknown): Solicitud | null {
  if (typeof cuerpo !== 'object' || cuerpo === null) return null
  const c = cuerpo as Record<string, unknown>
  const id = c.id
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1) return null
  if (c.tipo !== 'TURNO' && c.tipo !== 'RESULTADO' && c.tipo !== 'RESUMEN_DIARIO') return null
  const destinatario = texto(c.destinatario, 120)
  if (!destinatario || !CORREO_VALIDO.test(destinatario)) return null
  if (typeof c.datos !== 'object' || c.datos === null) return null
  const d = c.datos as Record<string, unknown>
  if (c.tipo === 'RESUMEN_DIARIO') {
    const resumen = leerResumen(d)
    if (!resumen) return null
    return {
      id,
      tipo: c.tipo,
      destinatario,
      datos: { paciente: resumen.usuario, orden: '-', fecha: resumen.fecha },
      resumen,
    }
  }
  const paciente = texto(d.paciente)
  const orden = texto(d.orden, 30)
  const fecha = typeof d.fecha === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.fecha) ? d.fecha : null
  if (!paciente || !orden || !fecha) return null

  const datos: Datos = { paciente, orden, fecha }
  if (c.tipo === 'TURNO') {
    if (!Array.isArray(d.turnos)) return null
    const turnos: Turno[] = []
    for (const t of d.turnos as unknown[]) {
      if (typeof t !== 'object' || t === null) return null
      const tt = t as Record<string, unknown>
      const codigo = texto(tt.codigo, 20)
      const area = texto(tt.area, 80)
      const servicios = Array.isArray(tt.servicios)
        ? tt.servicios.map((s) => texto(s, 120)).filter((s): s is string => s !== null)
        : []
      if (!codigo || !area) return null
      turnos.push({ codigo, area, servicios })
    }
    datos.turnos = turnos
  } else {
    const servicio = texto(d.servicio, 120)
    if (!servicio) return null
    datos.servicio = servicio
    datos.area = texto(d.area, 80)
  }
  return { id, tipo: c.tipo, destinatario, datos, enlace: leerEnlace(c.enlace) }
}

function num(v: unknown): number | null {
  const n = typeof v === 'string' ? Number(v) : v
  return typeof n === 'number' && Number.isFinite(n) ? n : null
}

/** Valida los datos del resumen diario que arma app.contenido_notificacion. */
export function leerResumen(d: Record<string, unknown>): Resumen | null {
  const fecha = typeof d.fecha === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.fecha) ? d.fecha : null
  const usuario = texto(d.usuario)
  const version = num(d.version)
  const ingresos = num(d.ingresos)
  const egresos = num(d.egresos)
  const utilidad = num(d.utilidad)
  const ordenes = num(d.ordenes)
  const estudios = num(d.estudios)
  const otros = num(d.otros_ingresos)
  const al = d.alertas as Record<string, unknown> | null
  if (!fecha || !usuario || version === null || ingresos === null || egresos === null) return null
  if (utilidad === null || ordenes === null || estudios === null || otros === null) return null
  if (typeof al !== 'object' || al === null) return null
  if (!Array.isArray(d.formas_pago) || !Array.isArray(d.areas)) return null
  const inv = (al.inventario ?? {}) as Record<string, unknown>
  const formasPago: Resumen['formasPago'] = []
  for (const f of d.formas_pago as Record<string, unknown>[]) {
    const metodo = texto(f?.metodo, 40)
    const monto = num(f?.monto)
    if (!metodo || monto === null) return null
    formasPago.push({ metodo, monto })
  }
  const areas: Resumen['areas'] = []
  for (const a of d.areas as Record<string, unknown>[]) {
    const nombre = texto(a?.nombre, 80)
    const i = num(a?.ingresos)
    const o = num(a?.ordenes)
    const e = num(a?.estudios)
    if (!nombre || i === null || o === null || e === null) return null
    areas.push({ nombre, ingresos: i, ordenes: o, estudios: e })
  }
  return {
    fecha,
    usuario,
    version,
    ingresos,
    egresos,
    utilidad,
    ordenes,
    estudios,
    formasPago,
    areas,
    otrosIngresos: otros,
    atrasados: num(al.atrasados) ?? 0,
    criticos: num(al.criticos) ?? 0,
    criticosSinAviso: num(al.criticos_sin_aviso) ?? 0,
    cajasAbiertas: num(al.cajas_abiertas) ?? 0,
    inventario: {
      vencidos: num(inv.lotes_vencidos) ?? 0,
      porVencer: num(inv.lotes_por_vencer) ?? 0,
      bajoMinimo: num(inv.bajo_minimo) ?? 0,
      faltantes: num(inv.faltantes) ?? 0,
    },
  }
}

const dinero = (n: number) => `$${n.toFixed(2)}`

function armarResumen(s: Solicitud, r: Resumen): Correo {
  const fecha = fechaLegible(r.fecha)
  const asunto = `${CENTRO}: resumen del ${fecha}${r.version > 1 ? ` (actualizado, versión ${r.version})` : ''}`
  const filas: [string, string][] = [
    ['Ingresos', dinero(r.ingresos)],
    ['Egresos', dinero(r.egresos)],
    ['Utilidad del día', dinero(r.utilidad)],
    ['Órdenes pagadas', String(r.ordenes)],
    ['Estudios atendidos', String(r.estudios)],
  ]
  const alertas: string[] = []
  if (r.atrasados) alertas.push(`${r.atrasados} estudio(s) atrasado(s)`)
  if (r.criticos)
    alertas.push(
      `${r.criticos} estudio(s) con valores críticos` +
        (r.criticosSinAviso ? ` (${r.criticosSinAviso} sin aviso registrado)` : ''),
    )
  if (r.inventario.vencidos) alertas.push(`${r.inventario.vencidos} lote(s) vencido(s)`)
  if (r.inventario.porVencer) alertas.push(`${r.inventario.porVencer} lote(s) por vencer`)
  if (r.inventario.bajoMinimo) alertas.push(`${r.inventario.bajoMinimo} insumo(s) bajo el mínimo`)
  if (r.inventario.faltantes) alertas.push(`${r.inventario.faltantes} faltante(s) de consumo`)
  if (r.cajasAbiertas) alertas.push(`${r.cajasAbiertas} caja(s) abierta(s)`)
  const lineaAlertas = alertas.length ? `Alertas: ${alertas.join('; ')}.` : 'Sin alertas.'
  const areas = r.areas.map(
    (a) => `${a.nombre}: ${dinero(a.ingresos)} · ${a.ordenes} órdenes · ${a.estudios} estudios`,
  )
  if (r.otrosIngresos) areas.push(`Otros ingresos: ${dinero(r.otrosIngresos)}`)
  const formas = r.formasPago.map((f) => `${f.metodo}: ${dinero(f.monto)}`)
  const lista = (items: string[]) =>
    `<ul>${items.map((t) => `<li>${escaparHtml(t)}</li>`).join('')}</ul>`
  const pie = `${CENTRO}. Mensaje automático con cifras del negocio; no lo reenvíe.`
  return {
    para: s.destinatario,
    asunto,
    texto: [
      `Estimado/a ${r.usuario}:`,
      '',
      `Así fue la jornada del ${fecha}:`,
      ...filas.map(([k, v]) => `- ${k}: ${v}`),
      '',
      'Ingresos por forma de pago:',
      ...formas.map((t) => `- ${t}`),
      '',
      'Por área:',
      ...areas.map((t) => `- ${t}`),
      '',
      lineaAlertas,
      '',
      pie,
    ].join('\n'),
    html: [
      `<p>Estimado/a ${escaparHtml(r.usuario)}:</p>`,
      `<p>Así fue la jornada del ${escaparHtml(fecha)}:</p>`,
      lista(filas.map(([k, v]) => `${k}: ${v}`)),
      `<p>Ingresos por forma de pago:</p>${lista(formas)}`,
      `<p>Por área:</p>${lista(areas)}`,
      `<p>${escaparHtml(lineaAlertas)}</p>`,
      `<p style="color:#666;font-size:12px">${escaparHtml(pie)}</p>`,
    ].join(''),
    clave: `notificacion-${s.id}`,
  }
}

/** Enlace opcional {token, expira_at}. Si no es válido se ignora (el correo sale sin él). */
export function leerEnlace(valor: unknown): Enlace | null {
  if (typeof valor !== 'object' || valor === null) return null
  const e = valor as Record<string, unknown>
  if (typeof e.token !== 'string' || !/^[0-9a-f]{64}$/.test(e.token)) return null
  if (typeof e.expira_at !== 'string' || Number.isNaN(Date.parse(e.expira_at))) return null
  return { token: e.token, expiraAt: e.expira_at }
}

/**
 * URL de la página pública de resultados: `<RESULTADOS_URL>#/r/<token>`. El
 * token va en el fragmento (#): el navegador no lo envía al servidor web.
 * `null` si la URL base no es http(s).
 */
export function urlResultados(base: string | undefined, token: string): string | null {
  const limpia = base?.trim()
  if (!limpia) return null
  let u: URL
  try {
    u = new URL(limpia)
  } catch {
    return null
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
  u.hash = ''
  u.search = ''
  return `${u.toString()}#/r/${token}`
}

/** dd/mm/aaaa en hora de Ecuador. */
function fechaEcuador(iso: string): string {
  return new Date(iso).toLocaleDateString('es-EC', {
    timeZone: 'America/Guayaquil',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })
}

/** dd/mm/aaaa a partir de AAAA-MM-DD. */
export function fechaLegible(fecha: string): string {
  const [a, m, d] = fecha.split('-')
  return `${d}/${m}/${a}`
}

/** Arma el correo (texto y HTML) en español. No incluye resultados clínicos. */
export function armarCorreo(s: Solicitud, urlBaseResultados?: string): Correo {
  if (s.tipo === 'RESUMEN_DIARIO' && s.resumen) return armarResumen(s, s.resumen)
  const { datos } = s
  const fecha = fechaLegible(datos.fecha)
  let asunto: string
  let lineas: string[]
  let cuerpoHtml: string

  if (s.tipo === 'TURNO') {
    const turnos = datos.turnos ?? []
    asunto = `${CENTRO}: confirmación de su orden ${datos.orden}`
    lineas = [
      `Estimado/a ${datos.paciente}:`,
      '',
      `Registramos su orden ${datos.orden} del ${fecha}.`,
      turnos.length ? 'Sus turnos:' : '',
      ...turnos.map(
        (t) =>
          `- ${t.codigo} (${t.area})${t.servicios.length ? `: ${t.servicios.join(', ')}` : ''}`,
      ),
      '',
      'Presente este turno en el área correspondiente. Le avisaremos cuando sus resultados estén listos.',
    ]
    cuerpoHtml = [
      `<p>Estimado/a ${escaparHtml(datos.paciente)}:</p>`,
      `<p>Registramos su orden <strong>${escaparHtml(datos.orden)}</strong> del ${escaparHtml(fecha)}.</p>`,
      turnos.length
        ? `<p>Sus turnos:</p><ul>${turnos
            .map(
              (t) =>
                `<li><strong>${escaparHtml(t.codigo)}</strong> (${escaparHtml(t.area)})${
                  t.servicios.length ? `: ${escaparHtml(t.servicios.join(', '))}` : ''
                }</li>`,
            )
            .join('')}</ul>`
        : '',
      '<p>Presente este turno en el área correspondiente. Le avisaremos cuando sus resultados estén listos.</p>',
    ].join('')
  } else {
    const servicio = datos.servicio ?? ''
    const area = datos.area ? ` (${datos.area})` : ''
    const enlace = s.enlace ? urlResultados(urlBaseResultados, s.enlace.token) : null
    const vence = s.enlace ? fechaEcuador(s.enlace.expiraAt) : ''
    asunto = `${CENTRO}: sus resultados están listos`
    lineas = [
      `Estimado/a ${datos.paciente}:`,
      '',
      `Su resultado de ${servicio}${area} de la orden ${datos.orden} ya está listo.`,
      ...(enlace
        ? [
            `Puede verlo y descargarlo aquí: ${enlace}`,
            `Le pediremos su fecha de nacimiento. El enlace vence el ${vence}.`,
            'También puede retirarlo en el centro presentando su cédula.',
          ]
        : ['Puede retirarlo en el centro presentando su cédula.']),
    ]
    cuerpoHtml = [
      `<p>Estimado/a ${escaparHtml(datos.paciente)}:</p>`,
      `<p>Su resultado de <strong>${escaparHtml(servicio)}</strong>${escaparHtml(area)} de la orden ${escaparHtml(
        datos.orden,
      )} ya está listo.</p>`,
      enlace
        ? `<p><a href="${escaparHtml(enlace)}">Ver y descargar mis resultados</a></p>` +
          `<p>Le pediremos su fecha de nacimiento. El enlace vence el ${escaparHtml(vence)}. ` +
          'También puede retirarlo en el centro presentando su cédula.</p>'
        : '<p>Puede retirarlo en el centro presentando su cédula.</p>',
    ].join('')
  }

  const pie = `${CENTRO}. Este es un mensaje automático; no responda a este correo.`
  return {
    para: s.destinatario,
    asunto,
    texto: [...lineas.filter((l, i, arr) => l !== '' || arr[i - 1] !== ''), '', pie].join('\n'),
    html: `${cuerpoHtml}<p style="color:#666;font-size:12px">${escaparHtml(pie)}</p>`,
    clave: `notificacion-${s.id}`,
  }
}

/** Proveedor Resend (plan gratis). API: POST https://api.resend.com/emails. */
export function proveedorResend(apiKey: string, remitente: string, fetch: Fetch): ProveedorCorreo {
  return {
    async enviar(correo) {
      let r: Response
      try {
        r = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
            'Idempotency-Key': correo.clave,
          },
          body: JSON.stringify({
            from: remitente,
            to: [correo.para],
            subject: correo.asunto,
            text: correo.texto,
            html: correo.html,
          }),
          signal: AbortSignal.timeout(ESPERA_PROVEEDOR_MS),
        })
      } catch {
        return { tipo: 'transitorio', mensaje: 'No se pudo conectar con el proveedor de correo.' }
      }
      let cuerpo: Record<string, unknown> = {}
      try {
        cuerpo = (await r.json()) as Record<string, unknown>
      } catch {
        cuerpo = {}
      }
      if (r.ok) {
        return {
          tipo: 'enviado',
          idProveedor: typeof cuerpo.id === 'string' ? cuerpo.id : undefined,
        }
      }
      const detalle = typeof cuerpo.message === 'string' ? cuerpo.message.slice(0, 300) : ''
      const mensaje = `El proveedor de correo respondió ${r.status}${detalle ? `: ${detalle}` : ''}.`
      // 429 (límite), 5xx y 401/403 (clave mal cargada) se pueden arreglar
      // sin tocar la notificación: se reintentan. El resto de 4xx es definitivo.
      if (r.status === 429 || r.status >= 500 || r.status === 401 || r.status === 403) {
        return { tipo: 'transitorio', mensaje }
      }
      return { tipo: 'rechazado', mensaje }
    },
  }
}

const CORREO_REMITENTE = /^[^<>@\s"]+@[^<>@\s"]+\.[^<>@\s"]+$/
const NOMBRE_REMITENTE = /^(?:"[^"\\<>]{1,100}"|[^"\\<>@]{1,100})$/

/**
 * `CORREO_REMITENTE` válido: `correo@dominio` o `Nombre <correo@dominio>`.
 * Rechaza saltos de línea (inyección de cabeceras) y cualquier carácter de
 * control. Devuelve el valor limpio o null.
 */
export function validarRemitente(valor: string | undefined): string | null {
  if (typeof valor !== 'string') return null
  // deno-lint-ignore no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(valor)) return null
  const limpio = valor.trim()
  if (!limpio || limpio.length > 200) return null
  if (CORREO_REMITENTE.test(limpio)) return limpio
  const m = /^(.*?)\s*<([^<>]+)>$/.exec(limpio)
  if (!m) return null
  const nombre = m[1].trim()
  if (!nombre || !NOMBRE_REMITENTE.test(nombre) || !CORREO_REMITENTE.test(m[2])) return null
  return limpio
}

/** Clave de API utilizable en una cabecera HTTP (sin espacios ni controles). */
function validarClave(valor: string | undefined): string | null {
  const limpia = valor?.trim()
  return limpia && /^[\x21-\x7e]+$/.test(limpia) ? limpia : null
}

/**
 * Proveedor según las variables de entorno, o null si el correo no está
 * configurado: falta la clave o el remitente, el remitente no es válido o el
 * proveedor no existe.
 */
export function elegirProveedor(entorno: Entorno): ProveedorCorreo | null {
  const nombre = (entorno.variable('CORREO_PROVEEDOR') ?? 'resend').trim().toLowerCase()
  const apiKey = validarClave(entorno.variable('CORREO_API_KEY'))
  const remitente = validarRemitente(entorno.variable('CORREO_REMITENTE'))
  if (!apiKey || !remitente) return null
  if (nombre === 'resend') return proveedorResend(apiKey, remitente, entorno.fetch)
  return null
}

/** Código que la base reconoce para no gastar reintentos (ver migración 20261214080000). */
export const CORREO_NO_CONFIGURADO = 'CORREO_NO_CONFIGURADO'

export async function manejar(req: Request, entorno: Entorno): Promise<Response> {
  if (req.method !== 'POST') return responder({ message: 'Método no permitido.' }, 405)

  const secreto = entorno.variable('NOTIFICACIONES_SECRETO') ?? ''
  if (secreto.length < LARGO_MINIMO_SECRETO) {
    return responder({ message: 'El envío de notificaciones no está configurado.' }, 500)
  }
  if (!iguales(req.headers.get('x-notificaciones-secreto') ?? '', secreto)) {
    return responder({ message: 'No autorizado.' }, 401)
  }

  let cuerpo: unknown = null
  try {
    cuerpo = await req.json()
  } catch {
    cuerpo = null
  }
  const solicitud = leerSolicitud(cuerpo)
  if (!solicitud) return responder({ message: 'Notificación inválida.' }, 422)

  const proveedor = elegirProveedor(entorno)
  if (!proveedor) {
    return responder(
      {
        codigo: CORREO_NO_CONFIGURADO,
        message:
          'El correo no está configurado (CORREO_API_KEY / CORREO_REMITENTE ausentes o no válidos).',
      },
      503,
    )
  }

  const r = await proveedor.enviar(armarCorreo(solicitud, entorno.variable('RESULTADOS_URL')))
  switch (r.tipo) {
    case 'enviado':
      return responder({ enviada: true, id_proveedor: r.idProveedor ?? null })
    case 'rechazado':
      return responder({ message: r.mensaje }, 422)
    default:
      return responder({ message: r.mensaje }, 503)
  }
}
