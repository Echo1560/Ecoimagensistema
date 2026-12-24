# Instalación local sin internet (M7-02)

Paquete para que el centro use el sistema **dentro de su red local, sin internet**: un PC servidor con Docker y los demás PCs (Recepción, Laboratorio, Ecografía…) abren la web desde el navegador. Cubre RNF-17, RNF-18 y RNF-20. Los respaldos y la restauración están en [respaldos.md](respaldos.md) (M7-03).

Todo está en `deploy/local/`.

## Qué instala

```mermaid
flowchart LR
  PC["PC del centro (navegador)"] -- "HTTPS 443 (certificado interno)" --> P
  subgraph Servidor["Servidor (Docker Compose)"]
    P["proxy (Caddy)\nfrontend + TLS"]
    P --> A["auth (GoTrue)"]
    P --> R["rest (PostgREST)"]
    P --> S["storage\narchivos en disco"]
    P --> F["functions\n(Edge Runtime)"]
    A & R & S --> D[("db (Postgres 17)\npg_cron, pg_net, Vault")]
    D -- "pg_cron + pg_net (HTTP interno)" --> P
  end
```

- Es el mismo Supabase de la nube pero **sin Kong, Studio, Realtime, Analytics ni imgproxy** (el sistema no los usa). Solo `proxy` publica puertos (80 y 443); Postgres **no** queda expuesto en la red.
- **Storage con archivos en el disco local**: volumen Docker `storage-datos` (`STORAGE_BACKEND=file`).
- **Edge Functions empaquetadas**: cada función se compila con `supabase-js` dentro (`preparar-paquete.mjs`), así que no se descarga nada al ejecutarla. Se probó con la red de Docker sin salida a internet.
- **Notificaciones**: sin internet quedan `PENDIENTE` en la cola y salen cuando vuelve la conexión ([notificaciones.md](notificaciones.md)). Sin `CORREO_*` quedan `NO_CONFIGURADA`.

## Requisitos del servidor

| Recurso   | Mínimo                                                               | Recomendado                                              |
| --------- | -------------------------------------------------------------------- | -------------------------------------------------------- |
| Sistema   | Windows 10/11 Pro con Docker Desktop (WSL 2)                         | Linux (Ubuntu 22.04+) con Docker Engine y Compose v2     |
| RAM       | 6 GB libres para Docker                                              | 8 GB o más                                               |
| Disco     | 30 GB libres (imágenes ≈ 2 GB)                                       | SSD de 100 GB: crecen la base y los archivos de estudios |
| Red       | Cable a la LAN, **IP fija** o reservada                              | UPS: un corte de luz puede dañar la base                 |
| Encendido | Docker Desktop con «Start on login» y reinicio de Windows automático | Servidor dedicado, siempre encendido                     |

Los servicios usan `restart: unless-stopped`: vuelven solos cuando Docker arranca.

La **IP del servidor va dentro del certificado**. Si el router puede cambiarla, reserve esa IP para el servidor (reserva DHCP) o use un nombre (`-ServidorHost servidor.ecoimagen.local` y DNS/hosts en los PCs). Si la IP cambia hay que reinstalar el certificado en todos los PCs.

## 1. Preparar el paquete (una vez, en un PC con internet)

Requiere Node 22+, Docker y el repositorio clonado.

```bash
npm ci
node deploy/local/preparar-paquete.mjs
```

Deja `deploy/local/frontend/`, `deploy/local/funciones/` y `deploy/local/imagenes.tar` (las imágenes de Docker, ≈ 2 GB). Con `--sin-imagenes` se omite el `.tar`; entonces el servidor necesita internet **solo para la instalación**.

Copie al servidor (memoria USB) estas carpetas del repositorio: `deploy/local/`, `supabase/migrations/`, `supabase/seed.sql`, `supabase/demo/`, `scripts/`. Mantenga la misma estructura de carpetas.

## 2. Instalar (en el servidor)

Windows (PowerShell, en `deploy\local`):

```powershell
.\instalar.ps1                       # detecta la IP; o: .\instalar.ps1 -ServidorHost 192.168.1.50
```

Linux / Git Bash:

```bash
./instalar.sh                        # o: ./instalar.sh --host 192.168.1.50
```

