# What kept the third shift alive on a laptop with too little memory. Start it once and walk away.
# When free memory runs low it stops the shift, waits until there is memory again, and starts the same command.
# Hobbs finds the unfinished run by itself and carries on from the step it was at.
param([string]$Root = (Get-Location).Path, [double]$StopBelowGB = 2.5, [double]$StartAboveGB = 5)

function Get-FreeGB { [math]::Round((Get-CimInstance Win32_OperatingSystem).FreeVirtualMemory / 1MB, 1) }
function Write-Note($text) { "$((Get-Date).ToUniversalTime().ToString('s'))Z $text" | Add-Content "$Root\.hobbs\keep-running.log" }

for ($try = 1; $try -le 20; $try++) {
  $shift = Start-Process node -ArgumentList 'src/cli.ts', 'shift' -WorkingDirectory $Root -WindowStyle Hidden -PassThru
  $null = $shift.Handle
  $shift.PriorityClass = 'BelowNormal'
  Write-Note "start $try"
  $stopped = $false
  while (-not $shift.HasExited) {
    if ((Get-FreeGB) -lt $StopBelowGB) {
      Write-Note 'stopped: memory is running out'
      taskkill /PID $shift.Id /T /F | Out-Null
      $stopped = $true
      break
    }
    Start-Sleep 20
  }
  if (-not $stopped -and $shift.ExitCode -eq 0) { Write-Note 'the shift has ended'; break }
  do { Start-Sleep 60 } while ((Get-FreeGB) -lt $StartAboveGB)
}
