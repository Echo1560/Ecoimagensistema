import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { AuthContext, type EstadoAuth } from '@/features/auth/auth-context'
import type { Perfil } from '@/features/auth/permisos'
import { ErrorApp } from '@/lib/errores'
import { DATOS_CENTRO_INICIALES } from './api'
import { DatosCentroPage } from './DatosCentroPage'

const api = vi.hoisted(() => ({
  obtenerDatosCentro: vi.fn(),
  actualizarDatosCentro: vi.fn(),
  subirLogo: vi.fn(),
}))
vi.mock('./api', async (importar) => ({
  ...(await importar<typeof import('./api')>()),
  ...api,
}))

function dibujar(rol: string) {
  const perfil = {
    id: 'u1',
    nombre: 'Prueba',
    rol,
    area: rol === 'tecnico' ? 'LAB' : null,
    registro_profesional: null,
    activo: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  } as Perfil
  const valor: EstadoAuth = {
    cargando: false,
    perfil,
    iniciarSesion: vi.fn(),
    cerrarSesion: vi.fn(),
  }
  render(
    <AuthContext.Provider value={valor}>
      <DatosCentroPage />
    </AuthContext.Provider>,
  )
}

beforeEach(() => {
  api.obtenerDatosCentro.mockResolvedValue(DATOS_CENTRO_INICIALES)
  api.actualizarDatosCentro.mockImplementation(async (c: Record<string, string | null>) => ({
    ...DATOS_CENTRO_INICIALES,
    ...c,
    ruc: c.ruc || null,
  }))
})

describe('DatosCentroPage', () => {
  it('el dueño edita y guarda los datos; la vista previa los muestra', async () => {
    dibujar('dueno')
    const nombre = await screen.findByLabelText('Nombre comercial')
    expect(nombre).toHaveValue('Ecoimagen Rocafuerte')
    fireEvent.change(screen.getByLabelText('RUC (13 dígitos, opcional)'), {
      target: { value: '0999999999001' },
    })
    expect(screen.getByLabelText('Vista previa del membrete')).toHaveTextContent(
      'RUC 0999999999001',
    )
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() =>
      expect(api.actualizarDatosCentro).toHaveBeenCalledWith(
        expect.objectContaining({
          nombre_comercial: 'Ecoimagen Rocafuerte',
          ruc: '0999999999001',
          logo_ruta: null,
        }),
      ),
    )
    expect(api.subirLogo).not.toHaveBeenCalled()
  })

  it('sube el logo elegido antes de guardar', async () => {
    api.subirLogo.mockResolvedValue('logo/11111111-1111-4111-8111-111111111111.png')
    dibujar('admin')
    await screen.findByLabelText('Nombre comercial')
    const archivo = new File(['<svg/>'], 'logo.svg', { type: 'image/svg+xml' })
    fireEvent.change(screen.getByLabelText(/Subir logo/), { target: { files: [archivo] } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(api.subirLogo).toHaveBeenCalledWith(archivo))
    expect(api.actualizarDatosCentro).toHaveBeenCalledWith(
      expect.objectContaining({ logo_ruta: 'logo/11111111-1111-4111-8111-111111111111.png' }),
    )
  })

  it('rechaza un logo de otro tipo sin subirlo', async () => {
    dibujar('admin')
    await screen.findByLabelText('Nombre comercial')
    const archivo = new File(['x'], 'logo.gif', { type: 'image/gif' })
    fireEvent.change(screen.getByLabelText(/Subir logo/), { target: { files: [archivo] } })
    expect(screen.getByRole('alert')).toHaveTextContent('PNG, JPG o SVG')
  })

  it('muestra el error de la RPC', async () => {
    api.actualizarDatosCentro.mockRejectedValue(
      new ErrorApp('DATO_INVALIDO', 'El RUC debe tener 13 dígitos.'),
    )
    dibujar('admin')
    await screen.findByLabelText('Nombre comercial')
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('El RUC debe tener 13 dígitos.')
  })

  it.each(['recepcion', 'tecnico'])('%s solo puede leer', async (rol) => {
    dibujar(rol)
    expect(await screen.findByLabelText('Nombre comercial')).toHaveAttribute('readonly')
    expect(screen.queryByRole('button', { name: 'Guardar' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/Subir logo/)).not.toBeInTheDocument()
    expect(screen.getByText(/Solo el Administrador o el Dueño/)).toBeInTheDocument()
  })
})
