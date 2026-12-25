import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { AuthContext, type EstadoAuth } from '@/features/auth/auth-context'
import type { Perfil } from '@/features/auth/permisos'
import { ErrorApp } from '@/lib/errores'
import { UsuariosPage } from './UsuariosPage'

const api = vi.hoisted(() => ({
  listarUsuarios: vi.fn(),
  listarAreas: vi.fn(),
  administrarUsuario: vi.fn(),
  eliminarUsuario: vi.fn(),
  listarCorreos: vi.fn(),
}))
vi.mock('./api', () => api)

const perfil = (id: string, nombre: string, extra: Partial<Perfil> = {}) =>
  ({ id, nombre, rol: 'recepcion', area: null, activo: true, ...extra }) as Perfil

async function montar(yo = perfil('u1', 'Ana Admin', { rol: 'admin' })) {
  const valor: EstadoAuth = {
    cargando: false,
    perfil: yo,
    iniciarSesion: vi.fn(),
    cerrarSesion: vi.fn(),
  }
  render(
    <AuthContext.Provider value={valor}>
      <UsuariosPage />
    </AuthContext.Provider>,
  )
  await screen.findByText('Rosa Recepción')
}

beforeEach(() => {
  vi.resetAllMocks()
  api.listarUsuarios.mockResolvedValue([
    perfil('u1', 'Ana Admin', { rol: 'admin' }),
    perfil('u2', 'Rosa Recepción'),
    perfil('u3', 'Luis Lab', { rol: 'tecnico', area: 'LAB', activo: false }),
  ])
  api.listarAreas.mockResolvedValue([{ codigo: 'LAB', nombre: 'Laboratorio' }])
  api.administrarUsuario.mockResolvedValue(undefined)
  api.listarCorreos.mockResolvedValue({ u2: 'rosa@ejemplo.test' })
})