El script: carga las imágenes de `imagenes.tar` si existe, genera `.env` con **secretos nuevos** (contraseña de Postgres, JWT, claves, secretos de las funciones), arranca todo, **aplica las migraciones**, guarda los secretos de la limpieza y de las notificaciones en Vault y publica el frontend con la URL de este servidor. Tarda unos minutos y termina con la dirección.

Si el puerto 80 o 443 está ocupado: `-PuertoHttp 8080 -PuertoHttps 8443` (`--puerto-http`, `--puerto-https`); la dirección pasa a ser `https://<ip>:8443`.

Luego cree el primer Admin (la base nace sin usuarios; **no** se carga `seed.sql`):

```powershell
.\crear-admin.ps1     # Linux: ./crear-admin.sh   (pide correo, nombre y clave de ≥ 10 caracteres)
```

Después, las demás cuentas se crean desde la pantalla de Usuarios del sistema.

> **No use `-Demo`/`--demo` con datos reales.** Carga `supabase/seed.sql`: usuarios `@ejemplo.test` con la clave **pública** `Demo2026!`, pacientes ficticios y 3 meses de actividad inventada. Solo sirve para una prueba. Con la base vacía de usuarios y `-Demo`, `crear-admin` ya no se necesita.

### Archivos `.env`

`deploy/local/.env` se crea una vez y **no se vuelve a generar** (cambiar los secretos dejaría inservible la base). Contiene la contraseña de Postgres y las claves: no lo envíe por correo ni lo suba al repositorio (está en `.gitignore`). `instalar.ps1` restringe sus permisos con `icacls` (quita la herencia: solo Administradores, SYSTEM y la cuenta que instaló); en Linux queda en modo 600. Guarde una copia en un lugar seguro. Para activar el correo, complete `CORREO_API_KEY` y `CORREO_REMITENTE` y ejecute `docker compose up -d`; ver [notificaciones.md](notificaciones.md) (**envía datos de pacientes a un tercero**).

## 3. Certificado de la red (TLS)

En la LAN el sistema se sirve por **HTTPS** con una autoridad certificadora (CA) propia del servidor. Sin TLS, el enlace de resultados (con su token) y la fecha de nacimiento del paciente (M6-02) viajarían en texto plano por la red del centro. Cada PC debe confiar en esa CA **una sola vez**:

1. En el PC del centro, abra `http://<ip-del-servidor>/ca.crt` (con `:<puerto>` si cambió el puerto HTTP). Se descarga `ca.crt`.
2. **Windows**: doble clic > _Instalar certificado_ > _Equipo local_ > _Colocar todos los certificados en el siguiente almacén_ > **Entidades de certificación raíz de confianza**. O, como administrador: `certutil -addstore -f Root ca.crt`.
3. **Linux**: copiarlo a `/usr/local/share/ca-certificates/ecoimagen.crt` y `sudo update-ca-certificates`. Firefox tiene su propio almacén: _Configuración > Privacidad > Certificados > Autoridades_.
4. **Android/iOS**: instalar el certificado desde Ajustes (en iOS, además, activarlo en _Ajustes > General > Información > Certificados de confianza_).
5. **Compruebe la huella.** `/ca.crt` se baja por HTTP, así que podría ser un archivo falso. `instalar` espera hasta 60 s a que Caddy genere la CA e imprime al terminar la **huella SHA-256** del certificado raíz (si se agota el tiempo muestra un aviso, la instalación no falla, y la huella se obtiene después con: en el servidor, `docker compose exec proxy sha256sum /data/caddy/pki/authorities/local/root.crt`; nunca debe quedar vacía). En cada PC calcule la del archivo descargado (`certutil -hashfile ca.crt SHA256` en Windows, `sha256sum ca.crt` en Linux) y **no lo instale si no coincide** carácter por carácter.
6. Abra `https://<ip-del-servidor>`: debe verse el candado sin avisos.

**`caddy-datos` está en los respaldos ([respaldos.md](respaldos.md)):** si se pierde, la CA cambia y, como el sistema envía HSTS, los navegadores no dejan saltar el aviso hasta reinstalar el certificado en todos los PCs. El certificado raíz dura 10 años; el del servidor se renueva solo.

### Riesgo de la CA local: proteja `caddy-datos`

La clave privada de la CA vive en el volumen `caddy-datos`. **La CA de Caddy no tiene restricciones de nombre (_name constraints_)**: quien robe ese volumen puede emitir un certificado válido para **cualquier sitio** (un banco, el correo) y suplantarlo ante **todos los PCs que confían en esa CA**, no solo ante este sistema. Por eso:

