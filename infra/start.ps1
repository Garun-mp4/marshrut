param([switch]$ResetDemo)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
function Confirm-ExitCode {
    if ($LASTEXITCODE -ne 0) { throw "Command failed ($LASTEXITCODE)" }
}
if ($ResetDemo) { & (Join-Path $PSScriptRoot "stop.ps1") }
docker info --format '{{.ServerVersion}}'
Confirm-ExitCode
docker compose up -d --wait
Confirm-ExitCode
$python = Join-Path $PWD '.venv\Scripts\python.exe'
if (!(Test-Path $python)) {
    python -m venv .venv
    Confirm-ExitCode
}
& $python -m pip install -q -r backend/requirements.txt
Confirm-ExitCode
& $python backend/manage.py migrate
Confirm-ExitCode
if ($ResetDemo) {
    & $python backend/manage.py demo --reset
} else {
    & $python backend/manage.py demo
}
Confirm-ExitCode
Push-Location frontend
try {
    if (!(Test-Path node_modules)) { npm ci; Confirm-ExitCode }
    npm run build
    Confirm-ExitCode
} finally { Pop-Location }
New-Item -ItemType Directory -Force .local | Out-Null
$root = $PWD.Path
function Start-DemoService($service, $exe, $arguments, $folder) {
    $pidPath = Join-Path $root ".local\$service.pid"
    if (Test-Path $pidPath) {
        $serviceId = Get-Content $pidPath
        $running = Get-CimInstance Win32_Process -Filter "ProcessId=$serviceId"
        if ($running -and $running.CommandLine.Contains($arguments)) { return }
    }
    $process = Start-Process $exe -ArgumentList $arguments -WorkingDirectory $folder -PassThru -WindowStyle Hidden -RedirectStandardError "$root\.local\$service.log"
    $process.Id | Set-Content $pidPath
}
Start-DemoService 'api' $python 'manage.py runserver 127.0.0.1:8000 --noreload' "$root\backend"
Start-DemoService 'worker' $python 'manage.py worker' "$root\backend"
Start-DemoService 'web' 'node' 'node_modules/vite/bin/vite.js preview --port 5173 --strictPort' "$root\frontend"
for ($i=0; $i -lt 30; $i++) {
    Start-Sleep 1
    try {
        $null = Invoke-RestMethod 'http://localhost:5173/api/v1/me' -TimeoutSec 3
        Write-Output 'http://localhost:5173/   http://localhost:5173/app'
        return
    } catch { }
}
throw 'Check .local/*.log'
