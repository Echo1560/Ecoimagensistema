# Agenda de citas (Ecografía y Rayos X) — TITA-254

Migración: `supabase/migrations/20261223000000_agenda_citas.sql` (reversión en `supabase/rollbacks/`). Pruebas: `supabase/tests/38_agenda_citas_test.sql` (pgTAP) y `supabase/tests/agenda_concurrencia.sh` (sesiones simultáneas sobre un mismo cupo).

```mermaid
erDiagram
  area ||--o{ agenda_horario : "ECO | RX"
  area ||--o{ agenda_bloqueo : "NULL = todas"
  area ||--o{ cita : ""
  servicio ||--o{ cita : ""
  paciente |o--o{ cita : "o registro rápido"
  orden |o--o| cita : "orden_id único"
  agenda_horario { smallint dia_semana "1=lunes..7=domingo" time hora_inicio time hora_fin smallint duracion_min bool activo }
  agenda_bloqueo { date fecha time hora_inicio "NULL = día completo" time hora_fin text motivo bool activo }
  cita { date fecha time hora text estado bool forzada text motivo_forzado text nombre_rapido text telefono_rapido }
```

## Reglas

- **Cupo único:** índice parcial `cita_cupo_unico_idx (area, fecha, hora)` sobre citas activas (`AGENDADA`, `CONFIRMADA`, `LLEGO`) no forzadas. Forzar (cupo ocupado, bloqueado o fuera de horario) exige motivo y marca `forzada`.
- **Estados:** `AGENDADA → CONFIRMADA | LLEGO | NO_ASISTIO | CANCELADA`; `CONFIRMADA → LLEGO | NO_ASISTIO | CANCELADA`; `LLEGO → NO_ASISTIO | CANCELADA`. Con orden creada la cita ya no cambia de estado.
- **Llegó → Crear orden:** `crear_orden_de_cita` (una transacción) crea la orden con `crear_orden`, marca `LLEGO` y guarda `orden_id` (único). El cobro es el de la orden. Una cita de registro rápido necesita el `paciente_id` ya registrado.
- **Con cita en la cola:** `turno_dia.con_cita`.

## RPC (esquema `public`, `SECURITY DEFINER`)

| Función                                                                                       | Roles                   | Uso                                                                                                |
| --------------------------------------------------------------------------------------------- | ----------------------- | -------------------------------------------------------------------------------------------------- |
| `guardar_horario_agenda(id, area, dia, inicio, fin, duracion, activo)`                        | admin, dueño            | Crea/edita horario; rechaza cruces                                                                 |
| `guardar_bloqueo_agenda(id, area, fecha, inicio, fin, motivo, activo)`                        | admin, dueño            | Feriados y bloqueos                                                                                |
| `cupos_agenda(area, fecha)`                                                                   | todos (RLS)             | Cupos del día, citas por cupo y bloqueo                                                            |
| `agendar_cita(area, fecha, hora, servicio, paciente, nombre, telefono, nota, forzar, motivo)` | admin, dueño, recepción | Devuelve `cita.id`. Errores: `CUPO_OCUPADO`, `CUPO_BLOQUEADO`, `FUERA_DE_HORARIO`, `DATO_INVALIDO` |
| `cambiar_estado_cita(cita, estado, motivo)`                                                   | admin, dueño, recepción | Transiciones de arriba                                                                             |
| `crear_orden_de_cita(cita, paciente)`                                                         | admin, dueño, recepción | Devuelve el JSON de `crear_orden` + `cita_id`. Error `YA_VINCULADA`                                |

## RLS

Lectura: admin, dueño y recepción ven todo; el técnico solo las citas de su área; horarios y bloqueos los ve cualquier usuario con perfil. No hay `INSERT/UPDATE/DELETE` directos: todo por RPC.

## Frontend

`src/features/agenda/`: `AgendaPage` (día y semana), `FormularioCita`, `ConfigAgenda` (horario y bloqueos, solo admin y dueño), `agenda.ts` (lógica pura) y `api.ts`. Ruta `/agenda` (todos los roles; el técnico solo mira). «Llegó → Crear orden» llama a `crear_orden_de_cita` y abre `NuevaOrden` con la orden ya creada (`ordenDeCita`) para cobrarla sin crear otra. El chip «Con cita» sale en Turnos del día y la cola. El recordatorio abre `wa.me` con el texto de la cita (manual). Pruebas: `agenda.test.ts`, `AgendaPage.test.tsx`, `e2e/turnos-agenda.spec.ts`.
