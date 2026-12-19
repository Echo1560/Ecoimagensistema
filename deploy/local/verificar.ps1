# Ejecuta verificar.sh con el bash de Git for Windows. Se evita el bash.exe de WSL (C:\Windows\System32 o
# WindowsApps): no ve las rutas de Windows ni el docker del host y todas las comprobaciones fallarían.
Set-Location $PSScriptRoot
$candidatos = @(
  "$env:ProgramFiles\Git\bin\bash.exe",
  "${env:ProgramFiles(x86)}\Git\bin\bash.exe",
  "$env:LOCALAPPDATA\Programs\Git\bin\bash.exe"
)
$git = (Get-Command git -ErrorAction SilentlyContinue).Source
if ($git) { $candidatos += (Join-Path (Split-Path (Split-Path $git)) 'bin\bash.exe') }
$bash = $candidatos | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
if (-not $bash) {
  # Otro bash (p. ej. MSYS2), pero nunca el de WSL.
  $bash = Get-Command bash -All -ErrorAction SilentlyContinue |
    Where-Object { $_.Source -notmatch '\\(Windows\\System32|WindowsApps)\\' } | Select-Object -First 1 -ExpandProperty Source
}
if (-not $bash) { throw 'Instale Git for Windows (trae bash) o ejecute docs/instalacion-local.md > Verificar a mano.' }
& $bash ./verificar.sh @args
exit $LASTEXITCODE
