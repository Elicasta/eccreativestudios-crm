$ErrorActionPreference = "Continue"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$log = Join-Path $root "ec-ai-server.log"
while ($true) {
  "$(Get-Date -Format o) starting EC AI Server" | Out-File -FilePath $log -Append
  node .\src\server.js *>> $log
  "$(Get-Date -Format o) EC AI Server exited, restarting in 5 seconds" | Out-File -FilePath $log -Append
  Start-Sleep -Seconds 5
}
