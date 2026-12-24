import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AuthContext, type EstadoAuth } from '@/features/auth/auth-context'
import type { Perfil, Rol } from '@/features/auth/permisos'
import { RutaProtegida } from '@/features/auth/RutaProtegida'
import { ErrorApp } from '@/lib/errores'
import { AuditoriaPage } from './AuditoriaPage'
import type { AccesoExpediente, RegistroAuditoria } from './api'

const api = vi.hoisted(() => ({ listarAuditoria: vi.fn(), listarAccesos: vi.fn() }))
const usuarios = vi.hoisted(() => ({ listarUsuarios: vi.fn() }))

vi.mock('./api', async (importar) => ({
  ...(await importar<typeof import('./api')>()),
  ...api,
}))
vi.mock('@/features/usuarios/api', () => usuarios)

function perfil(id: string, nombre: string, rol = 'admin'): Perfil {
  return {
    id,
    nombre,
    rol,
    area: null,
    registro_profesional: null,
    activo: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  }
}

function cambio(c: Partial<RegistroAuditoria> = {}): RegistroAuditoria {
  return {
    id: 1,
    fecha: '2026-12-10T15:00:00Z',
    usuario_id: 'u1',
    tabla: 'servicio',
    registro_id: '7',
    accion: 'UPDATE',
    antes: { precio: 20, nombre: 'Eco' },
    despues: { precio: 25, nombre: 'Eco' },
    ...c,
  } as RegistroAuditoria
}

function acceso(a: Partial<AccesoExpediente> = {}): AccesoExpediente {
  return {
    id: 1,
    fecha: '2026-12-11T15:00:00Z',
    usuario_id: 'u1',
    paciente_id: 42,
    recurso: 'orden_servicio/9',
    ...a,
  } as AccesoExpediente
}

function montar(rol: Rol = 'admin') {
  const valor: EstadoAuth = {
    cargando: false,
    perfil: perfil('u1', 'Ana Admin', rol),
    iniciarSesion: vi.fn(),
    cerrarSesion: vi.fn(),
  }
  render(
    <AuthContext.Provider value={valor}>
      <MemoryRouter initialEntries={['/auditoria']}>
        <Routes>
          <Route path="/" element={<p>Inicio</p>} />
          <Route element={<RutaProtegida roles={['admin']} />}>
            <Route path="auditoria" element={<AuditoriaPage />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  )
}

beforeEach(() => {
  vi.resetAllMocks()
  api.listarAuditoria.mockResolvedValue([cambio()])
  api.listarAccesos.mockResolvedValue([acceso()])
  usuarios.listarUsuarios.mockResolvedValue([
    perfil('u1', 'Ana Admin'),
    perfil('u2', 'Luis Lab', 'tecnico'),
  ])
})

describe('AuditoriaPage — acceso', () => {
  it('el Admin ve el visor y los cambios con el nombre del usuario', async () => {
    montar()
    expect(await screen.findByRole('heading', { name: 'Auditoría' })).toBeInTheDocument()
    const fila = (await screen.findByText('servicio')).closest('tr')!
    expect(within(fila).getByText('Ana Admin')).toBeInTheDocument()
    expect(within(fila).getByText('Modificación')).toBeInTheDocument()
  })

  it.each<Rol>(['recepcion', 'tecnico'])('un %s no ve datos ni consulta la API', (rol) => {
    montar(rol)
    expect(screen.getByText('Inicio')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Auditoría' })).not.toBeInTheDocument()
    expect(api.listarAuditoria).not.toHaveBeenCalled()
    expect(api.listarAccesos).not.toHaveBeenCalled()
  })
})

describe('AuditoriaPage — pestañas', () => {
  it('empieza en «Cambios en datos» y cambia a accesos a expedientes', async () => {
    montar()
    await screen.findByText('servicio')
    expect(screen.getByRole('tab', { name: 'Cambios en datos' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Accesos a expedientes' }))
    expect(await screen.findByText('orden_servicio/9')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Accesos a expedientes' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    expect(screen.queryByText('servicio')).not.toBeInTheDocument()
    expect(screen.getByLabelText('N.º de paciente')).toBeInTheDocument()
    expect(screen.queryByLabelText('Tabla')).not.toBeInTheDocument()
  })

  it('muestra «Sistema» cuando el registro no tiene usuario', async () => {
    api.listarAuditoria.mockResolvedValue([cambio({ usuario_id: null })])
    montar()
    expect(await screen.findByText('Sistema')).toBeInTheDocument()
  })
})

describe('AuditoriaPage — filtros', () => {
  it('filtra cambios por tabla, usuario y fechas', async () => {
    montar()
    await screen.findByText('servicio')
    await screen.findByRole('option', { name: 'Luis Lab' })
    fireEvent.change(screen.getByLabelText('Tabla'), { target: { value: 'orden' } })
    fireEvent.change(screen.getByLabelText('Usuario'), { target: { value: 'u2' } })
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-12-01' } })
    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '2026-12-15' } })
    await waitFor(() =>
      expect(api.listarAuditoria).toHaveBeenLastCalledWith({
        tabla: 'orden',
        usuarioId: 'u2',
        desde: '2026-12-01',
        hasta: '2026-12-15',
      }),
    )
  })

  it('filtra accesos por paciente y usuario', async () => {
    montar()
    fireEvent.mouseDown(await screen.findByRole('tab', { name: 'Accesos a expedientes' }))
    await screen.findByText('orden_servicio/9')
    await screen.findByRole('option', { name: 'Luis Lab' })
    fireEvent.change(screen.getByLabelText('N.º de paciente'), { target: { value: '42' } })
    fireEvent.change(screen.getByLabelText('Usuario'), { target: { value: 'u2' } })
    await waitFor(() =>
      expect(api.listarAccesos).toHaveBeenLastCalledWith({
        pacienteId: '42',
        usuarioId: 'u2',
        desde: '',
        hasta: '',
      }),
    )
  })

  it('con «Desde» posterior a «Hasta» avisa y no consulta', async () => {
    montar()
    await screen.findByText('servicio')
    api.listarAuditoria.mockClear()
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-12-10' } })
    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '2026-12-01' } })
    expect(await screen.findByText(/no puede ser posterior/)).toBeInTheDocument()
    expect(api.listarAuditoria).not.toHaveBeenCalledWith(
      expect.objectContaining({ desde: '2026-12-10', hasta: '2026-12-01' }),
    )
  })

  it('distingue «sin registros» de «sin resultados con esos filtros»', async () => {
    api.listarAuditoria.mockResolvedValue([])
    montar()
    expect(await screen.findByText('Aún no hay registros.')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Tabla'), { target: { value: 'x' } })
    expect(await screen.findByText('No hay registros con esos filtros.')).toBeInTheDocument()
  })

  it('avisa del límite cuando llegan 200 filas', async () => {
    api.listarAuditoria.mockResolvedValue(
      Array.from({ length: 200 }, (_, i) => cambio({ id: i + 1 })),
    )
    montar()
    expect(await screen.findByText(/Se muestran los 200 más recientes/)).toBeInTheDocument()
  })
})

describe('AuditoriaPage — páginas (H16)', () => {
  const filas = () => within(screen.getByRole('table')).getAllByRole('row').length - 1
  const doscientas = () => Array.from({ length: 200 }, (_, i) => cambio({ id: i + 1 }))

  it('muestra 25 filas por página sin volver a consultar', async () => {
    api.listarAuditoria.mockResolvedValue(doscientas())
    montar()
    expect(await screen.findByText(/Página 1 de 8/)).toBeInTheDocument()
    expect(filas()).toBe(25)
    fireEvent.click(screen.getByRole('button', { name: 'Anterior' }))
    expect(screen.getByText(/Página 1 de 8/)).toBeInTheDocument()
    for (let i = 0; i < 9; i++) fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }))
    expect(screen.getByText(/Página 8 de 8 · filas 176 a 200/)).toBeInTheDocument()
    expect(filas()).toBe(25)
    expect(api.listarAuditoria).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['Tabla', 'x'],
    ['Usuario', 'u2'],
    ['Desde', '2026-12-01'],
    ['Hasta', '2026-12-31'],
  ])('cambiar «%s» vuelve a la página 1', async (campo, value) => {
    api.listarAuditoria.mockResolvedValue(doscientas())
    montar()
    await screen.findByText(/Página 1 de 8/)
    await screen.findByRole('option', { name: 'Luis Lab' })
    fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }))
    expect(screen.getByText(/Página 2 de 8/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText(campo), { target: { value } })
    await waitFor(() => expect(api.listarAuditoria).toHaveBeenCalledTimes(2))
    expect(await screen.findByText(/Página 1 de 8/)).toBeInTheDocument()
  })

  it('con 25 filas o menos no hay páginas', async () => {
    montar()
    await screen.findByText('servicio')
    expect(screen.queryByRole('navigation', { name: 'Páginas' })).not.toBeInTheDocument()
  })
})

