# Notificaciones por correo (outbox)

M6-01 (RF-37, RF-38, RNF-12, RNF-17). El sistema avisa al paciente por correo cuando se crea su orden (confirmación de **turno**) y cuando un estudio queda **completado** (aviso de **resultado**). Si el paciente no tiene correo no se encola nada; Recepción puede usar el botón de WhatsApp (M6-03).

Los avisos se guardan primero en una **cola persistente** (`public.notificacion`) en la misma transacción que crea la orden o firma el estudio. Así, sin internet nada se pierde: el aviso queda `PENDIENTE` y sale solo cuando vuelve la conexión.

## Cómo funciona

```mermaid
sequenceDiagram
  participant R as crear_orden / firma del estudio
  participant BD as public.notificacion
  participant Cron as pg_cron (cada 2 min)
  participant Fn as Edge Function enviar-notificaciones
  participant P as Proveedor de correo (Resend)
  R->>BD: INSERT (PENDIENTE) por trigger
  Cron->>BD: app.despachar_notificaciones()
  BD->>Fn: POST por pg_net (una por notificación) → ENVIANDO
  Fn->>P: envía el correo (Idempotency-Key = notificacion-<id>)
  Fn-->>BD: 200 / 422 / 503 (pg_net guarda la respuesta)
  Cron->>BD: siguiente pasada: ENVIADA, FALLIDA o PENDIENTE con espera
```

- **Encolar**: triggers `orden_notificar_turno` (AFTER INSERT en `orden`) y `estudio_notificar_resultado` (al pasar a `COMPLETADO`). Una notificación por orden (TURNO) y por estudio (RESULTADO) y canal.
- **Despachar**: `app.despachar_notificaciones()` corre como sistema (pg_cron, sin JWT: en `audit_log` queda con usuario `NULL`). En cada pasada:
  1. Lee las respuestas de pg_net de los envíos en curso.
  2. Cancela las de órdenes anuladas o pacientes que ya no tienen correo (`CANCELADA`) y marca `FALLIDA` las que vencieron.
  3. Envía hasta 20 `PENDIENTE` cuya hora de reintento llegó. Usa el correo **vigente** del paciente.
- **La Edge Function no toca la base de datos**: arma el correo en español (sin valores clínicos) y lo entrega al proveedor. El estado lo decide SQL según su respuesta.

| Respuesta de la función                                          | Estado                                                    |
| ---------------------------------------------------------------- | --------------------------------------------------------- |
| `200` enviado                                                    | `ENVIADA` (`enviada_at`)                                  |
| `422` rechazo definitivo (dirección inválida, 4xx del proveedor) | `FALLIDA` (`ultimo_error`)                                |
| `503` proveedor caído, sin internet, límite (429)                | `PENDIENTE`, `intentos` + 1, espera 1, 2, 4… hasta 60 min |
| `503` con `"codigo": "CORREO_NO_CONFIGURADO"`                    | `NO_CONFIGURADA`: sin reintentos ni intento gastado       |
| `401`/`500` (secreto o configuración de la función)              | `PENDIENTE` con espera (se arregla sin perder el aviso)   |
| sin respuesta 10 min después                                     | `PENDIENTE` con espera                                    |

- **Vencimiento**: un TURNO deja de intentarse a los **2 días** y un RESULTADO a los **7 días** (lo que dura el enlace de resultados de M6-02). Entonces queda `FALLIDA` con el último error.
- **Duplicados**: si se pierde una respuesta y el correo ya había salido, el reintento usa la misma `Idempotency-Key`; Resend no lo envía dos veces dentro de 24 horas.
- **Quién ve la cola**: admin y Recepción (`select` en `public.notificacion`). Nadie escribe con su sesión; solo los triggers y el despachador. Los técnicos no la ven (no ven el contacto del paciente).

## Estados

```mermaid
stateDiagram-v2
  [*] --> PENDIENTE
  PENDIENTE --> ENVIANDO : despachar
  ENVIANDO --> ENVIADA : 200
  ENVIANDO --> FALLIDA : 422
  ENVIANDO --> PENDIENTE : 503 / sin respuesta
  ENVIANDO --> NO_CONFIGURADA : 503 CORREO_NO_CONFIGURADO
  NO_CONFIGURADA --> PENDIENTE : reanudar (vigente)
  NO_CONFIGURADA --> FALLIDA : reanudar (vencida)
  PENDIENTE --> FALLIDA : venció
  PENDIENTE --> CANCELADA : orden anulada / paciente sin correo
```

## Configuración

