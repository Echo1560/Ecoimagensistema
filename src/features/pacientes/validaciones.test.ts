import {
  cedulaValida,
  errorCorreo,
  errorFechaNacimiento,
  errorIdentificacion,
  errorTelefono,
  normalizarIdentificacion,
  normalizarTelefono,
  pareceIdentificacion,
  tipoSugerido,
} from './validaciones'

/** Cédula con el verificador correcto a partir de sus 9 primeros dígitos (módulo 10). */
function conVerificador(nueve: string): string {
  let suma = 0
  for (let i = 0; i < 9; i++) {
    let d = Number(nueve[i]) * (i % 2 === 0 ? 2 : 1)
    if (d > 9) d -= 9
    suma += d
  }
  return nueve + String((10 - (suma % 10)) % 10)
}

// Mismos casos que supabase/tests/05_paciente_test.sql (app.cedula_valida).
describe('cedulaValida', () => {
  it.each([
    ['1710034065', 'cédula válida'],
    ['0953884756', 'provincia 09 (Guayas)'],
    ['3050000003', 'provincia 30 (ecuatorianos en el exterior)'],
  ])('acepta %s (%s)', (cedula) => {
    expect(cedulaValida(cedula)).toBe(true)
  })

  it.each([
    ['1710034064', 'dígito verificador incorrecto'],
    ['2510034069', 'provincia 25'],
    ['0010034065', 'provincia 00'],
    ['3110034065', 'provincia 31'],
    ['1760034069', 'tercer dígito 6'],
    ['171003406', '9 dígitos'],
    ['17100340651', '11 dígitos'],
    ['17100340A5', 'con letras'],
    ['', 'vacía'],
  ])('rechaza %s (%s)', (cedula) => {
    expect(cedulaValida(cedula)).toBe(false)
  })

  it('acepta el tercer dígito 5 y rechaza el 6 aunque el verificador sea correcto', () => {
    expect(cedulaValida(conVerificador('175000000'))).toBe(true)
    expect(cedulaValida(conVerificador('176000000'))).toBe(false)
  })

  it('acepta las provincias 01 y 24 y rechaza la 25 con verificador correcto', () => {
    expect(cedulaValida(conVerificador('010000000'))).toBe(true)
    expect(cedulaValida(conVerificador('240000000'))).toBe(true)
    expect(cedulaValida(conVerificador('250000000'))).toBe(false)
  })
})

describe('errorIdentificacion', () => {
  it.each(['CEDULA', 'PASAPORTE', 'OTRO'] as const)(
    '%s: pide la identificación si está vacía',
    (tipo) => {
      expect(errorIdentificacion(tipo, '  ')).toBe('Ingrese la identificación del paciente.')
    },
  )

  it('CEDULA: acepta una válida aunque tenga espacios', () => {
    expect(errorIdentificacion('CEDULA', ' 1710 034065 ')).toBe('')
  })

  it('CEDULA: rechaza el verificador incorrecto con mensaje en español', () => {
    expect(errorIdentificacion('CEDULA', '1710034064')).toMatch(/^La cédula no es válida/)
  })

  it('PASAPORTE: acepta alfanumérico de 5 a 20 sin validar módulo 10', () => {
    expect(errorIdentificacion('PASAPORTE', 'ab12345')).toBe('')
    expect(errorIdentificacion('PASAPORTE', 'A'.repeat(20))).toBe('')
    expect(errorIdentificacion('PASAPORTE', '1234567890')).toBe('')
  })

  it.each(['AB12', 'A'.repeat(21), 'AB#12', 'AB-123'])('PASAPORTE: rechaza %s', (valor) => {
    expect(errorIdentificacion('PASAPORTE', valor)).toMatch(/^El pasaporte debe tener/)
  })

  it('OTRO: acepta la cédula del representante con sufijo', () => {
    expect(errorIdentificacion('OTRO', '1710034065-1')).toBe('')
    expect(errorIdentificacion('OTRO', 'A1')).toBe('')
    expect(errorIdentificacion('OTRO', 'A'.repeat(30))).toBe('')
  })

  it.each(['1710034065-', '-1', '1710034065--1', 'AB#1', 'A'.repeat(31)])(
    'OTRO: rechaza %s',
    (valor) => {
      expect(errorIdentificacion('OTRO', valor)).toMatch(/^La identificación solo puede tener/)
    },
  )
})

