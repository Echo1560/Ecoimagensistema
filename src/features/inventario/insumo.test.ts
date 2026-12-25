import { describe, expect, it } from 'vitest'

import { validarInsumo, type FormularioInsumo } from './insumo'

const form = (cambios: Partial<FormularioInsumo> = {}): FormularioInsumo => ({
  id: null,
  codigo: '',
  nombre: 'Gel conductor',
  categoria: 'ASEO_GENERAL',
  unidad: 'mL',
  area: 'ECO',
  stockMinimo: '',
  controlaCaducidad: true,
  ...cambios,
})

const existente = (insumo_id: number, codigo: string, nombre = `Insumo ${insumo_id}`) => ({
  insumo_id,
  codigo,
  nombre,
  area: 'ECO' as string | null,
  activo: true,
})

describe('validarInsumo: datos que se guardan', () => {
  it('recorta espacios, pasa el código a mayúsculas y deja el área vacía como general', () => {
    const { datos, errores } = validarInsumo(
      form({ codigo: ' gel-1 ', nombre: '  Gel   conductor ', unidad: ' mL ', area: '' }),
      [],
    )
    expect(errores).toEqual({})
    expect(datos).toEqual({
      codigo: 'GEL-1',
      nombre: 'Gel conductor',
      categoria: 'ASEO_GENERAL',
      unidad: 'mL',
      area: null,
      stock_minimo: 0,
      controla_caducidad: true,
    })
  })
})

describe('validarInsumo: código automático', () => {
  it('empieza en INS-0001', () => {
    expect(validarInsumo(form(), []).datos.codigo).toBe('INS-0001')
  })

  it('sigue al mayor INS-n, no llena huecos y no mira otros códigos', () => {
    const { datos } = validarInsumo(form(), [
      existente(1, 'INS-0007'),
      existente(2, 'INS-0002'),
      existente(3, 'GEL-9999'),
    ])
    expect(datos.codigo).toBe('INS-0008')
  })

  it('cuenta también los códigos de insumos desactivados', () => {
    const { datos } = validarInsumo(form(), [{ ...existente(1, 'INS-0004'), activo: false }])
    expect(datos.codigo).toBe('INS-0005')
  })

  it('rechaza un código que ya es de otro insumo, aunque se escriba en minúsculas', () => {
    const { errores } = validarInsumo(form({ codigo: 'gel-1' }), [existente(1, 'GEL-1')])
    expect(errores.codigo).toBe('El código GEL-1 ya es de otro insumo.')
  })

  it.each(['A B', '-A', 'A-', 'A--B', 'Ñ1', 'A'.repeat(31)])(
    'rechaza el formato de código %j',
    (codigo) => {
      expect(validarInsumo(form({ codigo }), []).errores.codigo).toBeDefined()
    },
  )
})

describe('validarInsumo: duplicado por nombre y área', () => {
  const lista = [existente(1, 'INS-0001', 'Gel conductor')]

  it('rechaza el mismo nombre en la misma área sin distinguir mayúsculas ni espacios', () => {
    const { errores } = validarInsumo(form({ nombre: ' GEL   Conductor ' }), lista)
    expect(errores.nombre).toBe('Ya existe un insumo con ese nombre y área (INS-0001).')
  })

  it.each(['LAB', ''])('acepta el mismo nombre en otra área (%j)', (area) => {
    expect(validarInsumo(form({ area }), lista).errores).toEqual({})
  })

  it('compara entre sí los insumos generales', () => {
    const { errores } = validarInsumo(form({ area: '' }), [{ ...lista[0]!, area: null }])
    expect(errores.nombre).toContain('INS-0001')
  })

  it('pide activar el que está desactivado en vez de crear otro', () => {
    const { errores } = validarInsumo(form(), [{ ...lista[0]!, activo: false }])
    expect(errores.nombre).toBe(
      'Ya existe un insumo desactivado con ese nombre y área (INS-0001). Actívelo.',
    )
  })

  it('al editar no choca consigo mismo (nombre ni código)', () => {
    const { errores } = validarInsumo(form({ id: 1, codigo: 'INS-0001' }), lista)
    expect(errores).toEqual({})
  })
})

describe('validarInsumo: stock mínimo', () => {
  it.each([
    ['', 0],
    ['0', 0],
    [' 12 ', 12],
    ['2,5', 2.5],
    ['0.125', 0.125],
    ['999999999.999', 999999999.999],
  ])('acepta %j como %d', (stockMinimo, esperado) => {
    const { datos, errores } = validarInsumo(form({ stockMinimo }), [])
    expect(errores).toEqual({})
    expect(datos.stock_minimo).toBe(esperado)
  })

  it.each(['-1', '1.2345', '1000000000', 'abc', '1e3', '1.000,5', '.5'])(
    'rechaza %j',
    (stockMinimo) => {
      expect(validarInsumo(form({ stockMinimo }), []).errores.stockMinimo).toBeDefined()
    },
  )
})

describe('validarInsumo: nombre y unidad', () => {
  it('exige nombre y unidad, sin contar los espacios', () => {
    const { errores } = validarInsumo(form({ nombre: '   ', unidad: ' ' }), [])
    expect(Object.keys(errores).sort()).toEqual(['nombre', 'unidad'])
  })

  it('respeta los largos de la base: 120 el nombre y 20 la unidad', () => {
    const justo = form({ nombre: 'a'.repeat(120), unidad: 'u'.repeat(20) })
    const largo = form({ nombre: 'a'.repeat(121), unidad: 'u'.repeat(21) })
    expect(validarInsumo(justo, []).errores).toEqual({})
    expect(Object.keys(validarInsumo(largo, []).errores).sort()).toEqual(['nombre', 'unidad'])
  })
})
