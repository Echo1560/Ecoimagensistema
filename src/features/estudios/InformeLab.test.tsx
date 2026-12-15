import { render, screen } from '@testing-library/react'
import { InformeLab } from './InformeLab'
import type { ResultadosEstudio } from './resultados'
import type { CabeceraEstudio } from './resultadosApi'

const cabecera: CabeceraEstudio = {
  id: 1,
  estado: 'COMPLETADO',
  area: 'LAB',
  servicio: 'Hematología',
  ordenCodigo: 'ORD-1',
  paciente: {
    nombre: 'Ficticio Paciente',
    identificacion: '0000000000',
    sexo: 'Femenino',
    edad: '30 años',
  },
}

function datos(o: Partial<ResultadosEstudio> = {}): ResultadosEstudio {
  return {
    estudio_id: 1,
    estado: 'COMPLETADO',
    version: 1,
    version_vigente: 1,
    version_borrador: null,
    motivo_correccion: null,
    validado_at: '2026-12-10T15:00:00Z',
    validado_nombre: 'Técnica Ficticia',
    validado_registro: 'REG-123',
    versiones: [],
    parametros: [
      {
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
        valor: '10.5',
        fuera_rango: true,
        bandera: 'BAJO',
        origen: null,
        equipo: null,
      },
      {
        codigo: 'WBC',
        nombre: 'Leucocitos',
        tipo: 'NUMERICO',
        decimales: 1,
        opciones: null,
        obligatorio: true,
        unidad: 'x10^3/uL',
        rango_minimo: 4,
        rango_maximo: 10,
        rango_texto: null,
        valor: '7',
        fuera_rango: false,
        bandera: null,
        origen: null,
        equipo: null,
      },
    ],
    ...o,
  }
}

describe('InformeLab', () => {
  it('lleva la leyenda CONFIDENCIAL antes del encabezado', () => {
    render(<InformeLab cabecera={cabecera} datos={datos()} />)
    expect(screen.getByTestId('leyenda-confidencial')).toHaveTextContent('CONFIDENCIAL')
  })

  it('marca el valor fuera de rango y muestra validador y registro', () => {
    render(<InformeLab cabecera={cabecera} datos={datos()} />)
    const fila = screen.getByText('Hemoglobina').closest('tr')!
    expect(fila).toHaveAttribute('data-fuera-rango', 'true')
    expect(fila).toHaveTextContent('10.5 * Bajo')
    expect(screen.getByText('Leucocitos').closest('tr')).toHaveAttribute(
      'data-fuera-rango',
      'false',
    )
    expect(screen.getByText('Técnica Ficticia')).toBeInTheDocument()
    expect(screen.getByText(/REG-123/)).toBeInTheDocument()
    expect(screen.queryByText(/INFORME CORREGIDO/)).toBeNull()
  })
  it('indica la versión corregida con su motivo', () => {
    render(
      <InformeLab
        cabecera={cabecera}
        datos={datos({ version: 2, motivo_correccion: 'Error de digitación' })}
      />,
    )
    expect(screen.getByText(/INFORME CORREGIDO — versión 2/)).toHaveTextContent(
      'Error de digitación',
    )
  })
})
