import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { menuParaRol, type Perfil, type Rol } from '@/features/auth/permisos'
import { ThemeProvider } from '@/theme/ThemeProvider'
import { BarraSuperior } from './BarraSuperior'

const fuentes = vi.hoisted(() => ({
  resumenCriticosHoy: vi.fn(),
  cargarEstadoRespaldo: vi.fn(),
  cargarAlertas: vi.fn(),
}))
vi.mock('@/features/criticos/api', () => ({ resumenCriticosHoy: fuentes.resumenCriticosHoy }))
vi.mock('@/features/inicio/respaldo', async (orig) => ({
  ...(await orig<object>()),
  cargarEstadoRespaldo: fuentes.cargarEstadoRespaldo,
}))
vi.mock('@/features/inventario/alertas', async (orig) => ({
  ...(await orig<object>()),
  cargarAlertas: fuentes.cargarAlertas,
}))

const CLAVE = 'alertas-inventario-vistas:u1'
const criticos = (n: number) => ({ valores: n, estudios: n, estudios_sin_aviso: n })
const lotes = (...ids: [number, string][]) => ({
  lotes: ids.map(([lote_id, semaforo]) => ({ lote_id, semaforo, insumo_id: 1 })),
  reposicion: [],
  faltantes: [],
})

beforeEach(() => {
  localStorage.clear()
  fuentes.resumenCriticosHoy.mockReset().mockResolvedValue(criticos(0))
  fuentes.cargarEstadoRespaldo.mockReset().mockResolvedValue({ aplica: false, estado: 'NO_APLICA' })
  fuentes.cargarAlertas.mockReset().mockResolvedValue(lotes())
})

async function dibujar(rol: Rol, ruta = '/', id = 'u1') {
  const alBloquear = vi.fn()
  const alCerrarSesion = vi.fn()
  const r = render(
    <ThemeProvider>
      <MemoryRouter initialEntries={[ruta]}>
        <BarraSuperior
          perfil={{ id, nombre: 'Ana Ficticia', rol } as Perfil}
          rol={rol}
          alBloquear={alBloquear}
          alCerrarSesion={alCerrarSesion}
        />
      </MemoryRouter>
    </ThemeProvider>,
  )
  await act(async () => {})
  return { ...r, alBloquear, alCerrarSesion }
}

const principal = () => screen.getByRole('navigation', { name: 'Principal' })
const grupo = (name: string) => within(principal()).getByRole('button', { name })
const usuario = () => screen.getByRole('button', { name: /Menú de usuario/ })
const rutasDe = (el: HTMLElement) =>
  within(el)
    .queryAllByRole('link')
    .map((a) => a.getAttribute('href')!)

describe('BarraSuperior · módulos', () => {
  it.each(['admin', 'dueno', 'recepcion', 'tecnico'] as const)(
    '%s: los enlaces pintados son exactamente los de su menú',
    async (rol) => {
      await dibujar(rol)
      const vistos = rutasDe(principal())
      for (const boton of within(principal()).queryAllByRole('button')) {
        fireEvent.click(boton)
        vistos.push(...rutasDe(boton.parentElement!))
      }
      fireEvent.click(usuario())
      vistos.push(...rutasDe(usuario().parentElement!).filter((r) => r !== '/cuenta'))
      expect(vistos.sort()).toEqual(
        menuParaRol(rol)
          .map((i) => i.ruta)
          .sort(),
      )
    },
  )

  it('el grupo activo muestra sus módulos en la segunda fila', async () => {
    await dibujar('admin', '/caja')
    const fila = screen.getByRole('navigation', { name: 'Módulos de Atención' })
    expect(within(fila).getByRole('link', { name: 'Caja' })).toHaveAttribute('aria-current', 'page')
    expect(within(fila).getByRole('link', { name: 'Egresos' })).not.toHaveAttribute('aria-current')
    expect(grupo('Atención')).toHaveAttribute('aria-current', 'true')
    expect(grupo('Negocio')).not.toHaveAttribute('aria-current')
  })

  it.each([
    ['admin', '/'],
    ['admin', '/cuenta'],
    ['recepcion', '/caja'],
  ] as const)('sin segunda fila para %s en %s', async (rol, ruta) => {
    await dibujar(rol, ruta)
    expect(screen.queryByRole('navigation', { name: /Módulos de/ })).toBeNull()
  })
})

describe('BarraSuperior · desplegables', () => {
  it('solo uno abierto a la vez y se cierra al navegar o al pulsar fuera', async () => {
    await dibujar('admin')
    fireEvent.click(grupo('Atención'))
    expect(grupo('Atención')).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(grupo('Negocio'))
    expect(grupo('Atención')).toHaveAttribute('aria-expanded', 'false')
    expect(grupo('Negocio')).toHaveAttribute('aria-expanded', 'true')
    fireEvent.pointerDown(document.body)
    expect(grupo('Negocio')).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(grupo('Negocio'))
    fireEvent.click(screen.getByRole('link', { name: 'Panel del negocio' }))
    expect(grupo('Negocio')).toHaveAttribute('aria-expanded', 'false')
  })

  it('teclado: flechas, Inicio, Fin y Esc, que no llega a la pantalla', async () => {
    await dibujar('admin')
    const enVentana = vi.fn()
    window.addEventListener('keydown', enVentana)
    grupo('Atención').focus()
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' })
    expect(grupo('Resultados')).toHaveFocus()
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
    expect(screen.getByRole('link', { name: 'Bandeja' })).toHaveFocus()
    fireEvent.keyDown(document.activeElement!, { key: 'End' })
    expect(screen.getByRole('link', { name: 'Valores críticos' })).toHaveFocus()
    fireEvent.keyDown(document.activeElement!, { key: 'Home' })
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' })
    expect(grupo('Resultados')).toHaveFocus()
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
    enVentana.mockClear()
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(enVentana).not.toHaveBeenCalled()
    expect(grupo('Resultados')).toHaveFocus()
    expect(grupo('Resultados')).toHaveAttribute('aria-expanded', 'false')
    window.removeEventListener('keydown', enVentana)
  })
})

