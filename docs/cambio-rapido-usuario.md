# Cambio rápido de usuario con PIN (TITA-246)

Para pasar de una persona a otra en Recepción sin escribir correo y contraseña. Cada usuario define un **PIN de 4 a 6 dígitos** en «Mi cuenta». El botón **Bloquear / Cambiar usuario** cierra la sesión y muestra una tarjeta por cada usuario que **inició sesión con contraseña en ese navegador en las últimas 12 h**; se elige la tarjeta y se escribe el PIN. No hay cierre automático por inactividad: solo bloqueo manual. Funciona en `deploy/local` sin internet (no usa Realtime ni servicios externos).

## Modelo de seguridad

- El PIN se verifica **en el servidor**: hash bcrypt (`pgcrypto`, costo 10) en `app.pin_usuario`. Nunca se guarda ni se registra en claro, ni en el navegador, ni en `audit_log` (las tres tablas están en el esquema `app`, sin permisos para `anon`, `authenticated` ni `service_role`).
- **El navegador no guarda tokens de otros usuarios.** Al bloquear se cierra la sesión actual; con el PIN correcto la Edge Function emite una sesión **nueva** (enlace mágico de la Admin API canjeado al instante, sin enviar correo). Con un PIN incorrecto no hay nada que usar.
- «Este usuario inició sesión aquí» = fila en `app.dispositivo_usuario` con el SHA-256 de un secreto aleatorio del navegador (32 bytes, 64 hex, guardado en `localStorage`). Vale 12 h **desde el inicio de sesión con contraseña** (claim `amr` del JWT). Una sesión nacida de un PIN (`amr = otp`) no puede registrar el navegador, definir el PIN ni extender las 12 h.
- **5 PIN incorrectos seguidos bloquean el PIN.** Solo se desbloquea con un inicio de sesión con contraseña (`registrar_dispositivo`) o definiendo un PIN nuevo desde una sesión con contraseña. Un navegador no registrado recibe `NO_DISPONIBLE` sin que se mire el PIN ni se gasten intentos del usuario.
- El PIN no puede ser obvio (`0000`, `1234`, `654321`): `PIN_DEBIL`.
- Auditoría: `app.evento_cambio_usuario` (solo agregar): `PIN_DEFINIDO`, `PIN_QUITADO`, `DISPOSITIVO_REGISTRADO`, `CAMBIO_PIN`, `PIN_INCORRECTO`, `PIN_BLOQUEADO`, `PIN_DESBLOQUEADO`. Solo el admin la lee con `eventos_cambio_usuario()`.
- Una sesión nacida de un PIN tampoco cambia correo ni contraseña, ni crea o elimina cuentas (TITA-288). El cambio directo en Auth (`PUT /auth/v1/user`) lo rechaza la base con cualquier sesión.

## Contrato para el frontend

Todas las RPC con la sesión del usuario (`authenticated`). Errores: `{ message, hint }` (ver `contratos.md`).

| RPC                                         | Cuándo                                                                                        | Devuelve / errores                                                                                                                 |
| ------------------------------------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `registrar_dispositivo(p_dispositivo)`      | Justo después de **iniciar sesión con contraseña** (y cada vez), con el secreto del navegador | `{ expira_at, pin_definido }`. Desbloquea el PIN. `REQUIERE_CONTRASENA` si la sesión vino de un PIN.                               |
| `definir_pin(p_pin)`                        | «Mi cuenta» → definir o cambiar PIN                                                           | `void`. `DATO_INVALIDO` (no son 4–6 dígitos), `PIN_DEBIL`, `REQUIERE_CONTRASENA` (pedir que cierre sesión y entre con contraseña). |
| `quitar_pin()`                              | «Mi cuenta» → quitar PIN                                                                      | `void`                                                                                                                             |
| `estado_pin()`                              | Pintar «Mi cuenta»                                                                            | `{ pin_definido, bloqueado, sesion_con_contrasena }`                                                                               |
| `olvidar_dispositivo(p_dispositivo)`        | **Cerrar sesión** del todo (no al bloquear)                                                   | `void`                                                                                                                             |
| `eventos_cambio_usuario(p_desde, p_limite)` | Auditoría (admin)                                                                             | filas `{ id, fecha, usuario_id, usuario, evento, dispositivo }`                                                                    |

Flujo del frontend:

1. Primera vez: crear el secreto del navegador (`crypto.getRandomValues(32)` → 64 hex) y guardarlo en `localStorage`.
2. Inicio de sesión con contraseña → `registrar_dispositivo`.
3. **Bloquear**: `supabase.auth.signOut()` (sin `olvidar_dispositivo`) y mostrar la pantalla de bloqueo.
4. Pantalla de bloqueo (sin sesión): `POST /functions/v1/cambiar-usuario` (ver abajo). Con `OK`, `supabase.auth.setSession(sesion)`.
5. **Cerrar sesión** del todo: `olvidar_dispositivo` y luego `signOut`.

### Edge Function `cambiar-usuario` (sin JWT: `verify_jwt = false`)

`POST /functions/v1/cambiar-usuario`, JSON, con las cabeceras habituales (`apikey`).

| Petición                                             | Respuesta 200                                                                                 |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `{ accion: 'listar', dispositivo }`                  | `{ estado: 'OK', usuarios: [{ id, nombre, rol, area, pin_definido, bloqueado, expira_at }] }` |
| `{ accion: 'entrar', dispositivo, usuario_id, pin }` | `{ estado: 'OK', sesion: { access_token, refresh_token } }`                                   |
|                                                      | `{ estado: 'PIN_INCORRECTO', intentos_restantes }`                                            |
|                                                      | `{ estado: 'BLOQUEADO' }` → pedir la contraseña completa                                      |
|                                                      | `{ estado: 'SIN_PIN' }` / `{ estado: 'NO_DISPONIBLE' }` → pedir la contraseña                 |

Otros códigos: `400 DATO_INVALIDO`, `405`, `500 CONFIGURACION | DESCONOCIDO`, `502 SESION_NO_EMITIDA` (usar la contraseña). La respuesta nunca incluye el correo del usuario.

## Verificación

- pgTAP: `supabase/tests/39_cambio_rapido_usuario_test.sql` (51 pruebas: PIN solo con sesión por contraseña, hash bcrypt, 12 h, 5 fallos = bloqueo, navegador ajeno no gasta intentos, desbloqueo con contraseña, auditoría, privilegios).
- Vitest: `supabase/functions/cambiar-usuario/logica.test.ts`.
- Reversión: `supabase/rollbacks/20261223130000_cambio_rapido_usuario.down.sql`.
