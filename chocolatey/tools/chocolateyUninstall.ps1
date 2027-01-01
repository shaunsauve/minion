# Minion's Chocolatey uninstaller (T-RELEASE-0-5-CHOCO).
# It removes the shim and the files the installer put in the tools folder. Minion's own data (%APPDATA%\Minion) is left
# alone: the operator's accounts and history are theirs, not the package's.
$ErrorActionPreference = 'Stop'

$toolsDir = Split-Path -Parent $MyInvocation.MyCommand.Definition
$packageName = 'minion'

Uninstall-BinFile -Name 'minion.exe'
Remove-Item -LiteralPath (Join-Path $toolsDir 'Minion.exe') -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath (Join-Path $toolsDir 'resources') -Recurse -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath (Join-Path $toolsDir 'locales') -Recurse -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath (Join-Path $toolsDir 'chrome_100_percent.pak') -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath (Join-Path $toolsDir 'chrome_200_percent.pak') -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath (Join-Path $toolsDir 'icudtl.dat') -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath (Join-Path $toolsDir 'v8_context_snapshot.bin') -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath (Join-Path $toolsDir 'v8_context_snapshot.bin') -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath (Join-Path $toolsDir 'vk_swiftshader.dll') -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath (Join-Path $toolsDir 'vulkan-1.dll') -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath (Join-Path $toolsDir 'd3dcompiler_47.dll') -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath (Join-Path $toolsDir 'libEGL.dll') -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath (Join-Path $toolsDir 'libGLESv2.dll') -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath (Join-Path $toolsDir 'd3dcompiler_47.dll') -Force -ErrorAction SilentlyContinue
Write-Host 'Minion is removed. Its data in %APPDATA%\Minion was left alone.'
