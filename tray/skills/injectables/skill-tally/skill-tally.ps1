# Minion's portable skill tally for Windows PowerShell 5.1 and pwsh 7 (docs/specs/minion-skills.md S28-S31).
#   powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File skill-tally.ps1 <skill-name> [project]
# Same line format and key rule as skill-tally.sh:  <skill> <project> <machine> <count> <YYYY-MM-DD>, one per key, sorted.
# Safety: exits 0 and prints nothing whatever happens; writes only the log beside this script, one temp sibling and one lock
# directory beside it; no network, no dynamic code; if the lock is not free within ~0.5 s the count is skipped.
$ErrorActionPreference = 'SilentlyContinue'
try {
    $pattern = '^[A-Za-z0-9][A-Za-z0-9:_.-]*$'
    $skill = ''
    if ($args.Count -ge 1) { $skill = ([string]$args[0]).TrimStart('/') }
    if ($skill.Length -gt 100) { $skill = $skill.Substring(0, 100) }
    if ($skill -match $pattern) {
        $project = ''
        if ($args.Count -ge 2) { $project = [string]$args[1] }
        if (-not $project) {
            $top = $null
            if (Get-Command git -CommandType Application) { $top = (& git rev-parse --show-toplevel 2>$null | Select-Object -First 1) }
            if ($top) { $project = Split-Path -Leaf ([string]$top) } else { $project = Split-Path -Leaf (Get-Location).Path }
        }
        if ($project.Length -gt 100) { $project = $project.Substring(0, 100) }
        if ($project -notmatch $pattern) { $project = '-' }

        $machine = ([Environment]::MachineName).ToLowerInvariant()
        $machine = ($machine -split '\.')[0] -replace '[^a-z0-9_.-]', ''
        if ($machine.Length -gt 40) { $machine = $machine.Substring(0, 40) }
        if ($machine -notmatch '^[a-z0-9]') { $machine = 'unknown' }

        # The folder is this script's own (spec § The folders, by kind): the tally is installed into the data folder's skill-tally/, so the log
        # lands there without the script naming a path (N10).
        $dir = $PSScriptRoot
        if (-not $dir) { $dir = Split-Path -Parent $MyInvocation.MyCommand.Path }
        if (-not $dir) { return }
        $log = Join-Path $dir 'skill-tally.log'
        $lock = Join-Path $dir '.skill-tally.lock'
        $tmp = Join-Path $dir ('.skill-tally.tmp.' + $PID)
        if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir | Out-Null }

        $have = $false
        for ($i = 0; $i -lt 10 -and -not $have; $i++) {
            try { New-Item -ItemType Directory -Path $lock -ErrorAction Stop | Out-Null; $have = $true } catch {
                $item = Get-Item -LiteralPath $lock
                if ($item -and ((Get-Date) - $item.LastWriteTime).TotalSeconds -gt 60) { Remove-Item -LiteralPath $lock }
                else { Start-Sleep -Milliseconds 50 }
            }
        }
        if ($have) {
            try {
                $lines = @()
                if (Test-Path -LiteralPath $log) { $lines = @([IO.File]::ReadAllLines($log)) }
                if ($lines.Count -lt 5000) {
                    $key = "$skill $project $machine"
                    $count = 0
                    $keep = New-Object System.Collections.Generic.List[string]
                    foreach ($l in $lines) {
                        $f = $l.Trim() -split '\s+'
                        if ($f.Count -eq 5 -and ($f[0] + ' ' + $f[1] + ' ' + $f[2]) -eq $key -and $f[3] -match '^\d+$') { if ([int]$f[3] -gt $count) { $count = [int]$f[3] } }
                        else { $keep.Add($l) }
                    }
                    $keep.Add(($key + ' ' + ($count + 1) + ' ' + (Get-Date -Format 'yyyy-MM-dd')))
                    $arr = $keep.ToArray()
                    [Array]::Sort($arr, [StringComparer]::Ordinal)
                    [IO.File]::WriteAllText($tmp, (($arr -join "`n") + "`n"), (New-Object System.Text.UTF8Encoding($false)))
                    Move-Item -LiteralPath $tmp -Destination $log -Force
                }
            } finally {
                if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp }
                Remove-Item -LiteralPath $lock
            }
        }
    }
} catch { }
exit 0