- Solo los administradores del servidor deben poder entrar a él (cuenta de Windows con clave, disco cifrado con BitLocker si es posible). Los respaldos de `caddy-datos` van **cifrados** (se incluyen en el `.tar.enc`); **no copie el volumen ni los respaldos a una memoria USB sin cifrar** ni los envíe por correo.
- La clave de cifrado de los respaldos (`ECO_RESPALDO_CLAVE`) se guarda **aparte** del servidor.
- **Si se sospecha que se filtró** (robo del equipo o de un USB con respaldos, o alguien ajeno tuvo acceso al volumen): 1) en cada PC, quite la CA antigua (`certmgr.msc` > Entidades de certificación raíz de confianza > «Caddy Local Authority», o `certutil -delstore Root <huella>`); 2) en el servidor, `docker compose down`, `docker volume rm ecoimagen_caddy-datos` (solo este volumen: **no** toque los demás) y `.\instalar.ps1`, que genera una CA nueva; 3) instale la CA nueva en cada PC y compare su huella (paso 5). Los datos del sistema no se pierden. Luego haga un respaldo nuevo y destruya los anteriores: contienen la CA vieja.

**Aceptar el riesgo (alternativa).** Si el dueño decide **no** instalar el certificado, las conexiones deben seguir siendo HTTPS (el navegador mostrará una advertencia que cada usuario acepta) y debe quedar registrado en una nota de este documento. No hay modo HTTP: el sistema no sirve contenido por HTTP salvo `/ca.crt`.

## 4. Comprobar

```bash
bash deploy/local/verificar.sh        # Windows: .\verificar.ps1
```

Comprueba: `PGRST_DB_SCHEMAS` no expone esquemas internos (nunca `net`), Postgres no está publicado, `anon`/`authenticated` no pueden ejecutar `net.http_*`, las tareas de `pg_cron` y los secretos de Vault existen y se descifran, y la limpieza de adjuntos funciona de punta a punta (pg_cron → pg_net → Edge Function → 200). `verificar.sh --estatico` valida solo la configuración (lo usa el CI).

### Prueba «sin internet»

```bash
docker compose down        # imprescindible si el sistema ya estaba encendido (sin -v)
docker compose -f docker-compose.yml -f docker-compose.sin-internet.yml up -d --wait
```

> Si lo enciende **sin** hacer `down` antes, Docker mantiene la red anterior y `auth`/`storage` fallan con «lookup db … server misbehaving». `down` conserva los datos (nunca use `-v`).

Deja la red interna de Docker sin salida a internet. Si el sistema arranca y funciona así (también `verificar.sh`), no depende de internet. Para volver a lo normal: `docker compose down` y `docker compose up -d` (sin `-v`). **No ejecute `respaldar`, `restaurar` ni `instalar` mientras esté en este modo**: usan la configuración normal, recrean la red y los servicios pierden el DNS de `db`. Solo `proxy` conserva salida (necesita la red `publica` para publicar puertos); la base, `auth`, `storage` y `functions` quedan sin salida.

