param(
  [ValidateSet('install','verify')][string]$Mode = 'install'
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/environment.ps1"
$parent = $env:XDG_CONFIG_HOME
if ((Get-Item -LiteralPath $parent).FullName -cne 'E:\Astro-Events-JP\tools\config') {
  throw 'The existing E drive secret directory is required.'
}
$destination = Join-Path $parent 'r10c-observability.dpapi'
foreach ($path in @((Split-Path -Parent $parent), $parent, $destination)) {
  if ((Test-Path -LiteralPath $path) -and
      ((Get-Item -LiteralPath $path -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    throw 'Linked secret storage refused.'
  }
}

if ($Mode -eq 'install') {
  if (Test-Path -LiteralPath $destination) {
    throw 'The dedicated protected file already exists. Use verify.'
  }
  $secret = Read-Host -Prompt 'Paste the Astro-Events-JP Observability token (masked)' -AsSecureString
  try {
    if ($secret.Length -lt 20 -or $secret.Length -gt 200) {
      throw 'Unexpected token length. No secret was stored.'
    }
    $stream = [IO.File]::Open($destination, [IO.FileMode]::CreateNew)
    try {
      $writer = [IO.StreamWriter]::new($stream)
      try { $writer.Write((ConvertFrom-SecureString -SecureString $secret)) }
      finally { $writer.Dispose() }
    } finally { $stream.Dispose() }
  } finally { $secret.Dispose() }
  Write-Output 'Saved to the project DPAPI store for this Windows user.'
  exit 0
}

if (!(Test-Path -LiteralPath $destination -PathType Leaf)) {
  throw 'R10C_OBSERVABILITY_SECRET_NOT_INSTALLED'
}
if ((Get-Item -LiteralPath $destination).Length -gt 16384) {
  throw 'R10C_OBSERVABILITY_SECRET_INVALID'
}
$secret = ConvertTo-SecureString -String ([IO.File]::ReadAllText($destination))
try {
  $start = [Diagnostics.ProcessStartInfo]::new()
  $start.FileName = (Get-Command node -CommandType Application | Select-Object -First 1).Source
  $start.ArgumentList.Add((Join-Path $PSScriptRoot 'r10c-observability-readback.mjs'))
  $start.UseShellExecute = $false
  $start.RedirectStandardInput = $true
  $start.CreateNoWindow = $true
  $process = [Diagnostics.Process]::Start($start)
  try {
    $process.StandardInput.Write([Net.NetworkCredential]::new('', $secret).Password)
    $process.StandardInput.Close()
    $process.WaitForExit()
    $result = $process.ExitCode
  } finally { $process.Dispose() }
} finally { $secret.Dispose() }
exit $result
