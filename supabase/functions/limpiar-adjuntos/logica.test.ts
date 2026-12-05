import { describe, expect, it, vi } from 'vitest'
import { iguales, limpiar, manejar, umbralHoras, type ClienteLimpieza } from './logica'

const SECRETO = 'x'.repeat(40)

/**
 * Doble del cliente: `objetos` simula el bucket (ruta → horas de antigüedad) y
 * `referenciados` las rutas que usa alguna orden. El RPC aplica la misma regla
 * que `adjuntos_orden_huerfanos` y `remove` la del trigger que protege los
 * adjuntos en uso.
 */
function dobles(objetos: Record<string, number>, referenciados: string[] = []) {
  const bucket = new Map(Object.entries(objetos))
  const rpc = vi.fn((_nombre: string, args: { p_umbral: string }) => {
    const horas = Number.parseInt(args.p_umbral, 10)
    const data = [...bucket.entries()]
      .filter(([ruta, edad]) => edad > horas && !referenciados.includes(ruta))
      .map(([ruta]) => ruta)
    return Promise.resolve({ data, error: null })
  })
  const remove = vi.fn((rutas: string[]) => {
    if (rutas.some((r) => referenciados.includes(r))) {
      return Promise.resolve({ data: null, error: { message: 'database error, code: P0001' } })
    }
    const data = rutas.filter((r) => bucket.delete(r)).map((name) => ({ name }))
    return Promise.resolve({ data, error: null })
  })
  const cliente = { rpc, storage: { from: () => ({ remove }) } } as unknown as ClienteLimpieza
  return { cliente, bucket, rpc, remove }
}

function peticion(cabeceras: Record<string, string> = {}, cuerpo: unknown = {}, metodo = 'POST') {
  return new Request('http://localhost/functions/v1/limpiar-adjuntos', {
    method: metodo,
    headers: { 'Content-Type': 'application/json', ...cabeceras },
    body: metodo === 'POST' ? JSON.stringify(cuerpo) : undefined,
  })
}

function entorno(cliente: ClienteLimpieza, secreto = SECRETO) {
  const variables: Record<string, string> = {
    LIMPIEZA_ADJUNTOS_SECRETO: secreto,
    SUPABASE_URL: 'http://kong:8000',
    SUPABASE_SERVICE_ROLE_KEY: 'service',
  }
  return { variable: (n: string) => variables[n], crearCliente: () => cliente }
}

describe('limpiar', () => {
  it('borra solo los objetos sin referencia y más antiguos que el umbral', async () => {
    const { cliente, bucket } = dobles(
      { 'u/viejo-huerfano.pdf': 30, 'u/nuevo-huerfano.pdf': 2, 'u/viejo-en-uso.pdf': 48 },
      ['u/viejo-en-uso.pdf'],
    )
    const r = await limpiar(cliente, 24)
    expect(r).toEqual({ encontrados: 1, borrados: 1, fallidos: 0 })
    expect([...bucket.keys()].sort()).toEqual(['u/nuevo-huerfano.pdf', 'u/viejo-en-uso.pdf'])
  })

  it('si un lote falla, reintenta uno por uno y sigue con los demás', async () => {
    // El RPC no lo devuelve como en uso (una orden lo tomó justo después de listar).
    const { cliente, bucket, remove } = dobles({ 'u/a.pdf': 30, 'u/b.pdf': 30, 'u/c.pdf': 30 })
    remove.mockImplementationOnce(() =>
      Promise.resolve({ data: null, error: { message: 'database error, code: P0001' } }),
    )
    remove.mockImplementationOnce(() =>
      Promise.resolve({ data: null, error: { message: 'database error, code: P0001' } }),
    )
    const r = await limpiar(cliente, 24)
    expect(r).toEqual({ encontrados: 3, borrados: 2, fallidos: 1 })
    expect([...bucket.keys()]).toEqual(['u/a.pdf'])
  })

  it('no borra nada si no hay huérfanos', async () => {
    const { cliente, remove } = dobles({ 'u/nuevo.pdf': 1 })
    expect(await limpiar(cliente, 24)).toEqual({ encontrados: 0, borrados: 0, fallidos: 0 })
    expect(remove).not.toHaveBeenCalled()
  })
})

describe('manejar', () => {
  it('rechaza sin el secreto correcto y no toca el bucket', async () => {
    const { cliente, rpc } = dobles({ 'u/a.pdf': 30 })
    const sin = await manejar(peticion(), entorno(cliente))
    const mal = await manejar(peticion({ 'x-limpieza-secreto': 'otro' }), entorno(cliente))
    expect(sin.status).toBe(401)
    expect(mal.status).toBe(401)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('no funciona con un secreto débil o sin configurar', async () => {
    const { cliente } = dobles({})
    const r = await manejar(peticion({ 'x-limpieza-secreto': 'corto' }), entorno(cliente, 'corto'))
    expect(r.status).toBe(500)
  })

  it('solo acepta POST', async () => {
    const { cliente } = dobles({})
    const r = await manejar(
      peticion({ 'x-limpieza-secreto': SECRETO }, null, 'GET'),
      entorno(cliente),
    )
    expect(r.status).toBe(405)
  })

  it('con el secreto correcto limpia y devuelve el resumen', async () => {
    const { cliente, rpc } = dobles({ 'u/a.pdf': 30, 'u/b.pdf': 5 })
    const r = await manejar(
      peticion({ 'x-limpieza-secreto': SECRETO }, { umbral_horas: 24 }),
      entorno(cliente),
    )
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ encontrados: 1, borrados: 1, fallidos: 0 })
    expect(rpc).toHaveBeenCalledWith('adjuntos_orden_huerfanos', {
      p_umbral: '24 hours',
      p_limite: 1000,
    })
  })
})

describe('auxiliares', () => {
  it('umbralHoras acota el valor y usa 24 h por defecto', () => {
    expect(umbralHoras({ umbral_horas: 48 })).toBe(48)
    expect(umbralHoras({ umbral_horas: 0 })).toBe(1)
    expect(umbralHoras({ umbral_horas: 99999 })).toBe(2160)
    expect(umbralHoras({ umbral_horas: '5' })).toBe(24)
    expect(umbralHoras(null)).toBe(24)
  })

  it('iguales compara el secreto completo', () => {
    expect(iguales(SECRETO, SECRETO)).toBe(true)
    expect(iguales(SECRETO, `${SECRETO}x`)).toBe(false)
    expect(iguales('', SECRETO)).toBe(false)
  })
})
