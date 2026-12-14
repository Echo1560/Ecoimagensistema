# Ejecuta verificar.sh con el bash de Git (o WSL) si está; si no, indica qué comprobar a mano.
Set-Location $PSScriptRoot
$bash = (Get-Command bash -ErrorAction SilentlyContinue).Source
if (-not $bash) { throw 'Instale Git for Windows (trae bash) o ejecute docs/instalacion-local.md > Verificar a mano.' }
& $bash ./verificar.sh @args
exit $LASTEXITCODE
