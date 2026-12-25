// Lógica de la Edge Function `admin-usuarios` (M0-07, TITA-285): crear, editar
// (también correo y contraseña) y (des)activar usuarios. Eliminar es la RPC
// `eliminar_usuario`. Usa la service role, que solo existe en la función (nunca en
// el frontend). Solo un admin o el dueño activos pueden invocarla; el dueño no
// toca cuentas admin (la base lo vuelve a exigir en `perfil_usuario`). Los errores siguen la
// convención de docs/contratos.md: { message: <español>, hint: <CODIGO> }.
//
// Sin imports de Deno ni npm: `index.ts` inyecta el cliente y las variables de
// entorno, y los tests (Vitest) inyectan dobles.

/** Resultado de Supabase: solo lo que esta función usa. */
interface Resultado<T = unknown> {
  data: T
  error: { code?: string; message?: string; hint?: string } | null
}

interface Consulta extends PromiseLike<Resultado> {
  select(columnas: string): Consulta
  insert(fila: Record<string, unknown>): Consulta
  update(cambios: Record<string, unknown>): Consulta
  eq(columna: string, valor: unknown): Consulta
  maybeSingle(): PromiseLike<Resultado<Record<string, unknown> | null>>
}

/** Subconjunto del cliente de supabase-js (service role) que usa la función. */
export interface ClienteAdmin {
  from(tabla: string): Consulta
  auth: {
    getUser(token: string): PromiseLike<Resultado<{ user: { id: string } | null }>>
    admin: {
      createUser(datos: {
        email: string
        password: string
        email_confirm: boolean
      }): PromiseLike<Resultado<{ user: { id: string } | null }>>
      deleteUser(id: string): PromiseLike<Resultado>
      updateUserById(
        id: string,
        datos:
          { ban_duration: string } | { email?: string; password?: string; email_confirm?: boolean },
      ): PromiseLike<Resultado>
    }
  }
  rpc(funcion: string, argumentos: Record<string, unknown>): PromiseLike<Resultado>
}

export interface Entorno {
  variable(nombre: string): string | undefined
  /** `cabeceras` se envían en cada request del cliente (p. ej. `x-actor-id`). */
  crearCliente(url: string, clave: string, cabeceras?: Record<string, string>): ClienteAdmin
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const ROLES = ['admin', 'dueno', 'recepcion', 'tecnico']
// ~100 años: Auth no tiene "ban permanente".
const BLOQUEO_INDEFINIDO = '876000h'

export class ErrorNegocio extends Error {
  constructor(
    mensaje: string,
    readonly hint: string,
    readonly estado: number,
  ) {
    super(mensaje)
  }
}

function responder(cuerpo: unknown, estado = 200): Response {
  return new Response(JSON.stringify(cuerpo), {
    status: estado,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  })
}

function texto(valor: unknown): string {
  return typeof valor === 'string' ? valor.trim() : ''
}

/** Texto recortado, o `null` si viene vacío, solo con espacios o no es texto. */
export function textoOpcional(valor: unknown): string | null {
  return texto(valor) || null
}

/** Lee el body como objeto JSON. Un body inválido es un error del cliente (400), no un 500. */
export async function leerCuerpo(req: Request): Promise<Record<string, unknown>> {
  const cuerpo: unknown = await req.json().catch(() => undefined)
  if (typeof cuerpo !== 'object' || cuerpo === null || Array.isArray(cuerpo)) {
    throw new ErrorNegocio(
      'La solicitud no tiene un formato válido. Recargue la página e intente de nuevo.',
      'DATO_INVALIDO',
      400,
    )
  }
  return cuerpo as Record<string, unknown>
}

type DatosPerfil = {
  nombre: string
  rol: string
  area: string | null
  registro_profesional: string | null
}

export function validarPerfil(c: Record<string, unknown>): DatosPerfil {
  const nombre = texto(c.nombre)
  const rol = texto(c.rol)
  const area = textoOpcional(c.area)
  const registro = textoOpcional(c.registro_profesional)
  if (!nombre || nombre.length > 120) {
    throw new ErrorNegocio(
      'Ingrese el nombre del usuario (máximo 120 caracteres).',
      'DATO_INVALIDO',
      400,
    )
  }
  if (!ROLES.includes(rol)) {
    throw new ErrorNegocio('Seleccione un rol válido.', 'DATO_INVALIDO', 400)
  }
  if (rol === 'tecnico' && !area) {
    throw new ErrorNegocio('El técnico debe tener un área asignada.', 'DATO_INVALIDO', 400)
  }
  return { nombre, rol, area, registro_profesional: registro }
}

function validarCorreo(correo: string): void {
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(correo)) {
    throw new ErrorNegocio('Ingrese un correo válido.', 'DATO_INVALIDO', 400)
  }
}