describe('BarraSuperior · usuario', () => {
  it('cambia el tema, abre los atajos y cierra la sesión', async () => {
    const { alCerrarSesion } = await dibujar('recepcion')
    fireEvent.click(usuario())
    expect(screen.getByText('Ana Ficticia')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Noche' }))
    expect(screen.getByRole('button', { name: 'Noche' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar sesión' }))
    expect(alCerrarSesion).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: /Atajos de teclado/ }))
    expect(screen.getByRole('dialog', { name: 'Atajos de teclado' })).toBeInTheDocument()
  })

  it('F9 y el candado bloquean la sesión', async () => {
    const { alBloquear } = await dibujar('tecnico')
    fireEvent.keyDown(document.body, { key: 'F9' })
    expect(alBloquear).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Bloquear / Cambiar usuario' }))
    expect(alBloquear).toHaveBeenCalledTimes(2)
  })
})

describe('BarraSuperior · campana', () => {
  const campana = () => screen.getByRole('button', { name: /^Avisos/ })

  it.each(['recepcion', 'tecnico'] as const)('%s no la ve ni consulta nada', async (rol) => {
    await dibujar(rol)
    expect(screen.queryByRole('button', { name: /^Avisos/ })).toBeNull()
    for (const f of Object.values(fuentes)) expect(f).not.toHaveBeenCalled()
  })

  it('muestra un crítico sin avisar aunque falle la consulta de inventario', async () => {
    fuentes.resumenCriticosHoy.mockResolvedValue(criticos(1))
    fuentes.cargarAlertas.mockRejectedValue(new Error('red'))
    await dibujar('admin')
    expect(campana()).toHaveAccessibleName('Avisos: 1 pendiente')
    fireEvent.click(campana())
    await act(async () => {})
    expect(screen.getByText('1 estudio con valores críticos sin avisar')).toBeInTheDocument()
    expect(screen.getByText('No se pudo consultar: inventario.')).toBeInTheDocument()
  })

  it('avisa de un respaldo fallido', async () => {
    const mal = { estado: 'FALLO', detalle: 'disco lleno' }
    fuentes.cargarEstadoRespaldo.mockResolvedValue({
      aplica: true,
      estado: 'FALLO',
      diario: mal,
      semanal: { estado: 'OK' },
    })
    await dibujar('dueno')
    fireEvent.click(campana())
    await act(async () => {})
    expect(screen.getByText('El respaldo falló')).toBeInTheDocument()
    expect(screen.getByText(/disco lleno/)).toBeInTheDocument()
  })

  it('las alertas cuentan hasta que se abre la campana, y se recuerdan', async () => {
    fuentes.cargarAlertas.mockResolvedValue(lotes([1, 'ROJO'], [2, 'ROJO']))
    const { unmount } = await dibujar('admin')
    expect(fuentes.cargarAlertas).toHaveBeenCalledExactlyOnceWith(true)
    expect(screen.getByTestId('globo-avisos')).toHaveTextContent('2')
    expect(JSON.parse(localStorage.getItem(CLAVE)!)).toEqual([])
    fireEvent.click(campana())
    await act(async () => {})
    expect(fuentes.cargarAlertas).toHaveBeenLastCalledWith(false)
    expect(screen.getByText('2 alertas de inventario (2 nuevas)')).toBeInTheDocument()
    fireEvent.click(campana())
    await waitFor(() => expect(screen.queryByTestId('globo-avisos')).toBeNull())
    expect(JSON.parse(localStorage.getItem(CLAVE)!)).toEqual(['lote:1:ROJO', 'lote:2:ROJO'])
    unmount()
    await dibujar('admin')
    expect(screen.queryByTestId('globo-avisos')).toBeNull()
  })

  it('lo visto por un Admin sigue contando para otro del mismo navegador', async () => {
    localStorage.setItem(CLAVE, '["lote:1:ROJO"]')
    fuentes.cargarAlertas.mockResolvedValue(lotes([1, 'ROJO']))
    await dibujar('admin', '/', 'u2')
    expect(screen.getByTestId('globo-avisos')).toHaveTextContent('1')
  })

  it('vuelve a contar si un lote pasa de AMARILLO a ROJO', async () => {
    localStorage.setItem(CLAVE, '["lote:1:AMARILLO"]')
    fuentes.cargarAlertas.mockResolvedValue(lotes([1, 'ROJO']))
    await dibujar('admin')
    expect(screen.getByTestId('globo-avisos')).toHaveTextContent('1')
  })

  it('se actualiza cada 5 minutos, solo con la pestaña visible', async () => {
    vi.useFakeTimers()
    try {
      await dibujar('admin')
      const oculta = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
      await act(() => vi.advanceTimersByTimeAsync(6 * 60_000))
      expect(fuentes.resumenCriticosHoy).toHaveBeenCalledTimes(1)
      oculta.mockReturnValue(false)
      await act(() => vi.advanceTimersByTimeAsync(30_000))
      expect(fuentes.resumenCriticosHoy).toHaveBeenCalledTimes(2)
      expect(fuentes.cargarAlertas).toHaveBeenLastCalledWith(false)
      oculta.mockRestore()
    } finally {
      vi.useRealTimers()
    }
  })
})
