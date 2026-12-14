import { mensajeEstado, tokenValido, urlEnlaceResultado } from './api'

describe('enlace de resultados · utilidades', () => {
  it('urlEnlaceResultado arma <app>/#/r/<token> con la ruta actual (GitHub Pages o local)', () => {
    const ubicacion = {
      origin: 'https://usuario.github.io',
      pathname: '/Ecoimagensistema/',
    } as Location
    expect(urlEnlaceResultado('a'.repeat(64), ubicacion)).toBe(
      `https://usuario.github.io/Ecoimagensistema/#/r/${'a'.repeat(64)}`,
    )
  })

  it('tokenValido exige 64 hexadecimales en minúsculas', () => {
    expect(tokenValido('0123456789abcdef'.repeat(4))).toBe(true)
    expect(tokenValido('0123456789ABCDEF'.repeat(4))).toBe(false)
    expect(tokenValido(undefined)).toBe(false)
  })

  it('mensajes en español para cada estado', () => {
    expect(mensajeEstado({ estado: 'VENCIDO' })).toBe('Enlace vencido, acérquese al centro.')
    expect(mensajeEstado({ estado: 'BLOQUEADO' })).toContain('Acérquese al centro')
    expect(mensajeEstado({ estado: 'FECHA_INCORRECTA', intentos_restantes: 1 })).toContain(
      'Le queda 1 intento',
    )
    expect(mensajeEstado({ estado: 'NO_ENCONTRADO' })).toContain('no es válido')
  })
})
