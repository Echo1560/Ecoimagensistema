<# Crea el primer usuario Admin (una sola vez, con la base sin usuarios). #>
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$correo = Read-Host 'Correo del Admin'
$nombre = Read-Host 'Nombre completo'
$seg = Read-Host 'Clave (mínimo 10 caracteres)' -AsSecureString
$clave = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($seg))
if ($clave.Length -lt 10) { throw 'La clave debe tener al menos 10 caracteres.' }
$pg = ((Get-Content .env | Where-Object { $_ -like 'POSTGRES_PASSWORD=*' }) -split '=', 2)[1]
$env:PGPASSWORD = $pg; $env:ADMIN_EMAIL = $correo; $env:ADMIN_NOMBRE = $nombre; $env:ADMIN_CLAVE = $clave
try {
  docker compose run --rm -T --no-deps -e ADMIN_EMAIL -e ADMIN_NOMBRE -e ADMIN_CLAVE -e PGPASSWORD `
    -v "${PSScriptRoot}/scripts:/scripts:ro" --entrypoint sh migrar /scripts/crear-admin.sh
} finally {
  Remove-Item Env:PGPASSWORD, Env:ADMIN_CLAVE, Env:ADMIN_EMAIL, Env:ADMIN_NOMBRE -ErrorAction SilentlyContinue
}
