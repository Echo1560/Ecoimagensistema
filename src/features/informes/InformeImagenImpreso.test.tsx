import { render, screen } from '@testing-library/react'
import { InformeImagenImpreso } from './InformeImagenImpreso'
import type { InformeImagen } from './api'

const cabecera = {
  id: 1,
  estado: 'COMPLETADO',
  area: 'ECO',
  servicio: 'Eco abdominal',
  ordenCodigo: 'OR-77',
  paciente: {
    nombre: 'Ficticia Ana',
    identificacion: '0900000000',
    sexo: 'Femenino',
    edad: '40 años',
  },
}

const informe: InformeImagen = {
  id: 1,
  version: 1,
  estado: 'FIRMADO',
  plantilla_id: null,
  plantilla_nombre: null,
  titulo: 'Ecografía abdominal completa',
  secciones: [{ titulo: 'Hígado', texto: 'Esteatosis leve.' }],
  conclusion: 'Hígado graso grado I.',
  motivo_correccion: null,
  validado_at: '2026-12-21T15:00:00Z',
  validado_nombre: 'Esteban Demo',
  validado_registro: 'REG-1',
}

describe('InformeImagenImpreso', () => {
  it('lleva membrete, CONFIDENCIAL, paciente, secciones, conclusión, firma y registro', () => {
    const { container } = render(<InformeImagenImpreso cabecera={cabecera} informe={informe} />)
    expect(container.querySelector('[data-membrete="a4"]')).not.toBeNull()
    expect(screen.getByTestId('leyenda-confidencial')).toBeTruthy()
    expect(screen.getByText('Ecografía abdominal completa')).toBeTruthy()
    expect(screen.getByText(/Ficticia Ana/)).toBeTruthy()
    expect(screen.getByText('Esteatosis leve.')).toBeTruthy()
    expect(screen.getByText('Hígado graso grado I.')).toBeTruthy()
    expect(screen.getByText('Esteban Demo')).toBeTruthy()
    expect(screen.getByText(/Registro profesional: REG-1/)).toBeTruthy()
    expect(screen.queryByText(/INFORME CORREGIDO/)).toBeNull()
  })

  it('una versión corregida lo dice con el motivo', () => {
    render(
      <InformeImagenImpreso
        cabecera={cabecera}
        informe={{ ...informe, version: 2, motivo_correccion: 'Error de lateralidad' }}
      />,
    )
    expect(
      screen.getByText(/INFORME CORREGIDO — versión 2\. Motivo: Error de lateralidad/),
    ).toBeTruthy()
  })
})
