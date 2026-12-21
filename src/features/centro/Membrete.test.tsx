import { render, screen } from '@testing-library/react'
import { DATOS_CENTRO_INICIALES, type DatosCentro } from './api'
import { Membrete } from './Membrete'

vi.mock('@/lib/supabase', () => ({
  clienteSupabase: () => ({
    storage: {
      from: (b: string) => ({
        getPublicUrl: (r: string) => ({ data: { publicUrl: `http://local/${b}/${r}` } }),
      }),
    },
  }),
  llamarRpc: vi.fn(),
}))

const COMPLETOS: DatosCentro = {
  nombre_comercial: 'Centro Ficticio',
  razon_social: 'Centro Ficticio S.A.',
  ruc: '0999999999001',
  direccion: 'Av. Ficticia 123',
  telefonos: '05 000 0000',
  correo: 'centro@ejemplo.test',
  logo_ruta: 'logo/11111111-1111-4111-8111-111111111111.png',
  logo_mono_ruta: 'logo/11111111-1111-4111-8111-111111111111-mono.png',
}

describe('Membrete', () => {
  it('con los datos iniciales solo muestra el nombre de siempre, sin logo', () => {
    const { container } = render(<Membrete variante="ticket" />)
    expect(container).toHaveTextContent(/^Ecoimagen Rocafuerte$/)
    expect(container.querySelector('img')).toBeNull()
    expect(DATOS_CENTRO_INICIALES.nombre_comercial).toBe('Ecoimagen Rocafuerte')
  })

  it('muestra todos los datos y el logo en blanco y negro en el ticket', () => {
    const { container } = render(<Membrete datos={COMPLETOS} variante="ticket" />)
    expect(screen.getByText('Centro Ficticio')).toBeInTheDocument()
    expect(screen.getByText('Centro Ficticio S.A.')).toBeInTheDocument()
    expect(screen.getByText('RUC 0999999999001')).toBeInTheDocument()
    expect(screen.getByText('Av. Ficticia 123')).toBeInTheDocument()
    expect(screen.getByText('05 000 0000 · centro@ejemplo.test')).toBeInTheDocument()
    expect(container.querySelector('img')).toHaveAttribute(
      'src',
      'http://local/centro/logo/11111111-1111-4111-8111-111111111111-mono.png',
    )
  })

  it('usa el logo a color en A4', () => {
    const { container } = render(<Membrete datos={COMPLETOS} variante="a4" />)
    expect(container.querySelector('img')).toHaveAttribute(
      'src',
      'http://local/centro/logo/11111111-1111-4111-8111-111111111111.png',
    )
  })
})