describe('UsuariosPage', () => {
  it('desactivar pide confirmación, avisa que perderá el acceso y solo entonces actúa', async () => {
    await montar()
    const boton = screen.getByRole('button', { name: 'Desactivar a Rosa Recepción' })
    fireEvent.click(boton)
    const dialogo = screen.getByRole('alertdialog', { name: '¿Desactivar a Rosa Recepción?' })
    expect(dialogo).toHaveTextContent('Perderá el acceso')
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Cancelar' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(api.administrarUsuario).not.toHaveBeenCalled()

    fireEvent.click(boton)
    fireEvent.click(screen.getByRole('button', { name: 'Sí, desactivar' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(api.administrarUsuario).toHaveBeenCalledExactlyOnceWith({
      accion: 'desactivar',
      id: 'u2',
    })
  })

  it('si falla al desactivar, el error queda en el diálogo', async () => {
    api.administrarUsuario.mockRejectedValue(new ErrorApp('SIN_CONEXION', 'Sin conexión'))
    await montar()
    fireEvent.click(screen.getByRole('button', { name: 'Desactivar a Rosa Recepción' }))
    fireEvent.click(screen.getByRole('button', { name: 'Sí, desactivar' }))
    const dialogo = await screen.findByRole('alertdialog')
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent('Sin conexión')
  })

  it('activar se hace al momento; nadie puede desactivarse a sí mismo', async () => {
    await montar()
    expect(screen.queryByRole('button', { name: 'Desactivar a Ana Admin' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Activar a Luis Lab' }))
    await waitFor(() =>
      expect(api.administrarUsuario).toHaveBeenCalledWith({ accion: 'activar', id: 'u3' }),
    )
  })

  it('la búsqueda ignora tildes y mayúsculas en ambos sentidos', async () => {
    api.listarUsuarios.mockResolvedValue([
      perfil('u2', 'Rosa Recepción'),
      perfil('u4', 'José Pérez'),
      perfil('u5', 'Jose Mora'),
    ])
    await montar()
    for (const texto of ['Jose', 'JOSÉ']) {
      fireEvent.change(screen.getByRole('searchbox'), { target: { value: texto } })
      expect(screen.getByText('José Pérez')).toBeInTheDocument()
      expect(screen.getByText('Jose Mora')).toBeInTheDocument()
      expect(screen.queryByText('Rosa Recepción')).not.toBeInTheDocument()
    }
  })

  it('crea un técnico con su área', async () => {
    await montar()
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo usuario' }))
    const poner = (campo: string, value: string) =>
      fireEvent.change(screen.getByLabelText(campo), { target: { value } })
    poner('Correo', 'eva@ejemplo.test')
    poner('Contraseña inicial', 'clave-larga')
    poner('Nombre completo', 'Eva Eco')
    poner('Rol', 'tecnico')
    poner('Área', 'LAB')
    fireEvent.submit(screen.getByRole('form', { name: 'Nuevo usuario' }))
    await waitFor(() =>
      expect(api.administrarUsuario).toHaveBeenCalledWith({
        accion: 'crear',
        correo: 'eva@ejemplo.test',
        clave: 'clave-larga',
        nombre: 'Eva Eco',
        rol: 'tecnico',
        area: 'LAB',
        registro_profesional: null,
      }),
    )
  })
})

describe('UsuariosPage: eliminar, acceso y Dueño (TITA-285)', () => {
  async function elegirEliminar(nombre: string) {
    fireEvent.keyDown(screen.getByRole('button', { name: `Más acciones de ${nombre}` }), {
      key: 'Enter',
    })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Eliminar cuenta' }))
    return screen.findByRole('alertdialog')
  }

  it('sin historial pide confirmación y elimina', async () => {
    api.eliminarUsuario.mockResolvedValue({ eliminado: true, historial: [] })
    await montar()
    const dialogo = await elegirEliminar('Rosa Recepción')
    expect(api.eliminarUsuario).toHaveBeenCalledExactlyOnceWith('u2', true)
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Sí, eliminar' }))
    await waitFor(() => expect(api.eliminarUsuario).toHaveBeenLastCalledWith('u2'))
  })

  it('con historial explica por qué y ofrece desactivar', async () => {
    api.eliminarUsuario.mockResolvedValue({ eliminado: false, historial: ['órdenes'] })
    await montar()
    const dialogo = await elegirEliminar('Rosa Recepción')
    expect(dialogo).toHaveTextContent('tiene historial (órdenes)')
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Sí, desactivar' }))
    await waitFor(() =>
      expect(api.administrarUsuario).toHaveBeenCalledExactlyOnceWith({
        accion: 'desactivar',
        id: 'u2',
      }),
    )
    expect(api.eliminarUsuario).toHaveBeenCalledOnce()
  })

  it('al editar envía el correo solo si cambió, y la contraseña nueva', async () => {
    await montar()
    fireEvent.click(screen.getByRole('button', { name: 'Editar a Rosa Recepción' }))
    expect(screen.getByLabelText(/^Correo/)).toHaveValue('rosa@ejemplo.test')
    fireEvent.change(screen.getByLabelText(/^Contraseña nueva/), {
      target: { value: 'clave-larga' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(api.administrarUsuario).toHaveBeenCalledOnce())
    const enviado = api.administrarUsuario.mock.calls[0]?.[0] as Record<string, unknown>
    expect(enviado.clave).toBe('clave-larga')
    expect(enviado).not.toHaveProperty('correo')
  })

  it('el Dueño no puede tocar cuentas Administrador ni asignar ese rol', async () => {
    await montar(perfil('u9', 'Dora Dueña', { rol: 'dueno' }))
    expect(screen.queryByRole('button', { name: 'Editar a Ana Admin' })).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Más acciones de Ana Admin' }),
    ).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo usuario' }))
    expect(screen.queryByRole('option', { name: 'Administrador' })).not.toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Dueño' })).toBeInTheDocument()
  })
})
