# Minion's Chocolatey installer (T-RELEASE-0-5-CHOCO).
# It downloads the Windows build from the same GitHub release the Mac downloads come from, checks its checksum, and puts a
# shim for Minion on the PATH. The app's own data lives in %APPDATA%\Minion (see the README).
$ErrorActionPreference = 'Stop'

$packageName = 'minion'
$toolsDir = Split-Path -Parent $MyInvocation.MyCommand.Definition
$url = 'https://github.com/snowcreeksoftware/minion/releases/download/v0.5.0/Minion-0.5.0-win-x64.zip'
$checksum = ''

$packageArgs = @{
  packageName   = $packageName
  unzipLocation = $toolsDir
  url           = $url
  fileType      = 'zip'
}

if ($checksum) {
  $packageArgs['checksum'] = $checksum
  $packageArgs['checksumType'] = 'sha256'
} else {
  # The checksum lives in tools/VERIFICATION.txt; without it the download is refused rather than trusted.
  $verification = Join-Path $toolsDir 'VERIFICATION.txt'
  if (-not (Test-Path -LiteralPath $verification)) {
    throw 'Minion: no checksum (tools/VERIFICATION.txt) and none in the script; refusing to install an unverified download.'
  }
  $line = Get-Content -LiteralPath $verification | Where-Object { $_ -match '^[0-9a-fA-F]{64}\s' } | Select-Object -First 1
  if (-not $line) { throw 'Minion: tools/VERIFICATION.txt holds no sha256 line; refusing to install.' }
  $packageArgs['checksum'] = ($line -split '\s+')[0]
  $packageArgs['checksumType'] = 'sha256'
}

Install-ChocolateyZipPackage @packageArgs

# The zip holds the app's own folder; Chocolatey needs something to point a shim at.
$exe = Get-ChildItem -LiteralPath $toolsDir -Filter 'Minion.exe' -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $exe) { throw 'Minion: the download holds no Minion.exe; the archive is not the Windows build.' }
Install-BinFile -Name 'minion.exe' -Path $exe.FullName
Write-Host "Minion is installed. Start it from the Start menu, or run: minion.exe"
