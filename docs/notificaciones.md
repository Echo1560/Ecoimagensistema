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

| Respuesta de la función                                              | Estado                                                    |
| -------------------------------------------------------------------- | --------------------------------------------------------- |
| `200` enviado                                                        | `ENVIADA` (`enviada_at`)                                  |
| `422` rechazo definitivo (dirección inválida, 4xx del proveedor)     | `FALLIDA` (`ultimo_error`)                                |
| `503` proveedor caído, sin internet, límite (429), correo sin config | `PENDIENTE`, `intentos` + 1, espera 1, 2, 4… hasta 60 min |
| `401`/`500` (secreto o configuración de la función)                  | `PENDIENTE` con espera (se arregla sin perder el aviso)   |
| sin respuesta 10 min después                                         | `PENDIENTE` con espera                                    |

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

Mientras falten los de Vault, el despachador no envía nada (aviso `Notificaciones sin configurar` en el log de Postgres). Mientras falte el correo, la función responde `503` y todo queda `PENDIENTE` hasta vencer.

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

Igual que la limpieza de adjuntos ([adjuntos-huerfanos.md](adjuntos-huerfanos.md#despliegue-local-sin-internet-m7-02)): copiar la función, pasar `NOTIFICACIONES_SECRETO` y `CORREO_*` en `environment:` del servicio `functions`, `FUNCTIONS_VERIFY_JWT=false` (la función valida su secreto) y cargar Vault con `NOTIFICACIONES_URL=http://kong:8000/functions/v1/enviar-notificaciones`. Sin internet, el servidor del centro sigue encolando; los correos salen cuando vuelve la conexión.

## Operación

```sql
-- Estado de la cola
select estado, tipo, count(*) from public.notificacion group by 1, 2 order by 1, 2;
-- Pendientes con error (proveedor caído, sin internet, sin configurar)
select id, tipo, destinatario, intentos, ultimo_error, proximo_intento_at
from public.notificacion where estado in ('PENDIENTE', 'ENVIANDO') order by proximo_intento_at;
-- Forzar una pasada ahora (como postgres)
select app.despachar_notificaciones();
-- Ejecuciones de la tarea
select * from cron.job_run_details
where jobid = (select jobid from cron.job where jobname = 'enviar-notificaciones')
order by start_time desc limit 10;
```

- **Reintentar ya** una pendiente: `update public.notificacion set proximo_intento_at = now() where id = <id> and estado = 'PENDIENTE';` (como `postgres`).
- **Pausar**: `select cron.unschedule('enviar-notificaciones');`. Para reactivarla, use el `cron.schedule(...)` de la migración `20261214060000_notificaciones.sql`.
- **Enlace de resultados (M6-02)**: el aviso de RESULTADO lleva un enlace seguro (`<RESULTADOS_URL>#/r/<token>`, 7 días) si existe `RESULTADOS_URL`; el token es estable entre reintentos. Ver [enlace-resultados.md](enlace-resultados.md).
- **Fuera de alcance**: la API de WhatsApp (el canal `WHATSAPP` existe en la tabla, pero el despachador solo envía `EMAIL`).