function validarClave(clave: string): void {
  if (clave.length < 8) {
    throw new ErrorNegocio('La contraseña debe tener al menos 8 caracteres.', 'DATO_INVALIDO', 400)
  }
}

/**
 * `true` si la sesión se abrió con contraseña (claim `amr`), no con el cambio
 * rápido por PIN. Solo decodifica: llamar después de que `getUser` valide el token.
 */
function sesionConContrasena(token: string): boolean {
  try {
    const carga = (token.split('.')[1] ?? '').replace(/-/g, '+').replace(/_/g, '/')
    const { amr } = JSON.parse(atob(carga)) as { amr?: unknown }
    return Array.isArray(amr) && amr.some((m) => (m as { method?: unknown })?.method === 'password')
  } catch {
    return false
  }
}

/** Lo sensible no se hace desde una sesión nacida de un PIN. */
function exigirContrasena(token: string, paraQue: string): void {
  if (!sesionConContrasena(token)) {
    throw new ErrorNegocio(
      `Para ${paraQue} debe iniciar sesión con su correo y contraseña.`,
      'REQUIERE_CONTRASENA',
      403,
    )
  }
}

/**
 * Borra el aviso de un cambio de acceso que no se hizo. Nunca lanza, para no
 * tapar el error original; si falla, el aviso vence solo en 1 minuto.
 */
async function retirarAviso(escritor: ClienteAdmin, id: string): Promise<void> {
  try {
    const { error } = await escritor.rpc('retirar_anuncio_cambio_acceso', { p_id: id })
    if (!error) return
    console.error('admin-usuarios: no se retiró el aviso', { usuario: id, codigo: error.code })
  } catch {
    console.error('admin-usuarios: no se retiró el aviso', { usuario: id, codigo: 'EXCEPCION' })
  }
}

/** Rechazo de las protecciones de la base: su mensaje ya está en español. */
function rechazoDeLaBase(error: Resultado['error']): void {
  if (error?.hint === 'PERMISO_DENEGADO') {
    throw new ErrorNegocio(error.message ?? 'No tiene permisos.', 'PERMISO_DENEGADO', 403)
  }
}

/**
 * Perfil actual de la cuenta sobre la que se actúa. Se comprueba ANTES de tocar
 * Auth: el dueño no puede cambiar nada de una cuenta admin.
 */
async function perfilObjetivo(
  admin: ClienteAdmin,
  id: string,
  rolLlamante: unknown,
): Promise<DatosPerfil> {
  const { data, error } = await admin
    .from('perfil_usuario')
    .select('nombre, rol, area, registro_profesional')
    .eq('id', id)
    .maybeSingle()
  if (error) throw new Error('No se pudo leer el perfil.')
  if (!data) throw new ErrorNegocio('No se encontró el usuario.', 'NO_ENCONTRADO', 404)
  if (rolLlamante === 'dueno' && data.rol === 'admin') {
    throw new ErrorNegocio(
      'Solo un Administrador puede crear o modificar cuentas de Administrador.',
      'PERMISO_DENEGADO',
      403,
    )
  }
  return data as DatosPerfil
}

function exigirPuedeAsignar(rolLlamante: unknown, rol: string): void {
  if (rolLlamante === 'dueno' && rol === 'admin') {
    throw new ErrorNegocio(
      'Solo un Administrador puede crear o modificar cuentas de Administrador.',
      'PERMISO_DENEGADO',
      403,
    )
  }
}