| Nombre                   | Dónde                       | Obligatorio     | Valor                                                                                       |
| ------------------------ | --------------------------- | --------------- | ------------------------------------------------------------------------------------------- |
| `NOTIFICACIONES_SECRETO` | Secreto de la Edge Function | Sí              | Secreto compartido con la base (mínimo 32 caracteres; solo letras, números, `-` y `_`)      |
| `notificaciones_url`     | Vault                       | Sí              | URL de la función, p. ej. `https://<ref>.supabase.co/functions/v1/enviar-notificaciones`    |
| `notificaciones_secreto` | Vault                       | Sí              | El mismo valor de `NOTIFICACIONES_SECRETO`                                                  |
| `CORREO_PROVEEDOR`       | Secreto de la Edge Function | No              | `resend` (por defecto; es el único implementado)                                            |
| `CORREO_API_KEY`         | Secreto de la Edge Function | Sí, para enviar | Clave de API del proveedor                                                                  |
| `CORREO_REMITENTE`       | Secreto de la Edge Function | Sí, para enviar | `Ecoimagen Rocafuerte <notificaciones@su-dominio>` (dominio verificado en el proveedor)     |
| `RESULTADOS_URL`         | Secreto de la Edge Function | No              | URL pública del sistema. Con ella el aviso de RESULTADO lleva el enlace de descarga (M6-02) |

Mientras falten los de Vault, el despachador no envía nada (aviso `Notificaciones sin configurar` en el log de Postgres).

### Correo no configurado (`NO_CONFIGURADA`)

Si falta `CORREO_API_KEY` o `CORREO_REMITENTE`, si `CORREO_REMITENTE` no es válido o si `CORREO_PROVEEDOR` no existe, la función responde `503` con `{"codigo": "CORREO_NO_CONFIGURADO", "message": ...}` sin llamar al proveedor. El despachador no lo trata como un fallo del envío: deja la notificación en **`NO_CONFIGURADA`**, devuelve el intento (`intentos` no sube) y no la reintenta. Así cada aviso hace **una** petición y deja **una** entrada clara en `audit_log` (`ultimo_error` dice qué falta), en vez de reintentar cada pocos minutos hasta vencer. La demo funciona igual sin Resend: los avisos quedan `NO_CONFIGURADA`.

`CORREO_REMITENTE` se valida antes de usarlo: `correo@dominio` o `Nombre <correo@dominio>` (el nombre puede ir entre comillas), sin saltos de línea ni caracteres de control (evita inyectar cabeceras), máximo 200 caracteres. `CORREO_API_KEY` no puede tener espacios ni caracteres de control. Un valor rechazado cuenta como «no configurado».

Después de configurar el correo, reanude los avisos aparcados (como `postgres`, en el SQL Editor o con psql):

```sql
select app.reanudar_notificaciones_no_configuradas();
-- {"reanudadas": n, "vencidas": m}: las vigentes vuelven a PENDIENTE y salen en la
-- siguiente pasada; las que ya vencieron quedan FALLIDA.
```

### Proveedor de correo (plan gratis)

