# Archivos de estudios (M3-02)

Informes PDF e imágenes de Ecografía, Rayos X y Dental (y PDF que exporten los equipos de Laboratorio). Cubre RF-12, RNF-08, RNF-09 y RNF-18.

Migraciones: `supabase/migrations/20261205120000_archivo_estudio.sql` y `20261207050000_nombre_archivo_estudio.sql`. Frontend: `src/lib/almacenamiento.ts`. Edge Function: `supabase/functions/url-archivo-estudio/`.

## Cómo funciona

```mermaid
sequenceDiagram
  participant N as Navegador
  participant S as Storage (bucket estudios)
  participant DB as Postgres
  participant F as Edge Function url-archivo-estudio
  N->>S: upload <estudio_id>/<uuid>.<ext> (JWT del usuario)
  S->>DB: política INSERT estudios_insert + trigger de tipo
  N->>DB: rpc registrar_archivo_estudio(estudio, ruta, nombre)
  N->>F: POST { archivo_id } (JWT del usuario)
  F->>DB: rpc acceder_archivo_estudio(archivo) con el JWT del usuario
  DB-->>DB: valida rol y área; INSERT en acceso_expediente
  F->>S: createSignedUrl(ruta, 60 s) con la service role
  F-->>N: { url: /storage/v1/object/sign/..., expira_en: 60 }
```

- **Bucket `estudios` privado**: solo `application/pdf`, `image/jpeg` e `image/png`, hasta **20 MB** por archivo (lo aplica Storage).
- **Ruta**: `<estudio_id>/<uuid>.<pdf|jpg|jpeg|png>`. La genera el frontend; nunca se usa el nombre del archivo. La extensión debe coincidir con el tipo MIME (política INSERT y trigger `estudios_validar_objeto`, que también aplica a la service role).
- **Subir**: admin en cualquier estudio; técnico solo en estudios **de su área**. Nadie sube a un estudio `ANULADO` o `ENTREGADO`. Recepción no sube.
- **Registrar**: después de subir, `registrar_archivo_estudio` crea la fila en `archivo_estudio`. Solo registra un objeto que existe y que **subió el mismo usuario**; el tipo y el tamaño se leen de Storage, no del cliente. La extensión del **nombre original** (el que usa la descarga) debe corresponder a ese tipo, sin distinguir mayúsculas: un PDF no se registra como `resultado.exe` ni sin extensión. Del nombre se quitan los controles bidireccionales (U+202A–U+202E, U+2066–U+2069), que disfrazan la extensión en pantalla.
- **Leer**: el bucket **no tiene política SELECT**, así que nadie (ni el admin) puede firmar URLs ni descargar directamente con su sesión. La única vía es la Edge Function `url-archivo-estudio`: primero llama a `acceder_archivo_estudio` **con el JWT del usuario** (la BD valida rol y área y registra el acceso en `acceso_expediente`) y solo entonces firma una URL de **60 segundos** con la service role. Un intento rechazado no deja registro ni URL.
- **Quién ve**: admin, todos; técnico, los de su área; Recepción, solo estudios `COMPLETADO` o `ENTREGADO` (reimpresión, M3-07). Un usuario sin rol, inactivo o `anon` no ve nada.
- **Sin borrado ni reemplazo**: no hay políticas UPDATE/DELETE; `archivo_estudio` no admite UPDATE ni DELETE y está auditada; el trigger `estudios_proteger_borrado` impide borrar por la API de Storage un archivo registrado y `estudios_proteger_reemplazo` impide reemplazarlo, renombrarlo o moverlo (ambos también con la service role).
- **Registro de accesos**: cada URL entregada deja una fila en `acceso_expediente` con `recurso = 'archivo_estudio:<id>'`, el paciente de la orden y el usuario.

### Archivos subidos y no registrados

Si la subida funciona pero el registro falla (p. ej. se cortó la red), el objeto queda en el bucket sin fila en `archivo_estudio`. Nadie puede leerlo (no hay política SELECT y la Edge Function solo firma archivos registrados) y ocupa espacio. Se puede listar con:

```sql
select o.name, o.created_at
from storage.objects o
where o.bucket_id = 'estudios'
  and not exists (select 1 from public.archivo_estudio a where a.ruta = o.name);
```

y borrar con la API de Storage (service role). Una limpieza automática como la de `adjuntos-orden` ([adjuntos-huerfanos.md](adjuntos-huerfanos.md)) queda pendiente (la UI de carga de M3-05 ya está en uso).

## API

### Frontend (`src/lib/almacenamiento.ts`)

| Función                                       | Qué hace                                                                                       |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `errorArchivoEstudio(file)`                   | Mensaje en español si el archivo no sirve (tipo, extensión, vacío, > 20 MB), o `null`          |
| `subirArchivoEstudio(estudioId, file)`        | Valida, sube a `<estudio_id>/<uuid>.<ext>` y registra. Devuelve la fila de `archivo_estudio`   |
| `listarArchivosEstudio(estudioId)`            | Archivos del estudio en orden de subida (la RLS filtra)                                        |
| `urlArchivoEstudio(archivoId, { descargar })` | URL absoluta firmada (60 s). Con `descargar: true` el navegador lo baja con su nombre original |

