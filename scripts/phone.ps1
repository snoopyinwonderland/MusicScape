<#
.SYNOPSIS
  Test MusicScape on a phone: the page comes from GitHub Pages, the analysis runs on this PC.

.DESCRIPTION
  1. Starts the API on this PC (port 8000) with the DEM horizon on, unless one is already running.
  2. Opens a free Cloudflare quick tunnel to it (an https://….trycloudflare.com address; no account).
  3. Prints the phone link (Pages URL + ?api=<tunnel>), copies it to the clipboard and opens a QR code image.
  Leave this window open while testing; Ctrl+C stops the tunnel and the API it started.
  The tunnel address changes every time this script starts; the phone remembers the last one,
  so after a restart just scan the new QR code.

  Needs cloudflared:  winget install --id Cloudflare.cloudflared
  The QR code uses the `segno` Python package, fetched by uv on first use.

.EXAMPLE
  .\scripts\phone.ps1
#>
param(
  [string]$PagesUrl = "https://snoopyinwonderland.github.io/MusicScape/",
  [int]$Port = 8000,
  # Don't open the QR image window.
  [switch]$NoQrWindow,
  # Also draw the QR in the terminal (needs a window about 30 lines tall).
  [switch]$TerminalQr
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$api = Join-Path $root "services\api"
$logs = Join-Path ([IO.Path]::GetTempPath()) "musicscape-phone"
New-Item -ItemType Directory -Force $logs | Out-Null

function Find-Cloudflared {
  $cmd = Get-Command cloudflared -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  foreach ($candidate in @(
      "$env:ProgramFiles\cloudflared\cloudflared.exe",
      "${env:ProgramFiles(x86)}\cloudflared\cloudflared.exe",
      "$env:LOCALAPPDATA\Microsoft\WinGet\Links\cloudflared.exe")) {
    if ($candidate -and (Test-Path $candidate)) { return $candidate }
  }
  return $null
}

function Test-Api([string]$base) {
  try {
    $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 "$base/api/v1/health"
    return $r.StatusCode -eq 200
  } catch { return $false }
}

function Stop-Tree($process) {
  if ($process -and -not $process.HasExited) { taskkill /T /F /PID $process.Id | Out-Null }
}

$cloudflared = Find-Cloudflared
if (-not $cloudflared) {
  Write-Host "cloudflared가 없습니다. 아래 명령으로 설치한 뒤 새 PowerShell 창에서 다시 실행하세요:" -ForegroundColor Yellow
  Write-Host "  winget install --id Cloudflare.cloudflared"
  exit 1
}

$apiProcess = $null
$tunnel = $null
try {
  $local = "http://localhost:$Port"
  if (Test-Api $local) {
    Write-Host "이미 켜져 있는 API를 씁니다 ($local)."
    Write-Host "  사진의 위치 일치율을 보려면 그 API가 MUSICSCAPE_REFERENCE_PROVIDER=dem 으로 실행 중이어야 합니다." -ForegroundColor DarkGray
    $origin = ([uri]$PagesUrl).GetLeftPart([UriPartial]::Authority)
    $allowed = $null
    try {
      $allowed = (Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 -Headers @{ Origin = $origin } "$local/api/v1/health").Headers["Access-Control-Allow-Origin"]
    } catch {}
    if ($allowed -ne $origin) {
      throw "켜져 있는 API가 $origin 의 요청을 허용하지 않습니다(MUSICSCAPE_CORS_ORIGINS 확인). 그 API를 끄고 다시 실행하면 이 스크립트가 직접 띄웁니다."
    }
  } else {
    Write-Host "API를 시작합니다 ($local, 첫 분석은 모델을 불러오느라 느립니다)..."
    $env:MUSICSCAPE_REFERENCE_PROVIDER = "dem"
    $apiProcess = Start-Process uv -WorkingDirectory $api -NoNewWindow -PassThru `
      -ArgumentList "run", "--extra", "ml", "--extra", "geo", "uvicorn", "app.main:app", "--port", "$Port" `
      -RedirectStandardOutput (Join-Path $logs "api.out.log") -RedirectStandardError (Join-Path $logs "api.err.log")
    $deadline = (Get-Date).AddSeconds(90)
    while (-not (Test-Api $local)) {
      if ($apiProcess.HasExited -or (Get-Date) -gt $deadline) {
        throw "API가 시작되지 않았습니다. 로그: $logs\api.err.log"
      }
      Start-Sleep -Seconds 1
    }
  }

  Write-Host "터널을 엽니다..."
  $tunnelLog = Join-Path $logs "tunnel.log"
  Remove-Item $tunnelLog -ErrorAction SilentlyContinue
  $tunnel = Start-Process $cloudflared -NoNewWindow -PassThru `
    -ArgumentList "tunnel", "--no-autoupdate", "--url", $local `
    -RedirectStandardOutput (Join-Path $logs "tunnel.out.log") -RedirectStandardError $tunnelLog
  $public = $null
  $deadline = (Get-Date).AddSeconds(45)
  while (-not $public) {
    if ($tunnel.HasExited -or (Get-Date) -gt $deadline) { throw "터널 주소를 받지 못했습니다. 로그: $tunnelLog" }
    Start-Sleep -Milliseconds 500
    if (Test-Path $tunnelLog) {
      $found = Select-String -Path $tunnelLog -Pattern "https://[a-z0-9-]+\.trycloudflare\.com" | Select-Object -First 1
      if ($found) { $public = $found.Matches[0].Value }
    }
  }
  # A new quick-tunnel name takes a few seconds to resolve.
  $deadline = (Get-Date).AddSeconds(60)
  while (-not (Test-Api $public)) {
    if ((Get-Date) -gt $deadline) { Write-Host "터널이 아직 응답하지 않습니다. 잠시 뒤 휴대폰에서 열어 보세요." -ForegroundColor Yellow; break }
    Start-Sleep -Seconds 2
  }

  $link = "$($PagesUrl.TrimEnd('/'))/?api=$([uri]::EscapeDataString($public))"
  Set-Clipboard -Value $link
  Write-Host ""
  Write-Host "휴대폰에서 이 주소를 여세요 (클립보드에도 복사했습니다):" -ForegroundColor Green
  Write-Host "  $link"
  Write-Host ""

  $qrPng = Join-Path $logs "phone-link.png"
  [Console]::OutputEncoding = [Text.Encoding]::UTF8
  # The image is the main QR: a terminal QR is ~30 lines tall and gets cut off in short panels.
  $qrScript = "import segno, sys; q = segno.make(sys.argv[1], error='m'); q.save(sys.argv[2], scale=10, border=3); sys.argv[3] == '1' and q.terminal(compact=True)"
  uv run --no-project --quiet --with segno python -c $qrScript $link $qrPng $(if ($TerminalQr) { "1" } else { "0" })
  if ($LASTEXITCODE -eq 0) {
    Write-Host "QR 코드 그림: $qrPng"
    if (-not $NoQrWindow) { Start-Process $qrPng }
  }

  Write-Host ""
  Write-Host "테스트하는 동안 이 창을 열어 두세요. Ctrl+C로 끝냅니다." -ForegroundColor Green
  Wait-Process -Id $tunnel.Id
} finally {
  Stop-Tree $tunnel
  Stop-Tree $apiProcess
}
