/**
 * Convención de errores (ver docs/contratos.md).
 *
 * En SQL, todo error de negocio se lanza así:
 *
 *   raise exception using errcode = 'P0001',
 *     message = '<texto en español para el usuario>',
 *     hint = '<CODIGO_EN_MAYUSCULAS>';
 *
 * PostgREST lo devuelve como `{ code, message, details, hint }`. Si `hint` es un
 * código con formato `CODIGO_ERROR`, el `message` se considera redactado para el
 * usuario y se muestra tal cual. Cualquier otro error se traduce a un mensaje
 * genérico en español: el usuario nunca ve un error técnico.
 */

/** Códigos conocidos. Los de negocio de cada módulo se agregan aquí y en docs/contratos.md. */
export const MENSAJES_POR_CODIGO = {
  // Comunes (SQL)
  PERMISO_DENEGADO: 'No tiene permisos para realizar esta operación.',
  DATO_INVALIDO: 'Algún dato no es válido. Revise la información ingresada.',
  NO_ENCONTRADO: 'No se encontró el registro solicitado.',
  DUPLICADO: 'Ya existe un registro con esos datos.',
  EN_USO: 'El registro está relacionado con otros datos y no se puede modificar de esa forma.',
  IMPORTACION_CON_ERRORES:
    'El archivo tiene filas con errores; no se aplicó nada. Corríjalas y vuelva a intentar.',
  ESTADO_INVALIDO: 'La operación no se puede realizar en el estado actual del registro.',
  // Pacientes (M1-01)
  CEDULA_INVALIDA:
    'La cédula no es válida. Revise que tenga 10 dígitos y que el último (verificador) sea correcto.',
  IDENTIFICACION_INVALIDA: 'La identificación no es válida.',
  TELEFONO_INVALIDO:
    'El teléfono debe ser un celular de 10 dígitos que empiece con 09, o un número internacional que empiece con +.',
  PACIENTE_DUPLICADO: 'Ya existe un paciente registrado con esa identificación.',
  // Órdenes (M1-03)
  SERVICIO_NO_DISPONIBLE:
    'Uno o más servicios ya no están disponibles. Actualice la lista de servicios e intente de nuevo.',
  // Perfiles de exámenes (TITA-245)
  PERFIL_NO_DISPONIBLE: 'El perfil no existe o está desactivado. Actualice la lista de servicios.',
  // Caja y cobro (M1-04)
  CAJA_NO_ABIERTA: 'Abra la caja primero.',
  CAJA_YA_ABIERTA: 'Ya tiene la caja abierta hoy.',
  CAJA_CERRADA: 'Su caja de hoy ya se cerró. Pida al administrador que la reabra.',
  ORDEN_PAGADA: 'La orden ya está pagada.',
  ORDEN_ANULADA: 'La orden está anulada.',
  ORDEN_CON_PAGOS: 'No se puede cambiar el descuento de una orden que ya tiene pagos registrados.',
  PAGO_EXCEDE_SALDO: 'Los pagos superan el saldo pendiente de la orden.',
  REFERENCIA_REQUERIDA: 'Ingrese el número de referencia de la transferencia.',
  PROVEEDOR_FISCAL_NO_SOPORTADO:
    'El proveedor de facturación configurado no está disponible. Avise al administrador.',
  // Descuento autorizado antes de crear la orden (TITA-194)
  DESCUENTO_NO_AUTORIZADO:
    'La autorización del descuento no es válida o ya venció. Pida al Administrador que la autorice de nuevo.',
  // Anulación (M1-09)
  ESTUDIO_INICIADO:
    'No se puede anular: la orden tiene estudios en proceso o terminados. Pida al administrador que la anule.',
  // Cierre de caja (M2-01)
  ANULACION_SOLO_ADMIN: 'Solo el administrador puede anular órdenes de días anteriores.',
  // Archivos de estudios (M3-02)
  ARCHIVO_NO_DISPONIBLE:
    'No se pudo abrir el archivo. Intente de nuevo; si persiste, avise al administrador.',
  // Estados y resultados de estudios (M3-01)
  PAGO_PENDIENTE:
    'La orden no está pagada. El paciente debe pagar en Recepción antes de iniciar el estudio.',
  ESTUDIO_ANULADO: 'El estudio está anulado y no se puede modificar.',
  TRANSICION_INVALIDA:
    'El estudio no puede pasar a ese estado desde su estado actual. Actualice la lista e intente de nuevo.',
  RESULTADOS_INCOMPLETOS:
    'Faltan resultados. Ingrese todos los parámetros obligatorios antes de enviar a validar.',
  ARCHIVOS_FALTANTES:
    'Faltan archivos. Cargue un archivo, o redacte el informe con su conclusión, antes de enviar a validar.',
  INFORME_INCOMPLETO: 'Falta la conclusión del informe. Escríbala antes de firmar.',
  RESULTADOS_NO_EDITABLES:
    'Solo se pueden ingresar o corregir resultados de un estudio en proceso.',
  RESULTADOS_NO_DISPONIBLES: 'Los resultados de este estudio no están disponibles para Recepción.',
  RESULTADOS_DESACTUALIZADOS:
    'Cambió el sexo o la edad del paciente. Guarde de nuevo todos los resultados y revise los rangos antes de firmar.',
  REGISTRO_PROFESIONAL_REQUERIDO:
    'Su usuario no tiene registro profesional. Pida al administrador que lo agregue para poder validar.',
  // Enlace de resultados (M6-02)
  SIN_RESULTADOS_LISTOS: 'La orden todavía no tiene resultados listos para enviar.',
  // Inventario (M4-01)
  STOCK_INSUFICIENTE: 'No hay stock suficiente en el lote.',
  LOTE_VENCIDO: 'El lote ya está vencido. No se puede ingresar.',
  LOTE_CADUCIDAD_DISTINTA:
    'Ese número de lote ya está registrado con otra fecha de caducidad. Revise los datos.',
  INSUMO_NO_DISPONIBLE: 'El insumo no existe o está desactivado.',
  PROVEEDOR_NO_DISPONIBLE: 'El proveedor no existe o está desactivado.',
  INSUMO_CON_LOTES:
    'No se puede cambiar si el insumo controla caducidad porque ya tiene lotes registrados.',
  KARDEX_REQUERIDO: 'La cantidad de un lote solo cambia con un movimiento de inventario.',
  // BOM y FEFO (M4-02)
  LOTE_NO_ROJO:
    'Solo se autorizan lotes en rojo (vencen en menos de 15 días). Este lote ya se consume normalmente.',
  LOTE_YA_AUTORIZADO: 'El lote ya está autorizado.',
  FALTANTE_RESUELTO: 'El faltante ya está resuelto.',
  // Del cliente
  CREDENCIALES_INVALIDAS: 'Correo o contraseña incorrectos.',
  CUENTA_DESACTIVADA: 'Su cuenta está desactivada. Comuníquese con el administrador.',
  SIN_CONEXION:
    'No se pudo conectar con el servidor. Verifique la red del centro e intente de nuevo.',
  SESION_EXPIRADA: 'Su sesión expiró. Vuelva a iniciar sesión.',
  TIEMPO_AGOTADO: 'La operación tardó demasiado. Intente de nuevo.',
  CONFIGURACION: 'El sistema no está configurado correctamente. Avise al administrador.',
  DESCONOCIDO:
    'Ocurrió un error inesperado. Intente de nuevo; si persiste, avise al administrador.',
} as const

