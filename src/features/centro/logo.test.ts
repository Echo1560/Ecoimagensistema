import { aMonocromo, errorArchivoLogo, medidasLogo } from './logo'

describe('errorArchivoLogo', () => {
  it('acepta PNG, JPG y SVG', () => {
    for (const type of ['image/png', 'image/jpeg', 'image/svg+xml']) {
      expect(errorArchivoLogo({ name: 'logo', type, size: 1000 })).toBeNull()
    }
  })

  it('rechaza otros tipos, archivos vacíos y de más de 2 MB', () => {
    expect(errorArchivoLogo({ name: 'logo.gif', type: 'image/gif', size: 10 })).toMatch(
      /PNG, JPG o SVG/,
    )
    expect(errorArchivoLogo({ name: 'logo.png', type: 'image/png', size: 0 })).toMatch(/vacío/)
    expect(
      errorArchivoLogo({ name: 'logo.png', type: 'image/png', size: 3 * 1024 * 1024 }),
    ).toMatch(/2 MB/)
  })
})

describe('medidasLogo', () => {
  it('reduce el lado mayor a 600 px conservando la proporción', () => {
    expect(medidasLogo(1200, 600)).toEqual({ ancho: 600, alto: 300 })
  })
  it('no agranda un logo pequeño', () => {
    expect(medidasLogo(200, 100)).toEqual({ ancho: 200, alto: 100 })
  })
})

describe('aMonocromo', () => {
  it('pasa lo oscuro a negro, lo claro y lo transparente a blanco, todo opaco', () => {
    const px = new Uint8ClampedArray([
      20,
      30,
      40,
      255, // oscuro → negro
      240,
      240,
      240,
      255, // claro → blanco
      0,
      0,
      0,
      0, // transparente → blanco (papel)
      200,
      0,
      0,
      255, // rojo intenso → negro (luminancia baja)
    ])
    expect(Array.from(aMonocromo(px))).toEqual([
      0, 0, 0, 255, 255, 255, 255, 255, 255, 255, 255, 255, 0, 0, 0, 255,
    ])
  })
})
