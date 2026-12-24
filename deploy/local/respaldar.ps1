<#
 Respaldo cifrado de la base, los archivos de estudios y los certificados (M7-03).
 Uso:  .\respaldar.ps1 [-Modo diario|semanal]     (diario: 30 días; semanal: últimas 8, carpeta ECO_RESPALDO_SEMANAL de .env)
 Guía: docs/respaldos.md. Termina con código 1 si el respaldo no quedó verificado.
#>
param([ValidateSet('diario', 'semanal')][string]$Modo = 'diario')
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (-not (Test-Path .env)) { Write-Error 'No existe .env: ejecute primero .\instalar.ps1'; exit 1 }
New-Item -ItemType Directory -Force respaldos/.tmp | Out-Null
# respaldos/ guarda el volcado de la base en claro mientras se cifra: solo Administradores, SYSTEM y quien lo ejecuta.
$yo = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$prev = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
icacls respaldos /inheritance:r /grant:r '*S-1-5-32-544:(OI)(CI)(F)' '*S-1-5-18:(OI)(CI)(F)' "*${yo}:(OI)(CI)(F)" *> $null
if ($LASTEXITCODE -ne 0) { Write-Warning 'No pude restringir los permisos de respaldos/; hágalo a mano (solo Administradores).' }
$ErrorActionPreference = $prev
$log = 'respaldos/respaldo.log'
function Escribir-Log([string]$m) { $l = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $m"; Write-Host $l; Add-Content -Path $log -Value $l -Encoding utf8 }

if (-not (Select-String -Path .env -Pattern '^ECO_RESPALDO_CLAVE=.' -Quiet)) {
  $img = (Select-String -Path docker-compose.yml -Pattern '&img-functions ' | Select-Object -First 1).Line.Trim().Split(' ')[-1]
  $clave = (docker run --rm --entrypoint openssl $img rand -hex 24).Trim()
  $lineas = @(Get-Content .env | Where-Object { $_ -notmatch '^ECO_RESPALDO_CLAVE=' }) + "ECO_RESPALDO_CLAVE=$clave"
  [IO.File]::WriteAllText("$PSScriptRoot/.env", (($lineas -join "`n") + "`n"), (New-Object Text.UTF8Encoding $false))
  Write-Host 'Se creó la clave de cifrado de los respaldos en .env (ECO_RESPALDO_CLAVE).'
  Write-Host 'ANÓTELA en papel o guárdela fuera de este equipo: sin ella los respaldos no se pueden abrir.'
}

# Registro de cada corrida en la base (TITA-251): alimenta el aviso de Inicio para admin y dueño.
# Es «mejor esfuerzo»: si la base no responde, el respaldo sigue y queda solo en el log.
function Registrar([string[]]$Argumentos) {
  $prev = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
  try { return (docker compose run --rm -T respaldo-bd @Argumentos 2>> $log) } catch { return $null } finally { $ErrorActionPreference = $prev }
}
$id = ((Registrar @('registrar-inicio', $Modo)) -join '') -replace '[^0-9]', ''

$ok = $false
$bytes = ''
try {
  # Windows PowerShell 5.1 (el que usa la tarea programada) lanza excepción por cada línea de stderr de un
  # comando nativo redirigido; docker/pg_dump escriben avisos normales ahí. Se decide solo por el código de salida.
  $ErrorActionPreference = 'Continue'
  docker compose run --rm -T respaldo-bd respaldar *>> $log
  if ($LASTEXITCODE -eq 0) {
    $salida = docker compose run --rm -T respaldo $Modo 2>&1
    $ok = ($LASTEXITCODE -eq 0)
    $salida | Tee-Object -FilePath $log -Append
    $m = [regex]::Match(($salida -join "`n"), 'bytes=(\d+)')
    if ($m.Success) { $bytes = $m.Groups[1].Value }
  }
} catch { Add-Content -Path $log -Value $_.Exception.Message }
if ($ok) {
  if ($id) { Registrar @('registrar-fin', $id, 'OK', $bytes) | Out-Null }
  Escribir-Log "OK respaldo $Modo"
}
else {
  Remove-Item respaldos/.tmp/* -Recurse -Force -ErrorAction SilentlyContinue
  if ($id) { Registrar @('registrar-fin', $id, 'FALLO', '', 'Revise respaldos/respaldo.log') | Out-Null }
  Escribir-Log "FALLO respaldo $Modo (revise respaldos/respaldo.log)"
  exit 1
}