/**
 * Devuelve `perfil_usuario.activo` a `valor`. Nunca lanza: informa si la fila se
 * actualizó y, si no, solo el código del error (sin mensaje, que puede traer datos).
 */
async function revertirActivo(
  escritor: ClienteAdmin,
  id: string,
  valor: boolean,
): Promise<{ ok: boolean; codigo: string | null }> {
  try {
    const { data, error } = await escritor
      .from('perfil_usuario')
      .update({ activo: valor })
      .eq('id', id)
      .select('id')
      .maybeSingle()
    if (error) return { ok: false, codigo: error.code ?? 'SIN_CODIGO' }
    if (!data) return { ok: false, codigo: 'SIN_FILA' }
    return { ok: true, codigo: null }
  } catch {
    return { ok: false, codigo: 'EXCEPCION' }
  }
}

export async function manejar(req: Request, entorno: Entorno): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST')
    return responder({ message: 'Método no permitido.', hint: 'DATO_INVALIDO' }, 405)

  try {
    const url = entorno.variable('SUPABASE_URL')
    const service = entorno.variable('SUPABASE_SERVICE_ROLE_KEY')
    if (!url || !service) throw new Error('Faltan variables de entorno.')

    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
    const admin = entorno.crearCliente(url, service)

    // 1) Identificar al llamante con su JWT y exigir admin o dueño activo.
    const { data: sesion, error: errorSesion } = await admin.auth.getUser(token)
    if (errorSesion || !sesion.user) {
      throw new ErrorNegocio('Su sesión expiró. Vuelva a iniciar sesión.', 'SESION_EXPIRADA', 401)
    }
    const yo = sesion.user.id
    // Escrituras en tablas auditadas: con la service role, la BD toma el actor de
    // `x-actor-id` y rechaza la escritura sin él (ACTOR_REQUERIDO, ver
    // docs/convenciones-bd.md §9). Lecturas y `auth.admin.*` usan `admin`.
    const escritor = entorno.crearCliente(url, service, { 'x-actor-id': yo })
    const { data: perfilYo, error: errorYo } = await admin
      .from('perfil_usuario')
      .select('rol, activo')
      .eq('id', yo)
      .maybeSingle()
    // Un fallo de lectura no es «sin permisos»: queda en el log con su código.
    if (errorYo) throw new Error(`No se pudo leer el perfil del llamante (${errorYo.code}).`)
    if (!perfilYo || !perfilYo.activo || !['admin', 'dueno'].includes(String(perfilYo.rol))) {
      throw new ErrorNegocio(
        'No tiene permisos para realizar esta operación.',
        'PERMISO_DENEGADO',
        403,
      )
    }

    const cuerpo = await leerCuerpo(req)
    const accion = texto(cuerpo.accion)

    if (accion === 'crear') {
      // Si no, desde un PIN se crearía una cuenta con contraseña conocida.
      exigirContrasena(token, 'crear una cuenta')
      const correo = texto(cuerpo.correo).toLowerCase()
      const clave = typeof cuerpo.clave === 'string' ? cuerpo.clave : ''
      validarCorreo(correo)
      validarClave(clave)
      const datos = validarPerfil(cuerpo)
      exigirPuedeAsignar(perfilYo.rol, datos.rol)
      const { data: creado, error: errorCrear } = await admin.auth.admin.createUser({
        email: correo,
        password: clave,
        email_confirm: true,
      })
      if (errorCrear || !creado.user) {
        if (errorCrear?.code === 'email_exists') {
          throw new ErrorNegocio('Ya existe un usuario con ese correo.', 'DUPLICADO', 409)
        }
        throw new ErrorNegocio(
          'No se pudo crear el usuario. Verifique los datos.',
          'DATO_INVALIDO',
          400,
        )
      }
      const { error: errorPerfil } = await escritor
        .from('perfil_usuario')
        .insert({ id: creado.user.id, ...datos })
      if (errorPerfil) {
        // Compensación: evita dejar un usuario de Auth sin perfil. Se registra en
        // los logs de la función (sin correo ni datos personales, solo ids y códigos).
        // NO loguear `errorPerfil.details` (ni el objeto completo): PostgREST pone ahí
        // la fila rechazada ("Failing row contains ..."), con nombre, registro
        // profesional y otros datos personales, además de detalles internos del esquema.
        const { error: errorBorrar } = await admin.auth.admin.deleteUser(creado.user.id)
        console.error('admin-usuarios: falló el perfil; se borra el usuario de Auth', {
          usuario: creado.user.id,
          codigo: errorPerfil.code ?? null,
          detalle: errorPerfil.message ?? null,
          borrado: !errorBorrar,
          errorBorrado: errorBorrar?.message ?? null,
        })
        throw new ErrorNegocio(
          'No se pudo crear el perfil. Verifique el área y el rol.',
          'DATO_INVALIDO',
          400,
        )
      }
      return responder({ id: creado.user.id })
    }

    const id = texto(cuerpo.id)
    if (!id) throw new ErrorNegocio('Seleccione un usuario.', 'DATO_INVALIDO', 400)

    if (accion === 'editar') {
      const datos = validarPerfil(cuerpo)
      // Correo y contraseña son opcionales: vacío = no cambiar.
      const correo = texto(cuerpo.correo).toLowerCase()
      const clave = typeof cuerpo.clave === 'string' ? cuerpo.clave : ''
      if (correo) validarCorreo(correo)
      if (clave) validarClave(clave)
      // Una sesión nacida de un PIN no cambia credenciales (ni las propias).
      if (correo || clave) exigirContrasena(token, 'cambiar el correo o la contraseña')

      const anterior = await perfilObjetivo(admin, id, perfilYo.rol)
      if (id === yo && datos.rol !== perfilYo.rol) {
        throw new ErrorNegocio('No puede cambiar su propio rol.', 'PERMISO_DENEGADO', 403)
      }
      exigirPuedeAsignar(perfilYo.rol, datos.rol)
      if (datos.rol !== anterior.rol) exigirContrasena(token, 'cambiar el rol de una cuenta')

      // Antes de escribir: al editar, Auth responde a un correo repetido con un
      // 500 genérico que no se puede distinguir de otro fallo.
      if (correo) {
        const { data: enUso, error: errorUso } = await admin.rpc('correo_en_uso', {
          p_correo: correo,
          p_id: id,
        })
        if (errorUso) throw new Error(`No se pudo revisar el correo (${errorUso.code}).`)
        if (enUso) {
          throw new ErrorNegocio('Ya existe un usuario con ese correo.', 'DUPLICADO', 409)
        }
      }

      // La base audita el cambio en Auth; aquí solo se anuncia quién lo hace.
      if (correo || clave) {
        const { error: errorAviso } = await escritor.rpc('anunciar_cambio_acceso', {
          p_id: id,
          p_correo: !!correo,
          p_clave: !!clave,
        })
        if (errorAviso) throw new Error(`No se pudo anunciar el cambio (${errorAviso.code}).`)
      }

      let cambiado = false
      try {
        const { data, error } = await escritor
          .from('perfil_usuario')
          .update(datos)
          .eq('id', id)
          .select('id')
          .maybeSingle()
        rechazoDeLaBase(error)
        if (error)
          throw new ErrorNegocio(
            'No se pudo guardar. Verifique el área y el rol.',
            'DATO_INVALIDO',
            400,
          )
        if (!data) throw new ErrorNegocio('No se encontró el usuario.', 'NO_ENCONTRADO', 404)

        if (correo || clave) {
          const { error: errorAuth } = await admin.auth.admin.updateUserById(id, {
            ...(correo ? { email: correo, email_confirm: true } : {}),
            ...(clave ? { password: clave } : {}),
          })
          if (errorAuth) {
            // Compensación: no dejar el perfil guardado a medias.
            const { error: errorReversion } = await escritor
              .from('perfil_usuario')
              .update(anterior)
              .eq('id', id)
              .select('id')
              .maybeSingle()
            console.error('admin-usuarios: falló el cambio de acceso; se revierte el perfil', {
              usuario: id,
              codigoAuth: errorAuth.code ?? null,
              revertido: !errorReversion,
            })
            throw new ErrorNegocio(
              'No se pudo cambiar el correo o la contraseña. Use otros datos e intente de nuevo.',
              'DATO_INVALIDO',
              400,
            )
          }
        }
        cambiado = true
      } finally {
        // Si no, el aviso quedaría vivo 1 minuto.
        if ((correo || clave) && !cambiado) await retirarAviso(escritor, id)
      }
      // Contraseña nueva a otra persona: sus sesiones y su PIN dejan de servir.
      if (clave && id !== yo) {
        const { error: errorRevocar } = await admin.rpc('revocar_sesiones_usuario', { p_id: id })
        if (errorRevocar) {
          console.error('admin-usuarios: no se cerraron las sesiones', {
            usuario: id,
            codigo: errorRevocar.code ?? null,
          })
          throw new ErrorNegocio(
            'La contraseña se cambió, pero no se pudieron cerrar las sesiones abiertas. Guárdela de nuevo.',
            'DESCONOCIDO',
            500,
          )
        }
      }
      return responder({ id })
    }

    if (accion === 'desactivar' || accion === 'activar') {
      const activo = accion === 'activar'
      exigirContrasena(token, 'activar o desactivar cuentas')
      if (id === yo && !activo) {
        throw new ErrorNegocio('No puede desactivar su propia cuenta.', 'PERMISO_DENEGADO', 403)
      }
      await perfilObjetivo(admin, id, perfilYo.rol)
      const { data, error } = await escritor
        .from('perfil_usuario')
        .update({ activo })
        .eq('id', id)
        .select('id')
        .maybeSingle()
      rechazoDeLaBase(error)
      if (error) throw new ErrorNegocio('No se pudo actualizar el usuario.', 'DATO_INVALIDO', 400)
      if (!data) throw new ErrorNegocio('No se encontró el usuario.', 'NO_ENCONTRADO', 404)
      // Bloquea (o libera) el inicio de sesión en Auth además del perfil.
      const { error: errorAuth } = await admin.auth.admin.updateUserById(id, {
        ban_duration: activo ? 'none' : BLOQUEO_INDEFINIDO,
      })
      if (errorAuth) {
        // Compensación: devuelve `activo` a su valor anterior para que el perfil no
        // contradiga a Auth. Se loguean solo ids y códigos (nunca `message`/`details`).
        const revertido = await revertirActivo(escritor, id, !activo)
        console.error('admin-usuarios: falló el bloqueo en Auth; se revierte activo', {
          usuario: id,
          activo,
          codigoAuth: errorAuth.code ?? null,
          revertido: revertido.ok,
          codigoReversion: revertido.codigo,
        })
        if (!revertido.ok) {
          throw new ErrorNegocio(
            activo
              ? 'El usuario quedó marcado como activo, pero no se pudo habilitar su inicio de sesión. Vuelva a activarlo; si persiste, avise al administrador.'
              : 'El usuario quedó marcado como inactivo, pero no se pudo bloquear su inicio de sesión. Vuelva a desactivarlo; si persiste, avise al administrador.',
            'DESCONOCIDO',
            500,
          )
        }
        throw new ErrorNegocio(
          'No se pudo actualizar el acceso del usuario. Intente de nuevo.',
          'DESCONOCIDO',
          500,
        )
      }
      return responder({ id })
    }

    throw new ErrorNegocio('Acción no válida.', 'DATO_INVALIDO', 400)
  } catch (e) {
    if (e instanceof ErrorNegocio) return responder({ message: e.message, hint: e.hint }, e.estado)
    console.error(e)
    return responder(
      { message: 'Ocurrió un error inesperado. Intente de nuevo.', hint: 'DESCONOCIDO' },
      500,
    )
  }
}