**Aceptación ejecutada (M7-07).** Con una copia temporal, puertos 55380/55443 e `instalar.ps1`: instalación completa con y sin `-Demo`, `crear-admin` e inicio de sesión del Admin, y el flujo de ventanilla de `npm run test:e2e` (con `E2E_BASE_URL=https://localhost:55443`) por la URL HTTPS de Caddy con la red interna sin salida. La huella de `/ca.crt` coincidió con la del servidor. Lo que solo se puede comprobar en el servidor real (otro PC, importar la CA, impresora térmica) está en el checklist de [guia-usuario.md](guia-usuario.md#checklist-manual-en-el-servidor-real-del-centro).

Prueba completa de aceptación: desconecte el cable de internet del router (la LAN sigue activa), abra `https://<ip-del-servidor>` desde **otro PC**, inicie sesión, cree una orden, cobre e imprima el recibo. Nada de eso necesita internet; los avisos por correo quedan en cola.

## Operación diaria

| Tarea                    | Comando (en `deploy/local`)                                                          |
| ------------------------ | ------------------------------------------------------------------------------------ |
| Ver el estado            | `docker compose ps`                                                                  |
| Ver los registros        | `docker compose logs -f --tail 100 <servicio>` (`db`, `auth`, `functions`, `proxy`…) |
| Reiniciar                | `docker compose restart`                                                             |
| Detener (conserva datos) | `docker compose down`                                                                |
| Consola SQL              | `docker compose exec db psql -U postgres`                                            |

**Nunca** use `docker compose down -v` ni `docker volume rm`: borra la base y los archivos de estudios.

Datos persistentes (volúmenes Docker `ecoimagen_*`): `db-datos` (base), `db-config` (**clave de cifrado de Vault**), `storage-datos` (archivos de estudios y adjuntos), `caddy-datos` (CA y certificados). El respaldo automático ([respaldos.md](respaldos.md)) cubre `db-datos` (como volcado de datos), `storage-datos` y `caddy-datos`; `db-config` no hace falta porque `instalar` vuelve a guardar los secretos de Vault desde `.env`.

> La imagen de Postgres registra en su log de arranque las sentencias de la **primera** inicialización, que incluyen la contraseña de los roles internos. Los registros de `db` son sensibles: no los comparta sin revisarlos.

## Actualizar

1. En el PC con internet: `git pull`, `node deploy/local/preparar-paquete.mjs` y copie al servidor de nuevo `deploy/local/` (**sin** tocar su `.env`), `supabase/migrations/` y `scripts/`.
2. En el servidor: `.\instalar.ps1` (o `./instalar.sh`). Conserva `.env`, aplica **solo las migraciones nuevas** (se registran en `supabase_migrations.schema_migrations`, como hace la CLI de Supabase), republica el frontend y recrea los contenedores cambiados.

## Volver a la versión anterior

- **Frontend y funciones**: vuelva a copiar el paquete anterior (`deploy/local/frontend`, `funciones`) y ejecute `instalar` otra vez.
- **Base de datos**: las migraciones no se deshacen solas (ver [convenciones-bd.md](convenciones-bd.md)); haga un respaldo **antes** de actualizar (`.\respaldar.ps1`) y restáurelo con `.\restaurar.ps1` si la actualización falla (ver [respaldos.md](respaldos.md)).

## Qué hace Supabase autoalojado distinto de la nube

- **JWT de las funciones**: el Edge Runtime autoalojado no lee `verify_jwt` de `config.toml`; `functions-main/index.ts` **no** verifica el JWT (porque `pg_cron` llama sin él). Cada función se protege sola: `limpiar-adjuntos` y `enviar-notificaciones` exigen su secreto compartido; `admin-usuarios` y `url-archivo-estudio` validan la sesión de quien llama. **Toda función nueva debe validar a quien la llama.**
- **Esquemas expuestos**: `PGRST_DB_SCHEMAS=public`. No agregue `net`, `auth`, `storage`, `vault` ni `cron` (lo comprueba `verificar.sh` y el CI).
- **pg_net**: `migrar` revoca `net.http_get`/`net.http_post` a `public`, `anon` y `authenticated` (como `supabase_admin`) y los otorga a `postgres`, que los usa en las tareas horarias. Se repite en cada `instalar`, así que sobrevive si se recrea la extensión.
- **URLs internas**: Postgres y las funciones se hablan por `http://proxy:8000` (solo dentro de Docker, sin TLS). Las URLs de Vault se guardan con esa dirección.
- **Clave de Vault** (`pgsodium`): vive en el volumen `db-config`. Si se recrea el contenedor sin ese volumen, los secretos de Vault no se pueden descifrar.

## Solución de problemas

| Síntoma                                      | Qué hacer                                                                                          |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `instalar` dice que Docker no está en marcha | Abra Docker Desktop y espere el icono verde                                                        |
| El navegador avisa «conexión no privada»     | El PC no tiene el certificado (sección 3) o se abrió con otra IP u otro nombre                     |
| `migrar` falla                               | `docker compose logs migrar`: muestra la migración que falló. Es transaccional: se puede repetir   |
| Un puerto está ocupado                       | Reinstale con `-PuertoHttps`/`-PuertoHttp` (borre `.env` solo si todavía no hay datos)             |
| Cambió la IP del servidor                    | Con datos: edite `ECO_HOST`/`ECO_ORIGEN` en `.env`, ejecute `instalar`, y reinstale el certificado |
| Funciones con error 500                      | `docker compose logs functions`                                                                    |
