import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { menuParaRol, type Rol } from '@/features/auth/permisos'
import { MenuLateral } from './MenuLateral'

function dibujar(rol: Rol) {
  render(
    <MemoryRouter>
      <MenuLateral menu={menuParaRol(rol)} nombre="Ana" rol={rol} alCerrarSesion={() => {}} />
    </MemoryRouter>,
  )
}

describe('MenuLateral', () => {
  it('agrupa las opciones del administrador y deja Inicio suelto', () => {
    dibujar('admin')
    const grupos = screen.getAllByRole('group').map((g) => g.getAttribute('aria-label'))
    expect(grupos).toEqual(['Atención', 'Resultados', 'Gestión', 'Configuración'])
    expect(
      within(screen.getByRole('group', { name: 'Atención' })).getByRole('link', {
        name: 'Recepción',
      }),
    ).toBeInTheDocument()
    expect(
      within(screen.getByRole('group', { name: 'Gestión' })).getByRole('link', {
        name: 'Usuarios',
      }),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Inicio' })).toBeInTheDocument()
  })

  it('muestra a recepción solo Atención y Catálogo', () => {
    dibujar('recepcion')
    expect(screen.getByRole('link', { name: 'Caja' })).toBeInTheDocument()
    expect(
      within(screen.getByRole('group', { name: 'Atención' })).getByRole('link', {
        name: 'Turnos del día',
      }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Usuarios' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Bandeja' })).not.toBeInTheDocument()
  })

  it('muestra al técnico Resultados y no Recepción ni Caja', () => {
    dibujar('tecnico')
    expect(screen.getByRole('link', { name: 'Bandeja' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Recepción' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Caja' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Turnos del día' })).not.toBeInTheDocument()
  })
})
