# Plant de wekelijkse update: elke zondag om 23:00.
# Uitvoeren in PowerShell:  powershell -ExecutionPolicy Bypass -File install-task.ps1
$here    = Split-Path -Parent $MyInvocation.MyCommand.Path
$action  = New-ScheduledTaskAction -Execute "$here\run-update.cmd" -WorkingDirectory $here
$trigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Sunday -At 11:00pm
# StartWhenAvailable: stond de pc om 23u uit of in slaap, dan draait de update zodra hij weer aan staat.
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -WakeToRun -ExecutionTimeLimit (New-TimeSpan -Minutes 15)
Register-ScheduledTask -TaskName "ROSC dashboard update" -Action $action -Trigger $trigger -Settings $settings -Description "Leest waterpolo-online uit en werkt het ROSC-dashboard bij" -Force
Write-Host "Klaar. De update draait elke zondag om 23:00. Test nu meteen met: .\run-update.cmd"
