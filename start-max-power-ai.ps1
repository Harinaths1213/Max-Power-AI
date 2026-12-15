$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$stateDir = Join-Path $env:LOCALAPPDATA "MaxPowerAI"
New-Item -ItemType Directory -Force -Path $stateDir | Out-Null

function Test-Endpoint {
    param([string]$Url)
    try {
        Invoke-RestMethod -Uri $Url -Headers @{"ngrok-skip-browser-warning"="1"} -TimeoutSec 3 | Out-Null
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
$upstreamUrl = "http://localhost:11434"
$ngrokExe = Join-Path $env:LOCALAPPDATA "Programs\ngrok\ngrok.exe"
$trafficPolicyPath = Join-Path $projectRoot "traffic-policy.yml"
$ngrokPidPath = Join-Path $stateDir "ngrok.pid"
if (-not (Test-Path $ngrokExe)) { throw "ngrok is not installed." }
if (-not (Test-Path $trafficPolicyPath)) { throw "The ngrok Ollama host-header policy is missing." }

$hasExpectedTunnel = $false
try {
    $tunnelList = Invoke-RestMethod -Uri "http://127.0.0.1:4040/api/tunnels" -TimeoutSec 2
    $hasExpectedTunnel = @($tunnelList.tunnels | Where-Object { $_.public_url -eq $expectedUrl -and $_.config.addr -eq $upstreamUrl }).Count -gt 0
} catch {}
if ($hasExpectedTunnel -and -not (Test-Endpoint ($expectedUrl + "/api/tags"))) {
    $hasExpectedTunnel = $false
}
if (-not $hasExpectedTunnel) {
    if (Test-Path $ngrokPidPath) {
        try {
            $oldPid = [int](Get-Content -LiteralPath $ngrokPidPath -Raw)
            $oldAgent = Get-Process -Id $oldPid -ErrorAction SilentlyContinue
            if ($oldAgent -and $oldAgent.Path -eq $ngrokExe) { Stop-Process -Id $oldPid -Force }
        } catch {}
    }
    $ngrokArguments = @("http", "11434", "--url", $expectedUrl, "--traffic-policy-file", ('"' + $trafficPolicyPath + '"'))
    $ngrokProcess = Start-Process -FilePath $ngrokExe -ArgumentList $ngrokArguments -WorkingDirectory $projectRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $stateDir "ngrok.log") -RedirectStandardError (Join-Path $stateDir "ngrok-error.log")
    Set-Content -LiteralPath $ngrokPidPath -Value $ngrokProcess.Id -Encoding ASCII
    $tunnelReady = $false
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        try {
            $tunnelList = Invoke-RestMethod -Uri "http://127.0.0.1:4040/api/tunnels" -TimeoutSec 2
            $matches = @($tunnelList.tunnels | Where-Object { $_.public_url -eq $expectedUrl -and $_.config.addr -eq $upstreamUrl })
            if ($matches.Count -gt 0 -and (Test-Endpoint ($expectedUrl + "/api/tags"))) {
                $tunnelReady = $true
                break
            }
        } catch {}
        Start-Sleep -Seconds 1
    }
    if (-not $tunnelReady) { throw "The Ollama tunnel is not responding. See $stateDir\ngrok-error.log" }
}

Write-Output "The Ollama tunnel is ready at $expectedUrl"