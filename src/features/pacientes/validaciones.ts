/**
 * Validaciones de paciente en el cliente. Replican las reglas de SQL (M1-01,
 * `app.cedula_valida` y `app.tg_paciente_validar`) solo para avisar junto al
 * campo antes de enviar; la fuente de verdad sigue siendo la base de datos.
 */

export type TipoIdentificacion = 'CEDULA' | 'PASAPORTE' | 'OTRO'

export const ETIQUETA_TIPO: Record<TipoIdentificacion, string> = {
  CEDULA: 'Cédula',
  PASAPORTE: 'Pasaporte',
  OTRO: 'Otro (menor sin cédula)',
}

export function normalizarIdentificacion(valor: string): string {
  return valor.replace(/\s/g, '').toUpperCase()
}

export function normalizarTelefono(valor: string): string {
  return valor.replace(/[\s().-]/g, '')
}

/** Cédula ecuatoriana de persona natural: 10 dígitos, provincia, tercer dígito y módulo 10. */
export function cedulaValida(cedula: string): boolean {
  if (!/^[0-9]{10}$/.test(cedula)) return false
  const provincia = Number(cedula.slice(0, 2))
  if (!((provincia >= 1 && provincia <= 24) || provincia === 30)) return false
  if (Number(cedula[2]) > 5) return false
  let suma = 0
  for (let i = 0; i < 9; i++) {
    let d = Number(cedula[i]) * (i % 2 === 0 ? 2 : 1)
    if (d > 9) d -= 9
    suma += d
  }
  return (10 - (suma % 10)) % 10 === Number(cedula[9])
}

/** Mensaje de error de la identificación, o '' si es válida. */
export function errorIdentificacion(tipo: TipoIdentificacion, valor: string): string {
  const id = normalizarIdentificacion(valor)
  if (id === '') return 'Ingrese la identificación del paciente.'
  if (tipo === 'CEDULA') {
    return cedulaValida(id)
      ? ''
      : 'La cédula no es válida. Revise que tenga 10 dígitos y que el último (verificador) sea correcto.'
  }
  if (tipo === 'PASAPORTE') {
    return /^[A-Z0-9]{5,20}$/.test(id)
      ? ''
      : 'El pasaporte debe tener entre 5 y 20 letras o números, sin símbolos.'
  }
  return /^[A-Z0-9]+(-[A-Z0-9]+)*$/.test(id) && id.length <= 30
    ? ''
    : 'La identificación solo puede tener letras, números y guiones (p. ej. 1710034065-1), hasta 30 caracteres.'
}

export function errorTelefono(valor: string): string {
  const t = normalizarTelefono(valor)
  if (t === '') return 'El teléfono del paciente es obligatorio.'
  return /^(09[0-9]{8}|\+[1-9][0-9]{7,14})$/.test(t)
    ? ''
    : 'El teléfono debe ser un celular de 10 dígitos que empiece con 09, o un número internacional que empiece con +.'
}

export function errorCorreo(valor: string): string {
  const c = valor.trim()
  if (c === '') return ''
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c) && c.length <= 120
    ? ''
    : 'El correo electrónico no es válido.'
}

/** `hoy` en formato AAAA-MM-DD (se inyecta para poder probar). */
export function errorFechaNacimiento(valor: string, hoy: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valor)) return 'Indique la fecha de nacimiento.'
  if (valor < '1900-01-01' || valor > hoy) return 'La fecha de nacimiento no es válida.'
  return ''
}

/** Propone el tipo de identificación según lo que escribió Recepción en el buscador. */
export function tipoSugerido(texto: string): TipoIdentificacion {
  const t = normalizarIdentificacion(texto)
  if (/^[0-9]{10}$/.test(t)) return 'CEDULA'
  if (/^[0-9]+-[0-9]+$/.test(t)) return 'OTRO'
  if (/^[A-Z0-9]{5,20}$/.test(t) && /[A-Z]/.test(t)) return 'PASAPORTE'
  return 'CEDULA'
}

/** ¿Lo escrito parece una identificación (una sola palabra con algún dígito)? */
export function pareceIdentificacion(texto: string): boolean {
  const t = texto.trim()
  return t !== '' && !/\s/.test(t) && /[0-9]/.test(t)
}