export type CodigoConocido = keyof typeof MENSAJES_POR_CODIGO
/** Un código conocido o uno de negocio nuevo lanzado desde SQL. */
export type CodigoError = CodigoConocido | (string & {})

/** SQLSTATE de Postgres y códigos de PostgREST que no traen un mensaje para el usuario. */
const CODIGO_POR_SQLSTATE: Record<string, CodigoConocido> = {
  '42501': 'PERMISO_DENEGADO',
  '23505': 'DUPLICADO',
  '23503': 'EN_USO',
  '23502': 'DATO_INVALIDO',
  '23514': 'DATO_INVALIDO',
  '22001': 'DATO_INVALIDO',
  '22003': 'DATO_INVALIDO',
  '22007': 'DATO_INVALIDO',
  '22008': 'DATO_INVALIDO',
  '22023': 'DATO_INVALIDO',
  '22P02': 'DATO_INVALIDO',
  '57014': 'TIEMPO_AGOTADO',
  PGRST116: 'NO_ENCONTRADO',
  PGRST301: 'SESION_EXPIRADA',
  PGRST302: 'SESION_EXPIRADA',
  PGRST303: 'SESION_EXPIRADA',
}

const FORMATO_CODIGO = /^[A-Z][A-Z0-9_]{2,}$/

