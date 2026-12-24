import { describe, expect, it } from 'vitest'
import { coincide, normalizar } from './busqueda'

describe('normalizar', () => {
  it('quita tildes, mayúsculas y espacios a los lados', () => {
    expect(normalizar('  JOSÉ Ibáñez ')).toBe('jose ibanez')
    // Tilde ya descompuesta (e + U+0301), como la escriben algunos teclados.
    expect(normalizar('Jose\u0301')).toBe('jose')
  })
})

describe('coincide', () => {
  it('ignora tildes y mayúsculas en ambos sentidos', () => {
    expect(coincide('jose', 'José Pérez')).toBe(true)
    expect(coincide('JOSÉ', 'jose perez')).toBe(true)
    expect(coincide('maria', 'José Pérez')).toBe(false)
  })

  it('busca en cualquiera de los textos y admite los vacíos', () => {
    expect(coincide('quimica', null, undefined, 'Química sanguínea')).toBe(true)
    expect(coincide('quimica', null, undefined)).toBe(false)
  })

  it('una búsqueda vacía o de espacios deja pasar todo', () => {
    expect(coincide('  ', null)).toBe(true)
  })
})
