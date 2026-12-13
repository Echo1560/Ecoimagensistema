import {
  banderaDe,
  banderaLocal,
  cambiosAGuardar,
  faltantes,
  textoRango,
  type ParametroResultado,
} from './resultados'

function p(o: Partial<ParametroResultado> = {}): ParametroResultado {
  return {
    codigo: 'HGB',
    nombre: 'Hemoglobina',
    tipo: 'NUMERICO',
    decimales: 1,
    opciones: null,
    obligatorio: true,
    unidad: 'g/dL',
    rango_minimo: 12,
    rango_maximo: 16,
    rango_texto: null,
    valor: null,
    fuera_rango: null,
    bandera: null,
    origen: null,
    equipo: null,
    ...o,
  }
}

describe('banderaLocal', () => {
  it('detecta bajo y alto, con coma decimal', () => {
    expect(banderaLocal(p(), '11,5')).toBe('BAJO')
    expect(banderaLocal(p(), '16.5')).toBe('ALTO')
    expect(banderaLocal(p(), '13')).toBeNull()
  })
  it('no evalúa límites ni tipos no numéricos', () => {
    expect(banderaLocal(p(), '<0.5')).toBeNull()
    expect(banderaLocal(p({ tipo: 'TEXTO' }), '5')).toBeNull()
    expect(banderaLocal(p({ tipo: 'OPCION' }), 'Positivo')).toBeNull()
    expect(banderaLocal(p(), '')).toBeNull()
  })
})

describe('banderaDe', () => {
  it('usa la del servidor si el valor no cambió y la local si cambió', () => {
    const q = p({ valor: '13', bandera: 'ANORMAL' })
    expect(banderaDe(q, '13')).toBe('ANORMAL')
    expect(banderaDe(q, '10')).toBe('BAJO')
  })
})

describe('cambiosAGuardar', () => {
  const ps = [p(), p({ codigo: 'WBC', valor: '7' })]
  it('envía solo lo cambiado y un borrado como cadena vacía', () => {
    expect(cambiosAGuardar(ps, { HGB: '13', WBC: '' })).toEqual([
      { codigo: 'HGB', valor: '13' },
      { codigo: 'WBC', valor: '' },
    ])
  })
  it('con todos reenvía los que tienen valor', () => {
    expect(cambiosAGuardar(ps, { HGB: '', WBC: '7' }, true)).toEqual([
      { codigo: 'WBC', valor: '7' },
    ])
  })
})

describe('faltantes y textoRango', () => {
  it('lista obligatorios vacíos', () => {
    expect(faltantes([p(), p({ codigo: 'X', obligatorio: false })], {})).toHaveLength(1)
    expect(faltantes([p()], { HGB: '13' })).toHaveLength(0)
  })
  it('arma el texto del rango', () => {
    expect(textoRango(p())).toBe('12 – 16')
    expect(textoRango(p({ rango_maximo: null }))).toBe('≥ 12')
    expect(textoRango(p({ rango_minimo: null }))).toBe('≤ 16')
    expect(textoRango(p({ rango_texto: 'Negativo' }))).toBe('Negativo')
    expect(textoRango(p({ rango_minimo: null, rango_maximo: null }))).toBe('—')
  })
})