describe('AuditoriaPage — detalle antes/después', () => {
  it('despliega solo los campos modificados y los oculta de nuevo', async () => {
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Ver antes/después' }))
    const detalle = screen.getByText('Campo').closest('table')!
    const filaPrecio = within(detalle).getByText('precio').closest('tr')!
    expect(within(filaPrecio).getByText('20')).toBeInTheDocument()
    expect(within(filaPrecio).getByText('25')).toBeInTheDocument()
    expect(within(detalle).queryByText('nombre')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar' }))
    expect(screen.queryByText('Campo')).not.toBeInTheDocument()
  })

  it('en una creación muestra raya en «Antes»', async () => {
    api.listarAuditoria.mockResolvedValue([
      cambio({ accion: 'INSERT', antes: null, despues: { codigo: 'ECO' } }),
    ])
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Ver antes/después' }))
    const fila = screen.getByText('codigo').closest('tr')!
    expect(within(fila).getByText('—')).toBeInTheDocument()
    expect(within(fila).getByText('ECO')).toBeInTheDocument()
  })
})

describe('AuditoriaPage — estado de error', () => {
  it('muestra el error y no deja filas de una consulta anterior', async () => {
    montar()
    await screen.findByText('servicio')
    api.listarAuditoria.mockRejectedValue(
      new ErrorApp('SIN_CONEXION', 'Sin conexión con el servidor'),
    )
    fireEvent.change(screen.getByLabelText('Tabla'), { target: { value: 'x' } })
    expect(await screen.findByRole('alert')).toHaveTextContent('Sin conexión con el servidor')
    expect(screen.queryByText('servicio')).not.toBeInTheDocument()
    expect(screen.queryByText('No hay registros con esos filtros.')).not.toBeInTheDocument()
  })

  it('el fallo al listar usuarios no rompe la pantalla y muestra el identificador', async () => {
    usuarios.listarUsuarios.mockRejectedValue(new Error('x'))
    montar()
    expect(await screen.findByText('u1')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
