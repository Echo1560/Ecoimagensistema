import { mensajeResultados, mensajeTurno, normalizarCelularEC, urlWhatsApp } from './whatsapp'

describe('normalizarCelularEC', () => {
  it.each(['0991234567', '+593991234567', '593 99-123-4567', '00593991234567', '(099) 123 4567'])(
    'normaliza %s a 593991234567',
    (entrada) => {
      expect(normalizarCelularEC(entrada)).toBe('593991234567')
    },
  )

  it.each(['+573001234567', '022345678', '09912345678', '099123456', '', 'abc'])(
    'devuelve null para %s',
    (entrada) => {
      expect(normalizarCelularEC(entrada)).toBeNull()
    },
  )
})

describe('urlWhatsApp', () => {
  it('arma la URL de wa.me con el mensaje codificado', () => {
    expect(urlWhatsApp('0991234567', 'Hola & adiós, ¿ñandú?')).toBe(
      `https://wa.me/593991234567?text=${encodeURIComponent('Hola & adiós, ¿ñandú?')}`,
    )
  })

  it('codifica &, ñ y ? para que no rompan la consulta', () => {
    const url = urlWhatsApp('0991234567', 'a&b ñ?')!
    expect(url).toContain('text=a%26b%20%C3%B1%3F')
  })

  it('devuelve null si el celular no es válido', () => {
    expect(urlWhatsApp('022345678', 'Hola')).toBeNull()
  })
})

describe('mensajes', () => {
  it('mensajeTurno lista el turno de cada área', () => {
    const m = mensajeTurno('Ana Pérez', 'ORD-000001', [
      { codigo: 'LAB-003', nombreArea: 'Laboratorio' },
      { codigo: 'ECO-001', nombreArea: 'Ecografía' },
    ])
    expect(m).toContain('Hola Ana Pérez')
    expect(m).toContain(
      'Su orden ORD-000001: Laboratorio: turno LAB-003; Ecografía: turno ECO-001.',
    )
  })

  it('mensajeResultados incluye la orden y el enlace', () => {
    const m = mensajeResultados('Ana Pérez', 'ORD-000001', 'https://x.test/#/r/tok')
    expect(m).toContain('orden ORD-000001')
    expect(m).toContain('(vale 7 días): https://x.test/#/r/tok')
  })
})
