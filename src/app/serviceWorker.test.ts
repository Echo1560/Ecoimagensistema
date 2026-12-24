import codigoSw from '../../public/sw.js?raw'
import { describe, expect, it } from 'vitest'

// Carga public/sw.js tal cual y prueba su regla de caché: nunca API ni datos clínicos.
const ORIGEN = 'https://demo.ecoimagen.test'
type Peticion = { method: string; url: string; destination: string; headers: Headers }
const esCacheable = new Function(
  'URL',
  `${codigoSw}
return esCacheable`,
)(URL) as (p: Peticion, origen: string) => boolean

function peticion(
  ruta: string,
  o: Partial<Peticion> & { cabeceras?: Record<string, string> } = {},
) {
  return {
    method: o.method ?? 'GET',
    url: o.url ?? `${ORIGEN}${ruta}`,
    destination: o.destination ?? '',
    headers: new Headers(o.cabeceras),
  }
}

describe('service worker: esCacheable', () => {
  it.each([
    '/rest/v1/pacientes',
    '/auth/v1/token',
    '/storage/v1/object/x',
    '/functions/v1/f',
    '/realtime/v1/ws',
  ])('no cachea %s aunque sea un script', (ruta) => {
    expect(esCacheable(peticion(ruta, { destination: 'script' }), ORIGEN)).toBe(false)
  })

  it('no cachea la API bajo un base path (GitHub Pages)', () => {
    expect(esCacheable(peticion('/repo/rest/v1/pacientes'), ORIGEN)).toBe(false)
  })

  it('no cachea peticiones que no son GET', () => {
    expect(esCacheable(peticion('/assets/a.js', { method: 'POST' }), ORIGEN)).toBe(false)
  })

  it('no cachea otro origen', () => {
    expect(esCacheable(peticion('', { url: 'https://otro.test/assets/a.js' }), ORIGEN)).toBe(false)
  })

  it.each(['authorization', 'apikey'])('no cachea peticiones con cabecera %s', (cab) => {
    expect(esCacheable(peticion('/assets/a.js', { cabeceras: { [cab]: 'x' } }), ORIGEN)).toBe(false)
  })

  it('cachea /assets/ e /iconos/', () => {
    expect(esCacheable(peticion('/assets/index-abc.js'), ORIGEN)).toBe(true)
    expect(esCacheable(peticion('/iconos/icono-192.png'), ORIGEN)).toBe(true)
  })

  it('cachea scripts, estilos y fuentes propios', () => {
    for (const destination of ['script', 'style', 'font']) {
      expect(esCacheable(peticion('/x', { destination }), ORIGEN)).toBe(true)
    }
  })

  it('no cachea un JSON propio cualquiera', () => {
    expect(esCacheable(peticion('/datos.json', { destination: 'empty' }), ORIGEN)).toBe(false)
  })
})
