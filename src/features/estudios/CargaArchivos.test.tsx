import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { CargaArchivos } from './CargaArchivos'

const alm = vi.hoisted(() => ({ subirArchivoEstudio: vi.fn() }))
vi.mock('@/lib/almacenamiento', async (orig) => ({
  ...(await orig<typeof import('@/lib/almacenamiento')>()),
  subirArchivoEstudio: alm.subirArchivoEstudio,
}))

function archivo(nombre: string, tipo: string, bytes = 10) {
  return new File([new Uint8Array(bytes)], nombre, { type: tipo })
}

function elegir(...archivos: File[]) {
  fireEvent.change(screen.getByLabelText('Archivos del estudio'), {
    target: { files: archivos },
  })
}

describe('CargaArchivos', () => {
  beforeEach(() => {
    alm.subirArchivoEstudio.mockReset()
    URL.createObjectURL = vi.fn(() => 'blob:vista')
    URL.revokeObjectURL = vi.fn()
  })

  it('rechaza un .exe con un error en español y no lo agrega', () => {
    render(<CargaArchivos estudioId={1} onSubido={vi.fn()} />)
    elegir(archivo('virus.exe', 'application/x-msdownload'))
    expect(screen.getByRole('alert').textContent).toBe(
      'virus.exe: El archivo debe ser un PDF o una imagen JPG o PNG.',
    )
    expect(screen.queryByRole('list', { name: 'Archivos por subir' })).toBeNull()
  })

  it('rechaza un .exe disfrazado de PDF por la extensión', () => {
    render(<CargaArchivos estudioId={1} onSubido={vi.fn()} />)
    elegir(archivo('virus.exe', 'application/pdf'))
    expect(screen.getByRole('alert').textContent).toMatch(/La extensión del archivo no coincide/)
  })

  it('rechaza otros tipos no permitidos (gif, docx)', () => {
    render(<CargaArchivos estudioId={1} onSubido={vi.fn()} />)
    elegir(archivo('a.gif', 'image/gif'), archivo('b.docx', 'application/msword'))
    expect(screen.getAllByRole('alert')[0]?.querySelectorAll('li')).toHaveLength(2)
  })

  it('acepta un PDF válido junto a un rechazado', () => {
    render(<CargaArchivos estudioId={1} onSubido={vi.fn()} />)
    elegir(archivo('informe.pdf', 'application/pdf'), archivo('x.exe', 'application/octet-stream'))
    expect(screen.getByText('informe.pdf')).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toMatch(/x\.exe/)
  })

  it('no muestra el botón de enviar si no hay archivos', () => {
    render(<CargaArchivos estudioId={1} onSubido={vi.fn()} />)
    expect(screen.queryByRole('button', { name: /^Subir/ })).toBeNull()
  })

  it('no muestra el botón de enviar si todos los archivos fueron rechazados', () => {
    render(<CargaArchivos estudioId={1} onSubido={vi.fn()} />)
    elegir(archivo('virus.exe', 'application/x-msdownload'))
    expect(screen.queryByRole('button', { name: /^Subir/ })).toBeNull()
  })

  it('muestra el botón de enviar con el número de archivos y sube al pulsarlo', async () => {
    alm.subirArchivoEstudio.mockResolvedValue(undefined)
    const onSubido = vi.fn()
    render(<CargaArchivos estudioId={7} onSubido={onSubido} />)
    elegir(archivo('a.pdf', 'application/pdf'), archivo('b.png', 'image/png'))
    fireEvent.click(screen.getByRole('button', { name: 'Subir 2 archivos' }))
    await waitFor(() => expect(onSubido).toHaveBeenCalledTimes(1))
    expect(alm.subirArchivoEstudio).toHaveBeenCalledTimes(2)
    expect(alm.subirArchivoEstudio.mock.calls[0]?.[0]).toBe(7)
  })

  it('quitar el único archivo vuelve a ocultar el botón de enviar', () => {
    render(<CargaArchivos estudioId={1} onSubido={vi.fn()} />)
    elegir(archivo('a.pdf', 'application/pdf'))
    fireEvent.click(screen.getByRole('button', { name: 'Quitar a.pdf' }))
    expect(screen.queryByRole('button', { name: /^Subir/ })).toBeNull()
  })
})
