<#
 Programa los respaldos en el Programador de tareas de Windows (ejecutar como Administrador):
 diario 02:00 y semanal domingo 03:00, con la cuenta SYSTEM. Idempotente. Guía: docs/respaldos.md.
#>
$ErrorActionPreference = 'Stop'
$aqui = $PSScriptRoot
# La tarea corre como SYSTEM y ejecuta los scripts de esta carpeta: si otra cuenta pudiera modificarlos,
# escalaría a SYSTEM. Solo Administradores, SYSTEM y quien programa pueden modificar el árbol.
$yo = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$ErrorActionPreference = 'Continue'   # PS 5.1 lanza excepción con la salida de icacls
icacls $aqui /inheritance:r /grant:r '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-18:(OI)(CI)F' "*${yo}:(OI)(CI)F" *> $null   # sin /T: los archivos heredan de la carpeta (con /T quedarían sin permisos)
if ($LASTEXITCODE -ne 0) { throw "No pude restringir los permisos de $aqui; no se programan los respaldos." }
$ErrorActionPreference = 'Stop'
function Registrar($nombre, $modo, $disparador) {
  $accion = New-ScheduledTaskAction -Execute 'powershell.exe' -WorkingDirectory $aqui `
    -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$aqui\respaldar.ps1`" -Modo $modo"
  $cfg = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 2)
  Register-ScheduledTask -TaskName $nombre -Action $accion -Trigger $disparador -Settings $cfg `
    -User 'SYSTEM' -RunLevel Highest -Force | Out-Null
  Write-Host "Tarea programada: $nombre"
}
Registrar 'Ecoimagen respaldo diario' 'diario' (New-ScheduledTaskTrigger -Daily -At 2am)
Registrar 'Ecoimagen respaldo semanal' 'semanal' (New-ScheduledTaskTrigger -Weekly -DaysOfWeek Sunday -At 3am)
Write-Host 'Listo. El resultado de cada respaldo queda en deploy\local\respaldos\respaldo.log.'