describe('errorTelefono', () => {
  it.each(['0991234567', '099 123 4567', '(099) 123-4567', '+593991234567', '+12025550123'])(
    'acepta %s',
    (valor) => {
      expect(errorTelefono(valor)).toBe('')
    },
  )

  it('es obligatorio', () => {
    expect(errorTelefono('')).toBe('El teléfono del paciente es obligatorio.')
    expect(errorTelefono('  ')).toBe('El teléfono del paciente es obligatorio.')
  })

  it.each(['099123456', '09912345678', '0291234567', 'abcdefghij', '+0123456789', '+1234567'])(
    'rechaza %s',
    (valor) => {
      expect(errorTelefono(valor)).toMatch(/^El teléfono debe ser un celular/)
    },
  )

  it('el internacional admite hasta 15 dígitos', () => {
    expect(errorTelefono('+' + '1'.repeat(15))).toBe('')
    expect(errorTelefono('+' + '1'.repeat(16))).not.toBe('')
  })
})

describe('errorCorreo', () => {
  it('es opcional', () => {
    expect(errorCorreo('')).toBe('')
    expect(errorCorreo('   ')).toBe('')
  })

  it('acepta un correo normal', () => {
    expect(errorCorreo('Prueba.Nunez@Ejemplo.TEST')).toBe('')
  })

  it.each(['sin-arroba', 'a@b', 'a b@c.d', '@x.com', `${'a'.repeat(120)}@x.com`])(
    'rechaza %s',
    (valor) => {
      expect(errorCorreo(valor)).toBe('El correo electrónico no es válido.')
    },
  )
})

describe('errorFechaNacimiento', () => {
  const hoy = '2026-11-28'

  it('acepta una fecha pasada, hoy y el límite de 1900-01-01', () => {
    expect(errorFechaNacimiento('1990-03-15', hoy)).toBe('')
    expect(errorFechaNacimiento(hoy, hoy)).toBe('')
    expect(errorFechaNacimiento('1900-01-01', hoy)).toBe('')
  })

  it('pide la fecha si falta o tiene otro formato', () => {
    expect(errorFechaNacimiento('', hoy)).toBe('Indique la fecha de nacimiento.')
    expect(errorFechaNacimiento('15/03/1990', hoy)).toBe('Indique la fecha de nacimiento.')
  })

  it('rechaza una fecha futura o anterior a 1900', () => {
    expect(errorFechaNacimiento('2026-11-29', hoy)).toBe('La fecha de nacimiento no es válida.')
    expect(errorFechaNacimiento('1899-12-31', hoy)).toBe('La fecha de nacimiento no es válida.')
  })
})

describe('tipoSugerido', () => {
  it.each([
    ['1710034065', 'CEDULA'],
    ['1710034065-1', 'OTRO'],
    ['ab12345', 'PASAPORTE'],
    ['AB12345', 'PASAPORTE'],
    ['12345', 'CEDULA'],
    ['171003406', 'CEDULA'],
    ['', 'CEDULA'],
    ['1710 034065', 'CEDULA'],
  ])('«%s» → %s', (texto, esperado) => {
    expect(tipoSugerido(texto)).toBe(esperado)
  })
})

describe('pareceIdentificacion', () => {
  it.each(['1710034065', '1710034065-1', 'AB12345', '12'])('«%s» sí', (texto) => {
    expect(pareceIdentificacion(texto)).toBe(true)
  })

  it.each(['', '   ', 'Núñez', 'Núñez Ficticio', 'Núñez 2', '1710 034065'])('«%s» no', (texto) => {
    expect(pareceIdentificacion(texto)).toBe(false)
  })
})

describe('normalización', () => {
  it('identificación: sin espacios y en mayúsculas', () => {
    expect(normalizarIdentificacion(' ab 12 3 ')).toBe('AB123')
  })

  it('teléfono: sin espacios, paréntesis, puntos ni guiones', () => {
    expect(normalizarTelefono('(099) 123-4567')).toBe('0991234567')
    expect(normalizarTelefono('+593 99.123.4567')).toBe('+593991234567')
  })
})