Se usa [Resend](https://resend.com) (plan gratis: 3 000 correos al mes, 100 al día). Hace falta crear la cuenta, verificar un dominio del centro (registros DNS) y crear una API key con permiso _Sending access_. Sin dominio verificado, Resend solo deja enviar al correo del dueño de la cuenta (sirve para probar). Para otro proveedor se agrega un adaptador en `supabase/functions/enviar-notificaciones/logica.ts` (`elegirProveedor`).

### Nube (demo)

Automático en `deploy.yml` (job `functions`, paso _Configurar el envío de notificaciones_): genera `NOTIFICACIONES_SECRETO` en cada deploy, lo carga en la función y en Vault, y carga el correo si el dueño definió el secret `CORREO_API_KEY` y la variable `CORREO_REMITENTE` (ver [despliegue.md](despliegue.md#secretos-y-variables)). Sin correo, el deploy funciona y avisa con un _warning_.

### Local con la CLI de Supabase

1. En `supabase/functions/.env` (está en `.gitignore`) agregue `NOTIFICACIONES_SECRETO=<secreto>`, `CORREO_API_KEY=...` y `CORREO_REMITENTE=...`, y sirva las funciones con `supabase functions serve --env-file supabase/functions/.env`.
2. Guarde la URL y el mismo secreto en Vault (Git Bash):

   ```bash
   read -rs NOTIFICACIONES_SECRETO && export NOTIFICACIONES_SECRETO   # pegar el secreto
   export NOTIFICACIONES_URL=http://supabase_kong_ecoimagen:8000/functions/v1/enviar-notificaciones
   bash scripts/sql-vault-notificaciones.sh | docker exec -i supabase_db_ecoimagen psql -U postgres -d postgres -v ON_ERROR_STOP=1
   ```

### Despliegue local sin internet (M7-02)

Lo hace el paquete de [instalacion-local.md](instalacion-local.md): pasa `NOTIFICACIONES_SECRETO` y `CORREO_*` a la función, carga Vault con `http://proxy:8000/functions/v1/enviar-notificaciones` y la función valida su secreto. Sin internet, el servidor del centro sigue encolando; los correos salen cuando vuelve la conexión.

## Operación

```sql
-- Estado de la cola
select estado, tipo, count(*) from public.notificacion group by 1, 2 order by 1, 2;
-- Pendientes con error (proveedor caído, sin internet)
select id, tipo, destinatario, intentos, ultimo_error, proximo_intento_at
from public.notificacion where estado in ('PENDIENTE', 'ENVIANDO') order by proximo_intento_at;
-- Forzar una pasada ahora (como postgres)
select app.despachar_notificaciones();
-- Ejecuciones de la tarea
select * from cron.job_run_details
where jobid = (select jobid from cron.job where jobname = 'enviar-notificaciones')
order by start_time desc limit 10;
```

- **Aparcadas por correo sin configurar**: `select count(*) from public.notificacion where estado = 'NO_CONFIGURADA';` y, ya configurado, `select app.reanudar_notificaciones_no_configuradas();`.
- **Reintentar ya** una pendiente: `update public.notificacion set proximo_intento_at = now() where id = <id> and estado = 'PENDIENTE';` (como `postgres`).
- **Pausar**: `select cron.unschedule('enviar-notificaciones');`. Para reactivarla, use el `cron.schedule(...)` de la migración `20261214060000_notificaciones.sql`.
- **Enlace de resultados (M6-02)**: el aviso de RESULTADO lleva un enlace seguro (`<RESULTADOS_URL>#/r/<token>`, 7 días) si existe `RESULTADOS_URL`; el token es estable entre reintentos. Ver [enlace-resultados.md](enlace-resultados.md).
- **Fuera de alcance**: la API de WhatsApp (el canal `WHATSAPP` existe en la tabla, pero el despachador solo envía `EMAIL`).

## Privacidad: datos que salen a un tercero

Con el correo activado (`CORREO_API_KEY` y `CORREO_REMITENTE` cargados), cada aviso entrega a **Resend** (empresa de EE. UU., que actúa como encargado del tratamiento) estos datos del paciente:

- su **correo electrónico** y su **nombre y apellidos**;
- el **contenido del mensaje**: código y fecha de la orden, turnos y áreas, o el nombre del estudio listo (p. ej. «Ecografía abdominal»), y en el aviso de RESULTADO el **enlace de resultados** con su token ([enlace-resultados.md](enlace-resultados.md#por-dónde-pasa-el-token-exposición)).

**No** se envían valores ni informes clínicos, cédula, teléfono ni fecha de nacimiento. Aun así, saber que alguien se hizo un estudio en un centro médico es un dato de salud.

Qué implica para el dueño:

- **Base legal y aviso**: informar al paciente (p. ej. en el consentimiento o al registrar el correo) que los avisos se envían por un proveedor externo, y que dar el correo es opcional. Sin correo no se encola nada y Recepción puede usar WhatsApp.
- **Contrato con el proveedor**: aceptar el acuerdo de tratamiento de datos (DPA) de Resend y revisar su política de retención; los correos enviados quedan visibles en su panel durante un tiempo.
- **Transferencia internacional**: los datos se procesan fuera de Ecuador (Ley Orgánica de Protección de Datos Personales). Si no se quiere, basta con no configurar el correo: los avisos quedan `NO_CONFIGURADA` y nada sale.
- **Acceso a la cuenta**: la cuenta de Resend y su API key dan acceso a ese historial; protéjalas (2FA, una sola persona responsable) y rote la clave si se filtra.

## Resumen diario para el dueño (TITA-250)

- **Qué es**: un correo con la jornada del día (ingresos por forma de pago y por área, órdenes y estudios, egresos, utilidad y alertas: estudios atrasados, inventario, cajas abiertas). Las cifras salen de las mismas funciones que el Panel del negocio (`app.panel_cifras`, `app.panel_movimientos`), así que coinciden.
- **Cuándo se genera**: (1) al **cerrar la última caja abierta** de la jornada (trigger `sesion_caja_resumen_diario`; si falla, el cierre de caja no se cae); (2) como **respaldo** con `pg_cron` (`resumen-diario`, cada 5 min) una vez por jornada desde la hora configurada (`config_resumen_diario.hora`, por defecto 21:00 de Ecuador); (3) a pedido con `public.generar_resumen_diario(fecha)` (admin y dueño).
- **Uno por día**: `public.resumen_diario` tiene una fila por fecha. Si se reabre y se vuelve a cerrar una caja y las cifras no cambiaron (`huella`), no pasa nada; si cambiaron, sube `version`, se cancelan los avisos pendientes de la versión anterior y se encola la nueva.
- **Quién lo recibe**: admin y dueño activos que lo activen en «Mi cuenta» (`public.suscribir_resumen_diario(boolean)`; `public.mi_resumen_diario()` devuelve `{suscrito, correo, hora}`). Va al correo de su cuenta de acceso.
- **Cola**: se encola en `public.notificacion` con `tipo = 'RESUMEN_DIARIO'` (canal EMAIL, `usuario_id`, `resumen_fecha`, `resumen_version`; vence a los 2 días). Sin correo configurado queda `NO_CONFIGURADA`; sin internet, `PENDIENTE` con reintentos, como cualquier otra. Recepción no ve estas filas.
- **Tarjeta de Inicio**: `public.resumen_diario(fecha default ayer)` devuelve `{fecha, guardado, version, origen, generado_at, datos}`; si aún no existe lo calcula al vuelo sin guardarlo ni avisar. Admin y dueño.
- **Privacidad**: el correo lleva cifras del negocio pero ningún dato de pacientes.
