# Like Skills - Startup Script (PowerShell)
# Starts both backend (Fastify) and frontend (Vite dev server)

param(
    [int]$BackendPort = 3121,
    [int]$FrontendPort = 5173
)

$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path

# Kill processes on our ports first
foreach ($port in @($BackendPort, $FrontendPort)) {
    $line = (netstat -ano 2>$null | Select-String ":$port\s" | Select-String "LISTENING")
    if ($line) {
        foreach ($item in $line) {
            $procId = ($item -split '\s+')[-1]
            Write-Host "[Like Skills] Killing process on port $port (PID $procId)..." -ForegroundColor Yellow
            Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
            Start-Sleep -Seconds 0.5
        }
    }
}

Write-Host "[Like Skills] Starting services..." -ForegroundColor Blue

# Runtime data dir for dev
$RuntimeRoot = Join-Path $ScriptDir ".like-skills-dev"

# Start backend
$BackendInfo = New-Object System.Diagnostics.ProcessStartInfo
$BackendInfo.FileName = "cmd.exe"
$BackendInfo.Arguments = "/c npx tsx src/index.ts"
$BackendInfo.WorkingDirectory = "$ScriptDir\backend"
$BackendInfo.UseShellExecute = $false
$BackendInfo.EnvironmentVariables["PORT"] = "$BackendPort"
$BackendInfo.EnvironmentVariables["LIKE_SKILLS_ROOT_DIR"] = $RuntimeRoot
$BackendProc = [System.Diagnostics.Process]::Start($BackendInfo)

Write-Host "[Like Skills] Starting backend on port $BackendPort..." -ForegroundColor Blue

Start-Sleep -Seconds 2

# Start frontend
$FrontendInfo = New-Object System.Diagnostics.ProcessStartInfo
$FrontendInfo.FileName = "cmd.exe"
$FrontendInfo.Arguments = "/c npx vite --host 0.0.0.0 --port $FrontendPort"
$FrontendInfo.WorkingDirectory = "$ScriptDir\frontend"
$FrontendInfo.UseShellExecute = $false
$FrontendInfo.EnvironmentVariables["VITE_API_BASE"] = "http://localhost:$BackendPort"
$FrontendProc = [System.Diagnostics.Process]::Start($FrontendInfo)

Write-Host "[Like Skills] Backend:  http://localhost:$BackendPort" -ForegroundColor Green
Write-Host "[Like Skills] Frontend: http://localhost:$FrontendPort" -ForegroundColor Green
Write-Host "[Like Skills] Data:     $RuntimeRoot" -ForegroundColor Green
Write-Host "[Like Skills] Press Ctrl+C to stop" -ForegroundColor Green

# Wait until user presses Ctrl+C or any service exits
try {
    while (!$BackendProc.HasExited -and !$FrontendProc.HasExited) {
        Start-Sleep -Seconds 1
    }
    if ($BackendProc.HasExited) { Write-Host "[Like Skills] Backend stopped unexpectedly" -ForegroundColor Red }
    if ($FrontendProc.HasExited) { Write-Host "[Like Skills] Frontend stopped unexpectedly" -ForegroundColor Red }
}
finally {
    Write-Host "`n[Like Skills] Shutting down..." -ForegroundColor Blue
    if ($BackendProc -and !$BackendProc.HasExited) { & taskkill /PID $BackendProc.Id /T /F 2>$null | Out-Null }
    if ($FrontendProc -and !$FrontendProc.HasExited) { & taskkill /PID $FrontendProc.Id /T /F 2>$null | Out-Null }
    Write-Host "[Like Skills] Stopped." -ForegroundColor Green
}
