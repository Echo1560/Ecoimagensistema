# Enlace seguro de resultados (M6-02)

M6-02 (RF-38, RNF-08, RNF-09). El paciente recibe un enlace (por correo, o por WhatsApp desde Recepción con M6-03), confirma su **fecha de nacimiento** y descarga sus resultados desde una página pública en español, sin usuario ni contraseña.

## Cómo funciona

```mermaid
sequenceDiagram
  participant P as Paciente (navegador)
  participant W as Página /#/r/<token>
  participant F as Edge Function resultados-paciente
  participant BD as Base de datos (RPC anon)
  participant S as Storage (bucket estudios)
  P->>W: abre el enlace
  W->>F: estado(token)
  F->>BD: estado_enlace_resultado
  BD-->>W: OK / VENCIDO / BLOQUEADO / NO_ENCONTRADO
  P->>W: fecha de nacimiento
  W->>F: abrir(token, fecha)
  F->>BD: abrir_enlace_resultado (cuenta intentos)
  BD-->>W: estudios de la orden
  P->>W: Ver informe / Descargar archivo
  W->>F: descargar(token, fecha, estudio, archivo?)
  F->>BD: descargar_resultado (registra la descarga)
  F->>S: firma la ruta (60 s, service role)
  F-->>W: informe (se imprime / guarda como PDF) o URL firmada
```

- **Un enlace = una orden.** Muestra todos sus estudios: los `COMPLETADO`/`ENTREGADO` con su informe de laboratorio (versión firmada vigente) y sus archivos; los demás como «Todavía en proceso». Una orden anulada deja el enlace sin efecto.
- **Token**: 32 bytes aleatorios (64 hexadecimales). En la base solo queda su **hash SHA-256** (`enlace_resultado.token_hash`), ni en la tabla ni en la auditoría aparece el token. Va en el fragmento de la URL (`#/r/...`): el navegador no lo envía al servidor web.
- **Vence a los 7 días** («Enlace vencido, acérquese al centro.»).
- **Fecha de nacimiento**: 5 incorrectas seguidas bloquean el enlace **15 minutos** (ni la correcta abre mientras dura). Acertar reinicia la cuenta. A los **20 fallos en total** el enlace queda bloqueado definitivamente: con 7 días de vida limita las adivinanzas a 20 de ~36 000 fechas posibles.
- **Cada descarga** queda en `descarga_resultado` (`informe_lab:<estudio>:v<n>` o `archivo_estudio:<id>`), inmutable, solo la ve el admin. Es el equivalente de `acceso_expediente` para quien no tiene usuario. Cada intento (acierto o fallo) queda también en `audit_log` (tabla `enlace_resultado`, actor: sistema).
- **El informe de laboratorio** se muestra en la página con el mismo formato A4 del sistema; «Imprimir o guardar PDF» lo imprime (como en M3-04, el PDF se genera en el navegador). Los **archivos** (PDF/JPG/PNG de eco y rayos X) se descargan con una URL firmada de 60 segundos.

## Quién crea los enlaces

| Origen                                  | Cómo                                                                                                                                                                                                                                                                                              |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Recepción / admin** (WhatsApp, M6-03) | `crear_enlace_resultado(orden)` → `{ token, expira_at }`; la URL se arma con `urlEnlaceResultado(token)` (misma dirección del sistema que usa Recepción). Exige algún estudio listo (`SIN_RESULTADOS_LISTOS`).                                                                                    |
| **Aviso de RESULTADO por correo**       | El despachador de notificaciones (M6-01) crea un enlace por aviso. Su token es `HMAC-SHA256(enlaces_resultado_clave, 'notificacion:<id>')`: un reintento manda **el mismo** enlace, así el correo sigue siendo idempotente sin guardar el token. El correo lo incluye si existe `RESULTADOS_URL`. |

La clave `enlaces_resultado_clave` la crea la migración en Vault (32 bytes aleatorios) y **no se rota** en cada deploy. Rotarla (borrar el secreto y crear otro) solo afecta a los reintentos de avisos ya enviados: saldrían sin enlace.

## Configuración

| Nombre                                               | Dónde                                             | Valor                                                                                                                                                                                                                                                            |
| ---------------------------------------------------- | ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `enlaces_resultado_clave`                            | Vault                                             | Automático (migración).                                                                                                                                                                                                                                          |
| `RESULTADOS_URL`                                     | Secreto de la Edge Function enviar-notificaciones | URL pública del sistema. Nube: la carga `deploy.yml` desde la variable `APP_URL` o, si falta, `https://<usuario>.github.io/<repo>/`. Local: la del servidor del centro, p. ej. `http://192.168.1.10:8080/`. Sin ella, el correo dice que se retire en el centro. |
| `[functions.resultados-paciente] verify_jwt = false` | `supabase/config.toml`                            | La página es pública. La función solo usa la anon key para las RPC y la service role para firmar.                                                                                                                                                                |

En el despliegue local sin internet (M7-02) la función se copia igual que las demás; el paciente solo podrá abrir el enlace desde la red del centro.

## API de la Edge Function `resultados-paciente`

`POST /functions/v1/resultados-paciente`, JSON. Sin sesión.

| Acción      | Body                                                           | Respuesta `200`                                                                                                                                                                                                   |
| ----------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `estado`    | `{ accion, token }`                                            | `{ estado }` (+ `bloqueado_hasta`)                                                                                                                                                                                |
| `abrir`     | `{ accion, token, fecha_nacimiento: 'AAAA-MM-DD' }`            | `{ estado: 'OK', paciente, orden, fecha, expira_at, estudios[{ id, servicio, area, listo, informe, archivos[] }] }`                                                                                               |
| `descargar` | `{ accion, token, fecha_nacimiento, estudio_id, archivo_id? }` | Sin `archivo_id`: `{ estado: 'OK', tipo: 'INFORME', informe }`. Con: `{ estado: 'OK', tipo: 'ARCHIVO', url, expira_en: 60, nombre, tipo_mime }` (`url` relativa: `/storage/v1/object/sign/...&download=<nombre>`) |

`estado` distinto de `OK`: `NO_ENCONTRADO`, `VENCIDO`, `BLOQUEADO` (con `bloqueado_hasta` si es temporal), `FECHA_INCORRECTA` (con `intentos_restantes`), `NO_DISPONIBLE` (estudio o archivo que no es de la orden o no está listo). Errores: `400 DATO_INVALIDO` (token que no son 64 hexadecimales, fecha inexistente), `405`, `500 CONFIGURACION` / `DESCONOCIDO`, `502 ARCHIVO_NO_DISPONIBLE`.

## Operación

```sql
-- Enlaces de una orden y su estado
select id, notificacion_id, created_by, expira_at, intentos_fallidos, fallos_totales, bloqueado_hasta, ultimo_acceso_at
from public.enlace_resultado where orden_id = <orden_id> order by id;
-- Descargas de una orden
select d.fecha, d.recurso from public.descarga_resultado d
join public.enlace_resultado e on e.id = d.enlace_id where e.orden_id = <orden_id> order by d.fecha;
-- Desbloquear un enlace (paciente que se equivocó; como postgres)
update public.enlace_resultado set intentos_fallidos = 0, fallos_totales = 0, bloqueado_hasta = null where id = <id>;
```

Si el paciente perdió el enlace o venció, Recepción genera uno nuevo (botón de WhatsApp); los anteriores siguen hasta su vencimiento.
