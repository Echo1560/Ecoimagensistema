import type { Cita } from './api'
import {
  citaActiva,
  citasPorFecha,
  diaIso,
  diasDeSemana,
  horaCorta,
  mensajeCita,
  puedeCrearOrden,
  siguientesEstados,
  sumarDias,
} from './agenda'

describe('fechas de la agenda', () => {
  it('suma días cruzando mes y año', () => {
    expect(sumarDias('2026-12-31', 1)).toBe('2027-01-01')
    expect(sumarDias('2026-03-01', -1)).toBe('2026-02-28')
  })
  it('día ISO: lunes 1 y domingo 7', () => {
    expect(diaIso('2026-12-21')).toBe(1)
    expect(diaIso('2026-12-27')).toBe(7)
  })
  it('la semana va de lunes a domingo', () => {
    const s = diasDeSemana('2026-12-24')
    expect(s[0]).toBe('2026-12-21')
    expect(s[6]).toBe('2026-12-27')
    expect(s).toHaveLength(7)
  })
  it('recorta la hora a HH:MM', () => {
    expect(horaCorta('08:30:00')).toBe('08:30')
  })
})

describe('estados de la cita', () => {
  it('espeja las transiciones de la RPC', () => {
    expect(siguientesEstados({ estado: 'AGENDADA', orden_id: null })).toContain('CONFIRMADA')
    expect(siguientesEstados({ estado: 'CONFIRMADA', orden_id: null })).not.toContain('CONFIRMADA')
    expect(siguientesEstados({ estado: 'LLEGO', orden_id: null })).toEqual([
      'NO_ASISTIO',
      'CANCELADA',
    ])
    expect(siguientesEstados({ estado: 'CANCELADA', orden_id: null })).toEqual([])
  })
  it('con orden creada la cita ya no cambia ni crea otra orden', () => {
    expect(siguientesEstados({ estado: 'LLEGO', orden_id: 5 })).toEqual([])
    expect(puedeCrearOrden({ estado: 'LLEGO', orden_id: 5 })).toBe(false)
  })
  it('crear orden solo en citas vivas', () => {
    expect(puedeCrearOrden({ estado: 'AGENDADA', orden_id: null })).toBe(true)
    expect(puedeCrearOrden({ estado: 'NO_ASISTIO', orden_id: null })).toBe(false)
    expect(citaActiva({ estado: 'CANCELADA' })).toBe(false)
  })
})

describe('recordatorio y agrupación', () => {
  it('el mensaje trae paciente, área, servicio, fecha y hora', () => {
    const m = mensajeCita('Ana Ficticia', 'Ecografía', 'Eco abdominal', '2026-12-22', '09:30:00')
    expect(m).toContain('Ana Ficticia')
    expect(m).toContain('Ecografía')
    expect(m).toContain('Eco abdominal')
    expect(m).toContain('09:30')
    expect(m).toContain('22 de diciembre')
  })
  it('agrupa por fecha', () => {
    const c = (id: number, fecha: string) => ({ id, fecha }) as Cita
    const g = citasPorFecha([c(1, '2026-12-21'), c(2, '2026-12-22'), c(3, '2026-12-21')])
    expect(g['2026-12-21']).toHaveLength(2)
    expect(g['2026-12-22']).toHaveLength(1)
  })
})
