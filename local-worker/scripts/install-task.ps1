$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$watchdog = Join-Path $root "scripts\watchdog.ps1"
$action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$watchdog`""
$trigger = New-ScheduledTaskTrigger -AtLogOn
Register-ScheduledTask -TaskName "EC AI Server" -Action $action -Trigger $trigger -Description "Starts the EC AI Server at logon and restarts it if it crashes." -Force
Write-Host "Scheduled task 'EC AI Server' installed. It starts at logon and restarts after a crash."
