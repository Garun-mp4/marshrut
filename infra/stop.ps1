# Stop only processes started by this checkout.
param([switch]$ApiOnly)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$services = @{
    web = 'node_modules/vite/bin/vite.js preview --port 5173 --strictPort'
    worker = 'manage.py worker'
    api = 'manage.py runserver 127.0.0.1:8000 --noreload'
}
foreach ($service in $services.Keys) {
    if ($ApiOnly -and $service -ne 'api') { continue }
    $file = Join-Path $root ".local\$service.pid"
    if (!(Test-Path -LiteralPath $file)) { continue }
    $serviceId = [int](Get-Content -LiteralPath $file)
    $process = Get-CimInstance Win32_Process -Filter "ProcessId=$serviceId"
    if ($process -and $process.CommandLine.Contains($services[$service])) {
        $children = Get-CimInstance Win32_Process -Filter "ParentProcessId=$serviceId"
        foreach ($child in $children) {
            if ($child.CommandLine.Contains($services[$service])) {
                Stop-Process -Id $child.ProcessId
            }
        }
        Stop-Process -Id $serviceId -ErrorAction SilentlyContinue
    }
    Remove-Item -LiteralPath $file
}
