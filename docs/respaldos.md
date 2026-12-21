# Respaldos y restauración (M7-03)

Cubre RNF-10. Todo en `deploy/local/`. El respaldo es **cifrado** (AES-256) y queda **en el mismo equipo**; la copia semanal puede ir a otro disco.

## Qué se respalda

Un archivo `ecoimagen-<diario|semanal>-AAAAMMDD-HHMMSS.tar.enc` con:

| Contenido                                                                    | Origen                                                                                                            |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Datos de la base (`public`, `app`, `auth`, `storage`, `supabase_migrations`) | `pg_dump` consistente, con el sistema en marcha                                                                   |
| Archivos de estudios y adjuntos                                              | volumen `storage-datos`                                                                                           |
| Autoridad certificadora y certificados                                       | volumen `caddy-datos` (**secreto**: ver [instalacion-local.md](instalacion-local.md#3-certificado-de-la-red-tls)) |
| `.env`                                                                       | claves y secretos de la instalación                                                                               |

El esquema no se respalda: lo crean las migraciones, igual que en una instalación nueva. Vault, `pg_cron` y `pg_net` tampoco: `instalar` los reconstruye desde `.env`.

Los respaldos de **un día** y los **semanales** son independientes (cada uno es un respaldo completo).

| Tipo    | Cuándo        | Dónde                                                                                        | Se conservan  |
| ------- | ------------- | -------------------------------------------------------------------------------------------- | ------------- |
| Diario  | 02:00         | `deploy/local/respaldos/diario/`                                                             | 30 días       |
| Semanal | domingo 03:00 | `deploy/local/respaldos/semanal/` o la carpeta `ECO_RESPALDO_SEMANAL` de `.env` (otro disco) | las últimas 8 |

Cada archivo trae su `.sha256`. El resultado de cada corrida queda en `respaldos/respaldo.log` (`OK ...` o `FALLO ...`). **Revise ese archivo cada semana.**

## Aviso en Inicio (TITA-251)

Cada corrida de `respaldar` queda registrada en la base (inicio, fin, resultado, tamaño y tipo, tabla `respaldo_ejecucion`) con un rol de permiso mínimo (`respaldo_registro`). En **Inicio**, el **Administrador** y el **Dueño** ven:

- un aviso **rojo** si el último respaldo (diario o semanal) falló;
- un aviso **ámbar** si no hay un respaldo correcto en las últimas **26 horas** (diario) o **8 días** (semanal), por ejemplo si la tarea programada no corrió;
- nada, si todo está al día. Recepción y técnicos no ven el aviso.

En la demo en la nube no hay respaldos locales: Inicio dice «No aplica». El registro es de mejor esfuerzo: si la base está caída, el respaldo igual se intenta y el fallo queda en `respaldos/respaldo.log`; en ese caso el aviso ámbar aparece cuando pasa la ventana. `respaldo.log` sigue siendo el detalle. El aviso enlaza a una guía rápida que viene con la app (`public/guia/respaldos.html`) y abre sin internet.

**Instalación nueva:** el aviso ámbar es normal hasta que corra el primer respaldo diario (02:00) y, para el semanal, hasta el primer domingo.

## La clave de cifrado

`ECO_RESPALDO_CLAVE` se genera sola en `.env` al instalar (o en el primer respaldo si el `.env` es anterior). **Anótela en papel o guárdela fuera del servidor**: está dentro de `.env`, y si el equipo se pierde, `.env` también, y sin la clave los respaldos no se pueden abrir. El `.env` va dentro del respaldo cifrado, así que la clave es lo único que hay que guardar aparte.

## Programar

Una vez, tras instalar:

```powershell
.\programar-respaldos.ps1     # como Administrador: tareas «Ecoimagen respaldo diario/semanal» (cuenta SYSTEM)
```

```bash
./programar-respaldos.sh      # Linux: crontab
```

**Seguridad de la carpeta.** La tarea corre como SYSTEM y ejecuta los scripts de `deploy/local`: si otra cuenta pudiera modificarlos, ejecutaría código como SYSTEM. `programar-respaldos.ps1` restringe la carpeta (solo Administradores, SYSTEM y quien programa pueden modificarla) y no programa nada si no lo consigue. Copie el paquete a una carpeta que solo un Administrador pueda cambiar y **no** conceda permisos de escritura a otras cuentas.

**Docker Desktop y la sesión.** En Windows, Docker Desktop solo corre con una sesión de usuario iniciada. Si a las 02:00 no la hay, la tarea falla (queda en el log). Deje el servidor con inicio de sesión automático (y bloqueo de pantalla) o use Docker Engine en WSL como servicio.

Para la copia semanal en otro disco, ponga en `.env` `ECO_RESPALDO_SEMANAL=D:/Respaldos` (ruta existente) y ejecute `docker compose up -d`. **Una carpeta de otro disco solo protege si ese disco existe**: un USB desconectado hace que el respaldo semanal falle (queda en el log).

Para hacer un respaldo ahora: `.\respaldar.ps1` o `./respaldar.sh` (acepta `diario` o `semanal`; con `-Modo` en PowerShell).

> No copie los respaldos a una memoria USB ni a la nube sin más: contienen datos de pacientes y la clave privada de la CA (van cifrados, y aun así la clave de cifrado debe quedar aparte). Un respaldo fuera del equipo (USB guardado en otro lugar) es lo que protege de un incendio o robo; hágalo con regularidad.

## Restaurar

**Reemplaza todo** lo que hay en el servidor (base, archivos, certificados) por el contenido del respaldo.

### En una instalación limpia (servidor nuevo o reinstalado)

1. Instale Docker y copie el paquete (`deploy/local/`, `supabase/migrations/`, `supabase/seed.sql`, `scripts/`) y el respaldo (`.tar.enc` y su `.sha256`). El paquete debe ser de la **misma versión o más nueva** que el del respaldo (una versión más antigua se rechaza).
2. En `deploy/local`, con el respaldo en cualquier carpeta:

```powershell
.\restaurar.ps1 -Archivo C:\ruta\ecoimagen-diario-20261219-020000.tar.enc      # pide la clave (o la toma de .env) y confirmación
```

```bash
./restaurar.sh /ruta/ecoimagen-diario-20261219-020000.tar.enc                  # Linux / Git Bash
```

La clave **no** se admite como parámetro (quedaría en el historial y en la lista de procesos): se toma de `.env`, de la variable de entorno `ECO_RESPALDO_CLAVE` (bash) o se pide. Si no hay `.env`, se recupera del respaldo (con la misma IP, nombre y puertos de antes, y los mismos secretos). El script: comprueba que la clave abre el respaldo y que su `.sha256` coincide (si no, aborta) **antes de tocar nada**, ejecuta `instalar`, detiene los servicios, restaura archivos y base, y vuelve a arrancar aplicando las migraciones que falten. Al terminar: `bash verificar.sh`.

Los PCs del centro **no** necesitan reinstalar el certificado: `caddy-datos` conserva la misma CA.

### En el servidor actual (volver a un punto anterior)

El mismo comando. Antes de restaurar, haga un respaldo nuevo por si se arrepiente.

### Prueba periódica (recomendada cada trimestre)

Restaure el último respaldo en otro PC con Docker y abra el sistema; compruebe que un paciente y un estudio recientes aparecen. Un respaldo que nunca se probó no es un respaldo.

## Cómo se probó (criterio de aceptación)

Con una instalación real (admin creado, archivo de prueba en `storage-datos`): respaldo → instalación **limpia** en otra carpeta y otros volúmenes → `restaurar` → el hash de los datos (`audit_log`), el usuario y su inicio de sesión, el archivo del volumen y las 29 migraciones coinciden con el original, `verificar.sh` da «Todo en orden» y el `.env` recuperado es idéntico. También: clave incorrecta (falla antes de tocar nada), rotación (los de más de 30 días y los semanales sobrantes se borran) y las versiones PowerShell y bash.

## Límites conocidos

- Los archivos y la base se copian con segundos de diferencia: un estudio subido justo en ese instante podría faltar en uno de los dos. Por eso corre de madrugada.
- La base **no** se restaura con `pg_restore` sobre un servidor con una versión de migraciones anterior a la del respaldo.
- Los respaldos viven en el mismo equipo: protegen de errores, borrados y corrupción, **no** de la pérdida del equipo. Saque una copia fuera de él.