/** Error de la aplicación con un mensaje apto para mostrar al usuario. */
export class ErrorApp extends Error {
  readonly codigo: CodigoError
  /** Error original (técnico). Solo para registro o depuración; nunca se muestra. */
  readonly causa: unknown

  constructor(codigo: CodigoError, mensaje?: string, causa?: unknown) {
    super(mensaje ?? mensajePorCodigo(codigo))
    this.name = 'ErrorApp'
    this.codigo = codigo
    this.causa = causa
  }
}

function mensajePorCodigo(codigo: CodigoError): string {
  return (MENSAJES_POR_CODIGO as Record<string, string>)[codigo] ?? MENSAJES_POR_CODIGO.DESCONOCIDO
}

interface ErrorConCodigo {
  name?: unknown
  code?: unknown
  message?: unknown
  hint?: unknown
  status?: unknown
}

function esObjeto(valor: unknown): valor is ErrorConCodigo {
  return typeof valor === 'object' && valor !== null
}

function texto(valor: unknown): string {
  return typeof valor === 'string' ? valor : ''
}

function esFalloDeRed(error: ErrorConCodigo, mensaje: string): boolean {
  // Supabase Auth envuelve los fallos de red (fetch rechazado, status 0) y los
  // 502/503/504 del gateway en `AuthRetryableFetchError`.
  if (error.name === 'AuthRetryableFetchError') return true
  return /failed to fetch|networkerror|network request failed|load failed|fetch failed/i.test(
    mensaje,
  )
}

/**
 * Convierte cualquier error (PostgREST, Auth, red, excepción JS) en un `ErrorApp`
 * con un mensaje en español.
 */
export function aErrorApp(error: unknown): ErrorApp {
  if (error instanceof ErrorApp) return error
  if (!esObjeto(error)) return new ErrorApp('DESCONOCIDO', undefined, error)

  const hint = texto(error.hint).trim()
  const mensaje = texto(error.message).trim()
  const code = texto(error.code)

  // Error de negocio redactado en SQL: se respeta su mensaje.
  if (FORMATO_CODIGO.test(hint) && mensaje !== '') {
    return new ErrorApp(hint, mensaje, error)
  }

  const conocido = CODIGO_POR_SQLSTATE[code]
  if (conocido) return new ErrorApp(conocido, undefined, error)

  if (esFalloDeRed(error, mensaje)) return new ErrorApp('SIN_CONEXION', undefined, error)

  // Supabase Auth: credenciales inválidas o sesión vencida.
  if (code === 'invalid_credentials') {
    return new ErrorApp('CREDENCIALES_INVALIDAS', undefined, error)
  }
  if (code === 'user_banned') return new ErrorApp('CUENTA_DESACTIVADA', undefined, error)
  if (code === 'session_expired' || code === 'refresh_token_not_found' || error.status === 401) {
    return new ErrorApp('SESION_EXPIRADA', undefined, error)
  }

  return new ErrorApp('DESCONOCIDO', undefined, error)
}

/** Mensaje en español listo para mostrar en la UI (toasts, formularios, alertas). */
export function mensajeDeError(error: unknown): string {
  return aErrorApp(error).message
}
