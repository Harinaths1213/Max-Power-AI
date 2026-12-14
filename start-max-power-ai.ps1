$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$stateDir = Join-Path $env:LOCALAPPDATA "MaxPowerAI"
New-Item -ItemType Directory -Force -Path $stateDir | Out-Null

function Test-Endpoint {
    param([string]$Url)
    try {
        Invoke-RestMethod -Uri $Url -TimeoutSec 3 | Out-Null
        return $true
    } catch {
        return $false
    }
}

function Wait-Endpoint {
    param([string]$Url, [int]$Seconds = 30)
    for ($attempt = 0; $attempt -lt $Seconds; $attempt++) {
        if (Test-Endpoint $Url) { return $true }
        Start-Sleep -Seconds 1
    }
    return $false
}

$ollamaUrl = "http://127.0.0.1:11434/api/tags"
if (-not (Test-Endpoint $ollamaUrl)) {
    $ollamaExe = Join-Path $env:LOCALAPPDATA "Programs\Ollama\ollama.exe"
    if (-not (Test-Path $ollamaExe)) {
        $ollamaCommand = Get-Command ollama.exe -ErrorAction SilentlyContinue
        if ($ollamaCommand) { $ollamaExe = $ollamaCommand.Source }
    }
    if (-not (Test-Path $ollamaExe)) { throw "Ollama is not installed." }
    Start-Process -FilePath $ollamaExe -ArgumentList "serve" -WindowStyle Hidden -RedirectStandardOutput (Join-Path $stateDir "ollama.log") -RedirectStandardError (Join-Path $stateDir "ollama-error.log")
    if (-not (Wait-Endpoint $ollamaUrl 45)) { throw "Ollama did not start. See $stateDir\ollama-error.log" }
}

$apiUrl = "http://127.0.0.1:8000/api/health"
if (-not (Test-Endpoint $apiUrl)) {
    $pythonExe = Join-Path $env:LOCALAPPDATA "Python\bin\python.exe"
    if (-not (Test-Path $pythonExe)) {
        $pythonCommand = Get-Command python.exe -ErrorAction SilentlyContinue
        if ($pythonCommand) { $pythonExe = $pythonCommand.Source }
    }
    if (-not (Test-Path $pythonExe)) { throw "Python is not installed." }
    Start-Process -FilePath $pythonExe -ArgumentList @("-m", "uvicorn", "backend.app.main:app", "--host", "0.0.0.0", "--port", "8000") -WorkingDirectory $projectRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $stateDir "api.log") -RedirectStandardError (Join-Path $stateDir "api-error.log")
    if (-not (Wait-Endpoint $apiUrl 45)) { throw "FastAPI did not start. See $stateDir\api-error.log" }
}

$expectedUrl = "https://dorsal-placate-jockey.ngrok-free.dev"
$ngrokExe = Join-Path $env:LOCALAPPDATA "Programs\ngrok\ngrok.exe"
if (-not (Test-Path $ngrokExe)) { throw "ngrok is not installed." }
$hasExpectedTunnel = $false
try {
    $tunnelList = Invoke-RestMethod -Uri "http://127.0.0.1:4040/api/tunnels" -TimeoutSec 2
    $hasExpectedTunnel = @($tunnelList.tunnels | Where-Object { $_.public_url -eq $expectedUrl }).Count -gt 0
} catch {}
if (-not $hasExpectedTunnel) {
    Start-Process -FilePath $ngrokExe -ArgumentList @("http", "8000", "--url", $expectedUrl) -WorkingDirectory $projectRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $stateDir "ngrok.log") -RedirectStandardError (Join-Path $stateDir "ngrok-error.log")
    $tunnelReady = $false
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        try {
            $tunnelList = Invoke-RestMethod -Uri "http://127.0.0.1:4040/api/tunnels" -TimeoutSec 2
            if (@($tunnelList.tunnels | Where-Object { $_.public_url -eq $expectedUrl }).Count -gt 0) {
                $tunnelReady = $true
                break
            }
        } catch {}
        Start-Sleep -Seconds 1
    }
    if (-not $tunnelReady) { throw "ngrok did not open the public API tunnel. See $stateDir\ngrok-error.log" }
}

Write-Output "Max Power AI services are running. Public API: $expectedUrl"