Constantes: `BUCKET_ESTUDIOS`, `TAMANO_MAXIMO_ARCHIVO_ESTUDIO`, `TIPOS_ARCHIVO_ESTUDIO`, `ACCEPT_ARCHIVO_ESTUDIO` (para `<input accept>`).

### Tabla `archivo_estudio`

`id`, `estudio_id`, `ruta` (única), `nombre_original`, `tipo_mime`, `tamano_bytes`, `created_at`, `created_by`. Solo `select` (RLS: ver _Quién ve_). Escritura solo por RPC.

### `registrar_archivo_estudio(p_estudio_id bigint, p_ruta text, p_nombre_original text) → jsonb`

Roles: admin; técnico del área del estudio. Devuelve la fila como JSON.

| Error              | Cuándo                                                                                                                                                         |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PERMISO_DENEGADO` | Recepción, usuario sin rol o inactivo                                                                                                                          |
| `NO_ENCONTRADO`    | el estudio no existe, es de otra área, o está `ANULADO`/`ENTREGADO`                                                                                            |
| `DATO_INVALIDO`    | ruta con otro formato o de otro estudio; nombre vacío o > 255; objeto inexistente o de otro usuario; tipo no coincide con la extensión de la ruta o del nombre |
| `DUPLICADO`        | el archivo ya está registrado                                                                                                                                  |

### `acceder_archivo_estudio(p_archivo_id bigint) → jsonb`

Roles: admin, recepción, técnico (con las reglas de _Quién ve_). Registra el acceso y devuelve `{ id, ruta, nombre_original, tipo_mime }`. La llama la Edge Function; el frontend no la necesita. Errores: `PERMISO_DENEGADO` (sin rol o inactivo), `NO_ENCONTRADO` (no existe o no lo puede ver; mismo mensaje en ambos casos).

### Edge Function `url-archivo-estudio` (`POST`, JWT obligatorio)

Body: `{ "archivo_id": 7, "descargar": false }`. Respuesta OK:

```json
{
  "url": "/storage/v1/object/sign/estudios/15/<uuid>.pdf?token=...",
  "expira_en": 60,
  "nombre": "Informe eco.pdf",
  "tipo_mime": "application/pdf"
}
```

La `url` es **relativa**: dentro del servidor autoalojado `SUPABASE_URL` es una dirección interna (`http://kong:8000`), así que el frontend le antepone `VITE_SUPABASE_URL` (lo hace `urlArchivoEstudio`). Usa las variables que Supabase inyecta en toda función (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`); no necesita secretos propios.

| Estado | `hint`                  | Cuándo                                                 |
| ------ | ----------------------- | ------------------------------------------------------ |
| 400    | `DATO_INVALIDO`         | body inválido (`archivo_id` entero positivo)           |
| 401    | `SESION_EXPIRADA`       | sin JWT o vencido                                      |
| 403    | `PERMISO_DENEGADO`      | usuario sin rol o inactivo                             |
| 404    | `NO_ENCONTRADO`         | el archivo no existe o no lo puede ver                 |
| 405    | `DATO_INVALIDO`         | método distinto de `POST`                              |
| 500    | `CONFIGURACION`         | faltan variables de entorno de la función              |
| 502    | `ARCHIVO_NO_DISPONIBLE` | Storage no pudo firmar (el acceso ya quedó registrado) |

## En producción (Supabase autoalojado en el centro)

En el servidor local del centro (sin internet, M7) Storage guarda los archivos **en el disco del servidor**, no en la nube:

- El servicio `storage` de Supabase autoalojado (docker compose oficial) usa `STORAGE_BACKEND=file` y `FILE_STORAGE_BACKEND_PATH=/var/lib/storage`. Esa ruta del contenedor es un volumen montado del host, por defecto `./volumes/storage` junto al `docker-compose.yml`. Conviene montarlo en un disco de datos dedicado (p. ej. `D:\EcoimagenDatos\storage` o `/srv/ecoimagen/storage`).
- Cada archivo queda en `<ruta del volumen>/<tenant>/estudios/<estudio_id>/<uuid>.<ext>/<versión>`. Los metadatos (dueño, tipo, tamaño) están en la tabla `storage.objects` de Postgres; **el respaldo debe incluir ambos**: el volcado de la BD y la carpeta del volumen, tomados en la misma ventana.
- El límite global de tamaño de Storage (`FILE_SIZE_LIMIT`, 50 MB por defecto) debe ser ≥ 20 MB; el del bucket lo fija la migración.
- Los archivos no se cifran en el disco por Storage: el disco del servidor debe estar cifrado (BitLocker o LUKS) y la carpeta accesible solo para el usuario que corre Docker (RNF-09).
- La URL firmada apunta a `VITE_SUPABASE_URL` (la IP o nombre del servidor en la red local) y caduca a los 60 s; no sale de la red del centro.
- La Edge Function corre en el servicio `functions` (edge-runtime) del mismo docker compose; se despliega copiando `supabase/functions/url-archivo-estudio` a `volumes/functions/`.

En la demo (Supabase Cloud, plan gratis) los archivos van al Storage de Supabase (S3 gestionado). El plan gratis admite hasta 50 MB por archivo y 1 GB en total: alcanza para probar, no para operar.
