param([switch]$ResetDemo, [string]$MailRuSender)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
if ($MailRuSender -and ($ResetDemo -or $MailRuSender -notmatch '^[a-z0-9._+-]+@mail\.ru$')) {
    throw 'Use -MailRuSender address@mail.ru without -ResetDemo.'
}
function Confirm-ExitCode {
    if ($LASTEXITCODE -ne 0) { throw "Command failed ($LASTEXITCODE)" }
}
if ($ResetDemo) { & (Join-Path $PSScriptRoot "stop.ps1") }
docker info --format '{{.ServerVersion}}'
Confirm-ExitCode
docker compose up -d --wait db mail
Confirm-ExitCode
$env:MR_SITE_URL = "http://localhost:5173"
function Set-MailpitEnvironment {
    $env:MR_EMAIL_HOST = "127.0.0.1"
    $env:MR_EMAIL_PORT = "1025"
    $env:MR_EMAIL_USER = ""
    Remove-Item Env:MR_EMAIL_PASSWORD -ErrorAction SilentlyContinue
    $env:MR_EMAIL_TLS = "0"
    $env:MR_EMAIL_SSL = "0"
    $env:MR_EMAIL_FROM = "MARSHRUT <mail@marshrut.test>"
}
Set-MailpitEnvironment
$env:MR_ADMIN_EMAIL = "platform@example.test"
if (($env:MR_PG_PORT -and $env:MR_PG_PORT -ne "55437") -or ($env:MR_DB -and $env:MR_DB -ne "marshrut_demo") -or $env:MR_LOCAL) {
    throw "Use a clean shell for the default stack, or run infra/audit.py --demo"
}
$env:MR_AUDIT_API = "8000"
$python = Join-Path $PWD '.venv\Scripts\python.exe'
if (!(Test-Path $python)) {
    python -m venv .venv
    Confirm-ExitCode
}
& $python -m pip install -q -r backend/requirements.txt
Confirm-ExitCode
& $python backend/manage.py migrate
Confirm-ExitCode
$env:MR_FIXTURES = "1"
if ($ResetDemo) {
    & $python backend/manage.py demo --reset
} else {
    & $python backend/manage.py demo
}
Confirm-ExitCode
Remove-Item Env:MR_FIXTURES
& $python backend/manage.py access --init-admin
Confirm-ExitCode
Push-Location frontend
try {
    if (!(Test-Path node_modules/@zxcvbn-ts/core)) { npm ci; Confirm-ExitCode }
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
$secret = $null
try {
    if ($MailRuSender) {
        # Demo setup, worker and frontend must never inherit external SMTP credentials.
        $secret = Read-Host "Mail.ru app password for $MailRuSender" -AsSecureString
        if (!$secret.Length) { throw 'An app password is required.' }
        $env:MR_EMAIL_HOST = "smtp.mail.ru"
        $env:MR_EMAIL_PORT = "465"
        $env:MR_EMAIL_SSL = "1"
        $env:MR_EMAIL_USER = $MailRuSender
        $env:MR_EMAIL_FROM = "MARSHRUT <$MailRuSender>"
        $env:MR_EMAIL_PASSWORD = [System.Net.NetworkCredential]::new('', $secret).Password
        # Authenticate without sending mail before replacing the local server.
        & $python backend/manage.py shell -c "from django.core.mail import get_connection; c=get_connection(); c.open(); c.close()"
        Confirm-ExitCode
    }
    # The API uses --noreload. Always apply the selected transport, including a return to Mailpit.
    & (Join-Path $PSScriptRoot "stop.ps1") -ApiOnly
    Start-DemoService 'api' $python 'manage.py runserver 127.0.0.1:8000 --noreload' "$root\backend"
} finally {
    Set-MailpitEnvironment
    if ($null -ne $secret) { $secret.Dispose() }
}
Start-DemoService 'worker' $python 'manage.py worker' "$root\backend"
Start-DemoService 'web' 'node' 'node_modules/vite/bin/vite.js preview --port 5173 --strictPort' "$root\frontend"
for ($i=0; $i -lt 30; $i++) {
    Start-Sleep 1
    try {
        $null = Invoke-RestMethod 'http://localhost:5173/api/v1/me' -TimeoutSec 3
        if ($MailRuSender) {
            Write-Output "http://localhost:5173/   External mail from $MailRuSender"
        } else {
            Write-Output 'http://localhost:5173/   http://localhost:5173/app   http://127.0.0.1:8025/'
        }
        return
    } catch { }
}
throw 'Check .local/*.log'
