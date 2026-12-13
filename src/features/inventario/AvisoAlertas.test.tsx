import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthContext, type EstadoAuth } from '@/features/auth/auth-context'
import type { Perfil } from '@/features/auth/permisos'

vi.mock('./alertas', async (orig) => ({
  ...(await orig<typeof import('./alertas')>()),
  cargarAlertas: vi.fn(),
}))

import { cargarAlertas, type Alertas } from './alertas'
import { AvisoAlertas } from './AvisoAlertas'

const CLAVE = 'alertas-inventario-vistas'

function perfil(rol: string): Perfil {
  return {
    id: 'u1',
    nombre: 'Usuario Ficticio',
    rol,
    area: null,
    registro_profesional: null,
    activo: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  }
}

const lote = (lote_id: number, semaforo: string) => ({ lote_id, semaforo, insumo_id: 1 }) as never
const alertas = (lotes: unknown[]): Alertas => ({
  lotes: lotes as never,
  reposicion: [],
  faltantes: [],
})

function montar(rol: string | null) {
  const valor: EstadoAuth = {
    cargando: false,
    perfil: rol ? perfil(rol) : null,
    iniciarSesion: vi.fn(),
    cerrarSesion: vi.fn(),
  }
  return render(
    <AuthContext.Provider value={valor}>
      <MemoryRouter>
        <AvisoAlertas />
      </MemoryRouter>
    </AuthContext.Provider>,
  )
}

beforeEach(() => {
  localStorage.clear()
  vi.mocked(cargarAlertas).mockReset()
})

describe('AvisoAlertas', () => {
  it('avisa al Admin cuando hay alertas nuevas y guarda las claves vistas', async () => {
    vi.mocked(cargarAlertas).mockResolvedValue(alertas([lote(1, 'ROJO')]))
    montar('admin')
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument()
    expect(screen.getByText(/Hay 1 alerta de inventario/)).toBeInTheDocument()
    expect(cargarAlertas).toHaveBeenCalledWith(true)
    expect(JSON.parse(localStorage.getItem(CLAVE)!)).toEqual(['lote:1:ROJO'])
  })

  it('no avisa si todas las alertas ya fueron vistas', async () => {
    localStorage.setItem(CLAVE, JSON.stringify(['lote:1:ROJO']))
    vi.mocked(cargarAlertas).mockResolvedValue(alertas([lote(1, 'ROJO')]))
    montar('admin')
    await waitFor(() => expect(cargarAlertas).toHaveBeenCalled())
    await waitFor(() => expect(localStorage.getItem(CLAVE)).toBe('["lote:1:ROJO"]'))
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('vuelve a avisar cuando un lote pasa de AMARILLO a ROJO', async () => {
    localStorage.setItem(CLAVE, JSON.stringify(['lote:1:AMARILLO']))
    vi.mocked(cargarAlertas).mockResolvedValue(alertas([lote(1, 'ROJO')]))
    montar('admin')
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument()
  })

  it('no avisa cuando no hay alertas', async () => {
    vi.mocked(cargarAlertas).mockResolvedValue(alertas([]))
    montar('admin')
    await waitFor(() => expect(cargarAlertas).toHaveBeenCalled())
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('no muestra nada si la carga falla', async () => {
    vi.mocked(cargarAlertas).mockRejectedValue(new Error('red'))
    montar('admin')
    await waitFor(() => expect(cargarAlertas).toHaveBeenCalled())
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it.each(['recepcion', 'laboratorio', null])('no hace llamadas para el rol %s', (rol) => {
    montar(rol)
    expect(cargarAlertas).not.toHaveBeenCalled()
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })
})
