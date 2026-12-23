# Starts a Claude Code cloud session with a task file, and saves what the terminal showed, with the
# session's link, to -Out. Claude Code starts one only from a real terminal, so open this in a window:
#
#   Start-Process powershell -ArgumentList '-NoExit','-NoProfile','-ExecutionPolicy','Bypass','-File',
#     'scripts/cloudSession.ps1','-Task','<absolute path>','-Out','<absolute path>'
#
# It runs in the main checkout, whose repository is uploaded as it is here, not as it is on GitHub
# (CCR_FORCE_BUNDLE): every commit, but nothing that is not committed, and only that checkout's branch
# by name. The task must not hold a double quote (Windows PowerShell drops them).
param([Parameter(Mandatory = $true)][string]$Task, [Parameter(Mandatory = $true)][string]$Out)
Set-Location (Split-Path (git -C $PSScriptRoot rev-parse --path-format=absolute --git-common-dir))
$Host.UI.RawUI.WindowTitle = 'KinDrive cloud session'
$env:CCR_FORCE_BUNDLE = '1'
claude --cloud (Get-Content -Raw $Task)
Start-Sleep 1
$ui = $Host.UI.RawUI; $last = $ui.CursorPosition.Y; $from = [math]::Max(0, $last - 200)
$cells = $ui.GetBufferContents((New-Object System.Management.Automation.Host.Rectangle 0, $from, ($ui.BufferSize.Width - 1), $last))
$lines = for ($y = 0; $y -lt $cells.GetLength(0); $y++) { (-join (0..($cells.GetLength(1) - 1) | ForEach-Object { $cells[$y, $_].Character })).TrimEnd() }
$lines | Where-Object { $_ } | Out-File -Encoding utf8 $Out
Write-Host "Saved to $Out. You can close this window."
