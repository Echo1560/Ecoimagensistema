<#
 Programa los respaldos en el Programador de tareas de Windows (ejecutar como Administrador):
 diario 02:00 y semanal domingo 03:00, con la cuenta SYSTEM. Idempotente. Guía: docs/respaldos.md.
#>
$ErrorActionPreference = 'Stop'
$aqui = $PSScriptRoot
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
