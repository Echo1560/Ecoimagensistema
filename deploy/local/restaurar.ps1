<#
 Restaura un respaldo en esta instalación (M7-03). REEMPLAZA la base, los archivos y los certificados.
 Uso:  .\restaurar.ps1 -Archivo <ruta\ecoimagen-...tar.enc> [-Clave <clave>] [-Si]
 En un servidor nuevo: copie el paquete (deploy/local, supabase/migrations, scripts), el respaldo y ejecute esto.
 Si no hay .env se recupera del respaldo; la clave sale de -Clave, de .env o se pide. Guía: docs/respaldos.md.
#>
param(
  [Parameter(Mandatory = $true)][string]$Archivo,
  [string]$Clave = '',
  [switch]$Si
)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
function Ejecutar([scriptblock]$b, [string]$m) { & $b; if ($LASTEXITCODE -ne 0) { throw $m } }
if (-not (Test-Path $Archivo)) { throw "No existe $Archivo" }
$Archivo = (Resolve-Path $Archivo).Path
if (-not $Clave -and (Test-Path .env)) {
  $l = Select-String -Path .env -Pattern '^ECO_RESPALDO_CLAVE=(.+)$' | Select-Object -First 1
  if ($l) { $Clave = $l.Matches[0].Groups[1].Value }
}
if (-not $Clave) { $s = Read-Host 'Clave de cifrado de los respaldos' -AsSecureString; $Clave = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)) }
$env:ECO_RESPALDO_CLAVE = $Clave

$nombre = Split-Path $Archivo -Leaf
New-Item -ItemType Directory -Force respaldos/restaurar, respaldos/.tmp | Out-Null
Copy-Item $Archivo "respaldos/restaurar/$nombre" -Force
if (Test-Path "$Archivo.sha256") { Copy-Item "$Archivo.sha256" "respaldos/restaurar/$nombre.sha256" -Force }
try {
  $img = (Select-String -Path docker-compose.yml -Pattern '&img-functions ' | Select-Object -First 1).Line.Trim().Split(' ')[-1]
  Ejecutar { docker run --rm -e ECO_RESPALDO_CLAVE -v "${PSScriptRoot}/scripts:/scripts:ro" -v "${PSScriptRoot}/respaldos/restaurar:/r:ro" --entrypoint sh $img /scripts/respaldo.sh comprobar "/r/$nombre" } 'La clave no abre el respaldo o el archivo está dañado.'
  if (-not (Test-Path .env)) {
    Write-Host 'No hay .env: se recupera del respaldo.'
    Ejecutar { docker run --rm -e ECO_RESPALDO_CLAVE -v "${PSScriptRoot}/scripts:/scripts:ro" -v "${PSScriptRoot}/respaldos/restaurar:/r:ro" -v "${PSScriptRoot}:/destino" --entrypoint sh $img /scripts/respaldo.sh extraer-env "/r/$nombre" } 'No se pudo recuperar el .env (¿clave incorrecta?).'
  }
  if (-not $Si) {
    Write-Host "Esto REEMPLAZA todos los datos de este servidor por los del respaldo $nombre."
    if ((Read-Host 'Escriba SI para continuar') -ne 'SI') { Write-Host 'Cancelado.'; exit 1 }
  }
  & ./instalar.ps1
  Ejecutar { docker compose stop proxy functions rest auth storage } 'No se pudieron detener los servicios.'
  Ejecutar { docker compose run --rm -T restaurar-archivos restaurar "/respaldos/restaurar/$nombre" } 'Falló la restauración de archivos.'
  Ejecutar { docker compose run --rm -T respaldo-bd restaurar } 'Falló la restauración de la base.'
  Ejecutar { docker compose up -d --remove-orphans --wait --wait-timeout 300 } 'El sistema no arrancó tras restaurar.'
  Write-Host ''
  Write-Host 'Restauración terminada. Compruebe con: .\verificar.ps1'
} finally {
  Remove-Item respaldos/restaurar -Recurse -Force -ErrorAction SilentlyContinue
  Remove-Item respaldos/.tmp/* -Recurse -Force -ErrorAction SilentlyContinue
}
