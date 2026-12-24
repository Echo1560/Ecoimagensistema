import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { StrictMode, useState } from 'react'
import { HashRouter, Link, Route, Routes, useNavigate } from 'react-router-dom'
import { useCambiosSinGuardar, useSalirCon } from '@/lib/salida'
import { GuardiaSalida } from './GuardiaSalida'

const cerrarSesion = vi.fn()

function Editor() {
  const [texto, setTexto] = useState('')
  const [guardado, setGuardado] = useState('')
  const navegar = useNavigate()
  const salirCon = useSalirCon()
  useCambiosSinGuardar(texto !== guardado)
  return (
    <>
      <input aria-label="Texto" value={texto} onChange={(e) => setTexto(e.target.value)} />
      <button onClick={() => setGuardado(texto)}>Guardar</button>
      <button onClick={() => void navegar('/bloqueo', { replace: true })}>Bloquear</button>
      <button onClick={() => salirCon(cerrarSesion)}>Cerrar sesión</button>
      <Link to="/otro">Otro</Link>
    </>
  )
}

async function montar() {
  window.location.hash = '#/'
  render(
    <StrictMode>
      <HashRouter>
        <GuardiaSalida>
          <Routes>
            <Route path="/" element={<Link to="/editor">Abrir editor</Link>} />
            <Route path="/editor" element={<Editor />} />
            <Route path="*" element={<p>Otra pantalla</p>} />
          </Routes>
        </GuardiaSalida>
      </HashRouter>
    </StrictMode>,
  )
  fireEvent.click(await screen.findByRole('link', { name: 'Abrir editor' }))
  await screen.findByLabelText('Texto')
}

const escribir = () =>
  fireEvent.change(screen.getByLabelText('Texto'), { target: { value: 'nuevo' } })
const dialogo = () => screen.queryByRole('alertdialog', { name: '¿Salir sin guardar?' })
const seguir = () => fireEvent.click(screen.getByRole('button', { name: 'Seguir editando' }))
const salir = () => fireEvent.click(screen.getByRole('button', { name: 'Sí, salir sin guardar' }))
/** ¿El navegador preguntaría al cerrar la pestaña? */
const avisaAlCerrar = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))

describe('GuardiaSalida', () => {
  beforeEach(() => cerrarSesion.mockReset())

  it('sin cambios no pide nada', async () => {
    await montar()
    expect(avisaAlCerrar()).toBe(false)
    fireEvent.click(screen.getByRole('link', { name: 'Otro' }))
    expect(await screen.findByText('Otra pantalla')).toBeInTheDocument()
    expect(dialogo()).toBeNull()
  })

  it('después de guardar tampoco', async () => {
    await montar()
    escribir()
    expect(avisaAlCerrar()).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(avisaAlCerrar()).toBe(false)
    fireEvent.click(screen.getByRole('link', { name: 'Otro' }))
    expect(await screen.findByText('Otra pantalla')).toBeInTheDocument()
  })

  it.each([
    ['un enlace', () => screen.getByRole('link', { name: 'Otro' })],
    ['una navegación con replace (F9)', () => screen.getByRole('button', { name: 'Bloquear' })],
  ])('con cambios, %s pide confirmación', async (_n, control) => {
    await montar()
    escribir()
    fireEvent.click(control())
    expect(dialogo()).toBeInTheDocument()
    seguir()
    await waitFor(() => expect(dialogo()).toBeNull())
    expect(screen.getByLabelText('Texto')).toHaveValue('nuevo')
    fireEvent.click(control())
    salir()
    expect(await screen.findByText('Otra pantalla')).toBeInTheDocument()
    expect(avisaAlCerrar()).toBe(false)
  })

  it('cerrar sesión espera la confirmación', async () => {
    await montar()
    escribir()
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar sesión' }))
    expect(cerrarSesion).not.toHaveBeenCalled()
    salir()
    expect(cerrarSesion).toHaveBeenCalledTimes(1)
  })

  it('Atrás se deshace al seguir editando y se cumple al confirmar', async () => {
    await montar()
    escribir()
    act(() => window.history.back())
    await waitFor(() => expect(dialogo()).toBeInTheDocument())
    await waitFor(() => expect(window.location.hash).toBe('#/editor'))
    seguir()
    await waitFor(() => expect(dialogo()).toBeNull())
    expect(screen.getByLabelText('Texto')).toHaveValue('nuevo')
    act(() => window.history.back())
    await waitFor(() => expect(dialogo()).toBeInTheDocument())
    await waitFor(() => expect(window.location.hash).toBe('#/editor'))
    salir()
    expect(await screen.findByRole('link', { name: 'Abrir editor' })).toBeInTheDocument()
  })
})
