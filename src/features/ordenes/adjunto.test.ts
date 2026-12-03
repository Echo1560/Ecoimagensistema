import { TAMANO_MAXIMO_ADJUNTO, errorAdjunto, rutaAdjunto } from './adjunto'

const UID = '00000000-0000-4000-c000-000000000002'
const UUID = '6f1d2c3a-4b5e-4f60-8a7b-9c0d1e2f3a4b'

describe('errorAdjunto', () => {
  it('acepta un PDF válido', () => {
    expect(errorAdjunto({ name: 'orden.pdf', type: 'application/pdf', size: 1000 })).toBeNull()
  })

  it('acepta JPG con extensión jpg o jpeg', () => {
    expect(errorAdjunto({ name: 'a.jpg', type: 'image/jpeg', size: 10 })).toBeNull()
    expect(errorAdjunto({ name: 'A.JPEG', type: 'image/jpeg', size: 10 })).toBeNull()
  })

  it('acepta PNG y WEBP', () => {
    expect(errorAdjunto({ name: 'a.png', type: 'image/png', size: 10 })).toBeNull()
    expect(errorAdjunto({ name: 'a.webp', type: 'image/webp', size: 10 })).toBeNull()
  })

  it('rechaza un tipo no permitido', () => {
    expect(errorAdjunto({ name: 'a.exe', type: 'application/x-msdownload', size: 10 })).toMatch(
      /PDF o una imagen/,
    )
    expect(errorAdjunto({ name: 'a.svg', type: 'image/svg+xml', size: 10 })).not.toBeNull()
    expect(errorAdjunto({ name: 'a.pdf', type: '', size: 10 })).not.toBeNull()
  })

  it('rechaza una extensión que no coincide con el tipo', () => {
    expect(errorAdjunto({ name: 'malicioso.exe', type: 'application/pdf', size: 10 })).toMatch(
      /extensión/,
    )
    expect(errorAdjunto({ name: 'sin_extension', type: 'image/png', size: 10 })).toMatch(
      /extensión/,
    )
    expect(errorAdjunto({ name: 'a.png', type: 'image/jpeg', size: 10 })).toMatch(/extensión/)
  })

  it('rechaza un archivo de 0 bytes', () => {
    expect(errorAdjunto({ name: 'a.pdf', type: 'application/pdf', size: 0 })).toBe(
      'El archivo está vacío.',
    )
  })

  it('acepta exactamente 5 MB y rechaza 5 MB + 1 byte', () => {
    expect(
      errorAdjunto({ name: 'a.pdf', type: 'application/pdf', size: TAMANO_MAXIMO_ADJUNTO }),
    ).toBeNull()
    expect(
      errorAdjunto({ name: 'a.pdf', type: 'application/pdf', size: TAMANO_MAXIMO_ADJUNTO + 1 }),
    ).toMatch(/5 MB/)
  })
})

describe('rutaAdjunto', () => {
  it('arma <uid>/<uuid>.<ext> a partir del tipo, no del nombre', () => {
    expect(rutaAdjunto(UID, 'application/pdf', UUID)).toBe(`${UID}/${UUID}.pdf`)
    expect(rutaAdjunto(UID, 'image/jpeg', UUID)).toBe(`${UID}/${UUID}.jpg`)
    expect(rutaAdjunto(UID, 'image/png', UUID)).toBe(`${UID}/${UUID}.png`)
    expect(rutaAdjunto(UID, 'image/webp', UUID)).toBe(`${UID}/${UUID}.webp`)
  })

  it('lanza error con un tipo no permitido', () => {
    expect(() => rutaAdjunto(UID, 'text/html', UUID)).toThrow('Tipo de adjunto no permitido.')
  })
})
