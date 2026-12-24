import { MemoryRouter } from 'react-router-dom'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { AuthContext, type EstadoAuth } from '@/features/auth/auth-context'
import type { Perfil } from '@/features/auth/permisos'
import { EstudiosPage } from './EstudiosPage'
import type { EstudioTrabajo } from './api'

const api = vi.hoisted(() => ({
  listarEstudiosTrabajo: vi.fn(),
  cambiarEstado: vi.fn(),
  validarEstudio: vi.fn(),
}))
vi.mock('./api', async (orig) => ({ ...(await orig<typeof import('./api')>()), ...api }))
vi.mock('./ArchivosEstudio', () => ({ ArchivosEstudio: () => <p>lista de archivos</p> }))
vi.mock('./CargaArchivos', () => ({ CargaArchivos: () => <p>zona de carga</p> }))

function estudio(p: Partial<EstudioTrabajo>): EstudioTrabajo {
  return {
    id: 1,
    estado: 'PENDIENTE',
    area: 'ECO',
    fecha_compromiso: '2026-12-10',
    archivo_estudio: [{ count: 0 }],
    servicio: { nombre: 'Eco abdominal' },
    orden: {
      codigo: 'ORD-1',
      paciente_id: 5,
      paciente: { nombres: 'Paciente', apellidos: 'Ficticio', identificacion: '0000000000' },
    },
    ...p,
  }
}

function montar(rol: 'tecnico' | 'admin' = 'tecnico') {
  const auth: EstadoAuth = {
    cargando: false,
    perfil: { id: 'u1', nombre: 'X', rol, area: 'ECO', activo: true } as unknown as Perfil,
    iniciarSesion: vi.fn(),
    cerrarSesion: vi.fn(),
  }
  render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter>
        <EstudiosPage />
      </MemoryRouter>
    </AuthContext.Provider>,
  )
}

const boton = (n: string) => screen.queryByRole('button', { name: n })

describe('EstudiosPage', () => {
  it('ofrece el historial del paciente de cada estudio', async () => {
    api.listarEstudiosTrabajo.mockResolvedValue([estudio({ estado: 'PENDIENTE' })])
    montar()
    const enlace = await screen.findByRole('link', { name: /Historial del paciente/ })
    expect(enlace).toHaveAttribute('href', '/pacientes/5/historial')
  })

  beforeEach(() => {
    Object.values(api).forEach((f) => f.mockReset())
    api.cambiarEstado.mockResolvedValue(undefined)
    api.validarEstudio.mockResolvedValue(undefined)
  })

  it('PENDIENTE: solo ofrece Iniciar, sin Archivos', async () => {
    api.listarEstudiosTrabajo.mockResolvedValue([estudio({ estado: 'PENDIENTE' })])
    montar()
    await screen.findByText(/Eco abdominal/)
    expect(boton('Iniciar')).toBeTruthy()
    expect(boton('Archivos')).toBeNull()
    expect(boton('Enviar a validar')).toBeNull()
  })

  it('Iniciar pasa el estudio a EN_PROCESO', async () => {
    api.listarEstudiosTrabajo.mockResolvedValue([estudio({ id: 5 })])
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Iniciar' }))
    await waitFor(() => expect(api.cambiarEstado).toHaveBeenCalledWith(5, 'EN_PROCESO'))
  })

  it('EN_PROCESO sin archivos: avisa y ofrece Redactar informe (el servidor decide si hay informe)', async () => {
    api.listarEstudiosTrabajo.mockResolvedValue([estudio({ id: 8, estado: 'EN_PROCESO' })])
    montar()
    const b = await screen.findByRole('button', { name: 'Enviar a validar' })
    expect((b as HTMLButtonElement).disabled).toBe(false)
    expect(screen.getByText(/o redacte el informe con su conclusión/)).toBeTruthy()
    const enlace = screen.getByRole('link', { name: 'Informe del estudio 8' })
    expect(enlace.getAttribute('href')).toBe('/informe/8')
    expect(enlace.textContent).toBe('Redactar informe')
    expect(boton('Iniciar')).toBeNull()
  })

  it('EN_PROCESO con archivos: Enviar a validar activo y pasa a POR_VALIDAR', async () => {
    api.listarEstudiosTrabajo.mockResolvedValue([
      estudio({ id: 3, estado: 'EN_PROCESO', archivo_estudio: [{ count: 2 }] }),
    ])
    montar()
    const b = await screen.findByRole('button', { name: 'Enviar a validar' })
    expect((b as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(b)
    await waitFor(() => expect(api.cambiarEstado).toHaveBeenCalledWith(3, 'POR_VALIDAR'))
  })

  it('POR_VALIDAR: el técnico ve Validar y completar y valida', async () => {
    api.listarEstudiosTrabajo.mockResolvedValue([
      estudio({ id: 4, estado: 'POR_VALIDAR', archivo_estudio: [{ count: 1 }] }),
    ])
    montar('tecnico')
    fireEvent.click(await screen.findByRole('button', { name: 'Validar y completar' }))
    await waitFor(() => expect(api.validarEstudio).toHaveBeenCalledWith(4))
  })

  it('POR_VALIDAR: un usuario que no es técnico no ve Validar y completar', async () => {
    api.listarEstudiosTrabajo.mockResolvedValue([
      estudio({ estado: 'POR_VALIDAR', archivo_estudio: [{ count: 1 }] }),
    ])
    montar('admin')
    await screen.findByText(/Eco abdominal/)
    expect(boton('Validar y completar')).toBeNull()
  })

  it('POR_VALIDAR sin archivos (informe redactado): Validar y completar sigue activo y hay Ver informe', async () => {
    api.listarEstudiosTrabajo.mockResolvedValue([estudio({ id: 9, estado: 'POR_VALIDAR' })])
    montar('tecnico')
    const b = await screen.findByRole('button', { name: 'Validar y completar' })
    expect((b as HTMLButtonElement).disabled).toBe(false)
    expect(screen.getByRole('link', { name: 'Informe del estudio 9' }).textContent).toBe(
      'Ver informe',
    )
  })

  it('Archivos muestra la carga en EN_PROCESO y la oculta al cerrar', async () => {
    api.listarEstudiosTrabajo.mockResolvedValue([estudio({ estado: 'EN_PROCESO' })])
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Archivos' }))
    const li = screen.getByRole('listitem', { name: 'Estudio 1' })
    expect(within(li).getByText('zona de carga')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar archivos' }))
    expect(screen.queryByText('zona de carga')).toBeNull()
  })
})
