$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
if (-not (Test-Path ".\config.json")) {
  Copy-Item ".\config.example.json" ".\config.json"
  Write-Host "Created config.json. Add the CRM URL and worker token, then run this script again."
  exit 1
}
$log = Join-Path $root "ec-ai-server.log"
node .\src\server.js *>> $log
