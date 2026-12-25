$ErrorActionPreference = 'Stop'

$allowedOrigin = 'https://mo7amedrabei14-cell.github.io'
$current = [Environment]::GetEnvironmentVariable('OLLAMA_ORIGINS', 'User')
$origins = @()
if ($current) {
    $origins += $current.Split(',') | ForEach-Object { $_.Trim() } | Where-Object { $_ }
}
if ($origins -notcontains '*' -and $origins -notcontains $allowedOrigin) {
    $origins += $allowedOrigin
}
$originValue = ($origins | Select-Object -Unique) -join ','

[Environment]::SetEnvironmentVariable('OLLAMA_ORIGINS', $originValue, 'User')
$env:OLLAMA_ORIGINS = $originValue

Write-Host ''
Write-Host 'Work Helper - Local AI connection setup' -ForegroundColor Cyan
Write-Host 'Allowed browser origin:' $allowedOrigin
Write-Host ''

$appCandidates = @(
    (Join-Path $env:LOCALAPPDATA 'Programs\Ollama\ollama app.exe'),
    (Join-Path $env:ProgramFiles 'Ollama\ollama app.exe')
)
$appPath = $appCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
$ollamaCommand = Get-Command 'ollama.exe' -ErrorAction SilentlyContinue

$running = Get-Process -ErrorAction SilentlyContinue |
    Where-Object { $_.ProcessName -like 'ollama*' }

if ($running) {
    $running | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 2
}

if ($appPath) {
    Start-Process -FilePath $appPath
}
elseif ($ollamaCommand) {
    Start-Process -FilePath $ollamaCommand.Source -ArgumentList 'serve' -WindowStyle Hidden
}
else {
    throw 'Ollama was not found. Install Ollama, then run this setup again.'
}

Write-Host 'Restarted Ollama with the Work Helper browser permission.' -ForegroundColor Green
Write-Host 'Checking the local API...' -ForegroundColor Gray

$ready = $false
for ($i = 0; $i -lt 20; $i++) {
    try {
        $tags = Invoke-RestMethod -Uri 'http://127.0.0.1:11434/api/tags' -TimeoutSec 2
        $ready = $true
        break
    }
    catch {
        Start-Sleep -Seconds 1
    }
}

if (-not $ready) {
    Write-Warning 'Ollama did not answer yet. Open Ollama from the Start menu and retry the Work Helper page.'
}
else {
    $hasModel = @($tags.models | Where-Object {
        $_.name -eq 'qwen3.5:9b' -or $_.name -like 'qwen3.5:9b-*'
    }).Count -gt 0

    if ($hasModel) {
        Write-Host 'Qwen3.5 9B is installed and ready.' -ForegroundColor Green
    }
    else {
        Write-Warning 'Qwen3.5 9B is not installed. In Terminal run: ollama pull qwen3.5:9b'
    }
}

Write-Host ''
Write-Host 'Setup finished. Return to Work Helper and refresh the page (Ctrl+F5).' -ForegroundColor Cyan
Write-Host 'This script only allows the Work Helper website origin; it does not expose Ollama to your network.'
Write-Host ''
Read-Host 'Press Enter to close'
