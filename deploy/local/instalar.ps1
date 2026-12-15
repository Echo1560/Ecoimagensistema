<#
 Instala o actualiza el sistema en este servidor Windows (PowerShell 5.1 o 7).
 Uso:  .\instalar.ps1 [-ServidorHost <IP o nombre>] [-PuertoHttps 443] [-PuertoHttp 80] [-Demo]
 Requisitos: Docker Desktop (Compose v2). No necesita internet si existe imagenes.tar.
#>
param(
  [string]$ServidorHost = '',
  [int]$PuertoHttps = 443,
  [int]$PuertoHttp = 80,
  [switch]$Demo
)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

docker compose version *> $null
if ($LASTEXITCODE -ne 0) { throw 'Docker con Compose v2 no está instalado o no está en marcha.' }
if (-not ((Test-Path frontend/index.html) -and (Test-Path funciones))) {
  throw 'Falta el paquete compilado (frontend/ y funciones/). En una máquina con internet ejecute: node deploy/local/preparar-paquete.mjs'
}

if (Test-Path imagenes.tar) {
  Write-Host 'Cargando imágenes de Docker desde imagenes.tar (sin internet)...'
  docker load -i imagenes.tar
  if ($LASTEXITCODE -ne 0) { throw 'No se pudieron cargar las imágenes.' }
}

if (-not (Test-Path .env)) {
  if (-not $ServidorHost) {
    $ip = Get-NetIPAddress -AddressFamily IPv4 -PrefixOrigin Dhcp, Manual -ErrorAction SilentlyContinue |
      Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' -and $_.InterfaceAlias -notmatch 'vEthernet|WSL|Docker|Loopback' } |
      Select-Object -First 1 -ExpandProperty IPAddress
    if (-not $ip) { throw 'No pude detectar la IP del servidor. Use -ServidorHost <IP>.' }
    $ServidorHost = $ip
    Write-Host "IP detectada: $ServidorHost (use -ServidorHost para cambiarla)."
  }
  if ($ServidorHost -notmatch '^[A-Za-z0-9.-]+$') { throw "-ServidorHost solo admite letras, números, '.' y '-'." }
  $origen = "https://$ServidorHost"
  if ($PuertoHttps -ne 443) { $origen = "${origen}:$PuertoHttps" }
  $img = (Select-String -Path docker-compose.yml -Pattern '&img-functions ' | Select-Object -First 1).Line.Trim().Split(' ')[-1]
  docker run --rm -v "${PSScriptRoot}/scripts:/scripts:ro" -v "${PSScriptRoot}:/destino" --entrypoint sh $img `
    /scripts/generar-env.sh $ServidorHost $origen $PuertoHttp $PuertoHttps
  if ($LASTEXITCODE -ne 0) { throw 'No se pudo generar .env.' }
} else {
  Write-Host '.env existente: se conservan los secretos y la dirección.'
}

if ($Demo) { $env:ECO_CARGAR_DEMO = '1' }
docker compose up -d --remove-orphans --wait --wait-timeout 300
if ($LASTEXITCODE -ne 0) { throw 'El sistema no arrancó. Revise: docker compose logs' }

$cfg = @{}
Get-Content .env | Where-Object { $_ -match '^[A-Z_]+=' } | ForEach-Object { $k, $v = $_ -split '=', 2; $cfg[$k] = $v }
Write-Host ''
Write-Host "Listo. Abra $($cfg['ECO_ORIGEN']) desde cualquier PC de la red."
Write-Host "1) Instale el certificado en cada PC: http://$($cfg['ECO_HOST']):$($cfg['ECO_PUERTO_HTTP'])/ca.crt (ver docs/instalacion-local.md)."
Write-Host '2) Cree el primer Admin: .\crear-admin.ps1'
