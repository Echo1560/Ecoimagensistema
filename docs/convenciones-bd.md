# Convenciones de base de datos

Reglas obligatorias para toda migración del proyecto. Complementan la sección 2.3 de [`PLAN.md`](PLAN.md).

## 1. Migraciones

- Una migración por cambio, en `supabase/migrations/AAAAMMDDHHMMSS_descripcion.sql` (descripción en español, `snake_case`).
- **Nunca se edita una migración ya mergeada**: se agrega una nueva.
- Cada migración tiene su reversión manual en `supabase/rollbacks/<misma_version>.down.sql` (solo desarrollo; en la nube se corrige hacia adelante con una migración nueva).
- Deben ser reproducibles desde cero: `supabase db reset` y luego `supabase test db` (pgTAP en `supabase/tests/`).
- Los datos de referencia que el sistema necesita para funcionar (p. ej. `area`) van en la migración; los datos de prueba van en `supabase/seed.sql` y son **siempre ficticios**.
- Tras cambiar el esquema, regenerar los tipos (`npm run gen:types`, ver `docs/contratos.md`).

## 2. Nombres

| Elemento           | Convención                                                                                                        | Ejemplo                         |
| ------------------ | ----------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| Tablas             | singular, `snake_case`, en español                                                                                | `perfil_usuario`, `sesion_caja` |
| Columnas           | `snake_case`; FK = `<entidad>_id` (o el nombre del código si la PK es texto)                                      | `paciente_id`, `area`           |
| PK                 | `id bigint generated always as identity` (o `uuid` si viene de `auth.users`); catálogos pueden usar `codigo text` |                                 |
| Auditoría de fila  | `created_at`, `created_by`, `updated_at` (trigger `app.tg_set_updated_at`)                                        |                                 |
| Anulación          | `anulado_at timestamptz`, `anulado_por uuid`, `motivo_anulacion text`                                             |                                 |
| Restricciones      | `<tabla>_<regla>`                                                                                                 | `perfil_usuario_rol_valido`     |
| Índices            | `<tabla>_<columnas>_idx`                                                                                          | `perfil_usuario_area_idx`       |
| Políticas RLS      | `<tabla>_<acción>[_<rol>]`                                                                                        | `perfil_usuario_update_admin`   |
| Funciones internas | esquema `app` (no expuesto en la API)                                                                             | `app.hoy()`                     |
| RPC públicas       | esquema `public`, verbo en infinitivo                                                                             | `public.cobrar_orden(...)`      |

Valores enumerados como `text` + `CHECK` (más fácil de migrar que `enum`). Códigos en minúsculas para roles (`admin`) y en mayúsculas para códigos de catálogo (`LAB`).

## 3. Dinero

- Montos en `NUMERIC(12,2)`, nunca `real`/`double precision`/`money`. Cantidades de inventario en `NUMERIC(12,3)`.
- La moneda es USD (Ecuador). Si algún día hay otra moneda, se agrega una columna `moneda char(3)` explícita.
- Los cálculos (totales, descuentos, IVA, cuadre) se hacen en SQL. En TS los montos viajan como `string`.
- `CHECK (monto >= 0)` salvo que el negativo tenga sentido de negocio y esté documentado.

## 4. Fechas y zona horaria

- Instantes en `timestamptz`. Fechas de jornada en `date`.
- La zona oficial es `America/Guayaquil` (`app.zona_horaria()`).
- **Nunca usar `current_date` ni `now()::date`**: dependen de la zona de la sesión (UTC en la nube). Usar:
  - `app.hoy()` → fecha de la jornada en Ecuador (acepta un `timestamptz` opcional: `app.hoy(created_at)`).
  - `app.ahora_local()` → `timestamp` local de Ecuador.

## 5. Roles y seguridad

Roles de aplicación (columna `perfil_usuario.rol`): `admin`, `recepcion`, `tecnico` (con `area` obligatoria: `LAB`, `ECO`, `RX`, `DEN`).

Helpers (`SECURITY DEFINER`, `STABLE`; un usuario inactivo o sin perfil obtiene `NULL`/`false`):

| Función                           | Devuelve                                                                   |
| --------------------------------- | -------------------------------------------------------------------------- |
| `app.rol_actual()`                | `text` — rol del usuario activo                                            |
| `app.es_admin()`                  | `boolean`                                                                  |
| `app.area_actual()`               | `text` — área del usuario activo                                           |
| `app.tiene_rol(variadic text[])`  | `boolean` — p. ej. `app.tiene_rol('admin','recepcion')`                    |
| `app.exigir_rol(variadic text[])` | `void` — lanza `42501` _"No tiene permisos para realizar esta operación."_ |

### RLS

- **Toda tabla nueva en `public` activa RLS** en la misma migración (deny-all) y declara políticas explícitas `TO authenticated`. Un test pgTAP falla si alguna tabla de `public` no tiene RLS.
- Permisos de tabla mínimos: `revoke all ... from anon, authenticated` y luego `grant` solo lo necesario. **Nunca `grant delete`**.
- En las políticas, envolver los helpers en `(select ...)` para que se evalúen una vez por consulta: `using ((select app.es_admin()))`.
- `anon` no tiene acceso a nada salvo lo que una RPC pública concreta exponga.

### RPC

- Toda operación que mueve caja o inventario es **una sola RPC transaccional** en `public`, `SECURITY DEFINER`, con `set search_path = ''` y nombres totalmente calificados.
- Su primera línea valida el rol: `perform app.exigir_rol('admin', 'recepcion');` y, si aplica, el área (`app.area_actual()`).
- `revoke execute ... from public, anon; grant execute ... to authenticated;`
- Errores de negocio con `raise exception using errcode = ..., message = '<texto en español para el usuario>', hint = '<CODIGO>'`. El catálogo de códigos y su mapeo en el frontend se define en `docs/contratos.md` (M0-06).

## 6. Sin borrado: anulación

- `DELETE` está revocado en todas las tablas de negocio (y bloqueado por trigger, M0-05).
- Se anula con `anulado_at`, `anulado_por`, `motivo_anulacion` (motivo obligatorio). Los usuarios se desactivan con `activo = false`.
- Toda tabla de negocio lleva el trigger de auditoría (`audit_log`, M0-05).

## 7. Integridad e índices

- `NOT NULL` por defecto; `NULL` solo cuando la ausencia tiene significado.
- FK siempre declaradas, `on delete restrict`.
- Índice en toda FK y en toda columna usada para filtrar o unir (Postgres no indexa las FK automáticamente).
- Unicidad de negocio con `UNIQUE` (p. ej. `(tipo_identificacion, identificacion)`).

## 8. Esquema actual

```mermaid
erDiagram
  auth_users ||--o| perfil_usuario : "id"
  area |o--o{ perfil_usuario : "area"
  area {
    text codigo PK "LAB|ECO|RX|DEN"
    text nombre UK
    text prefijo_turno UK
  }
  perfil_usuario {
    uuid id PK "FK auth.users"
    text nombre
    text rol "admin|recepcion|tecnico"
    text area FK "obligatoria si tecnico"
    text registro_profesional
    bool activo
    timestamptz created_at
    timestamptz updated_at
  }
```

| Tabla            | Lectura                       | Escritura                                                                          |
| ---------------- | ----------------------------- | ---------------------------------------------------------------------------------- |
| `area`           | todos los autenticados        | admin (insert/update)                                                              |
| `perfil_usuario` | el propio perfil; admin todos | admin (insert/update). Nadie puede cambiar su propio rol ni desactivarse (trigger) |
