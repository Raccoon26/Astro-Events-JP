$ErrorActionPreference = 'Stop'
$candidate = (Get-Item -LiteralPath (Join-Path $PSScriptRoot '../..')).FullName
if ($candidate -notin @('D:\Astro-Events-JP', 'E:\Astro-Events-JP')) { throw 'Project drive unavailable. Stop; no fallback.' }
$env:TEMP = Join-Path $candidate 'temp'
$env:TMP = $env:TEMP
$env:TMPDIR = $env:TEMP
$state = node "$PSScriptRoot/preflight.mjs" | ConvertFrom-Json
if ($LASTEXITCODE -ne 0) { throw 'Path policy rejected this workspace' }
if (-not $state.localDriveVerified -or (Get-Item -LiteralPath $state.root).FullName -ne $candidate) { throw 'Workspace mismatch' }
$env:npm_config_cache = Join-Path $candidate 'cache/npm'
$env:XDG_CACHE_HOME = Join-Path $candidate 'cache'
$env:XDG_CONFIG_HOME = Join-Path $candidate 'tools/config'
$env:WRANGLER_LOG_PATH = Join-Path $candidate 'logs/wrangler.log'
$env:WRANGLER_SEND_METRICS = 'false'
$env:CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV = 'false'
foreach ($directory in @($env:TEMP, $env:npm_config_cache, $env:XDG_CONFIG_HOME, (Join-Path $candidate 'logs'), (Join-Path $candidate 'reports'))) {
  New-Item -ItemType Directory -Force -Path $directory | Out-Null
}
Write-Output "Project environment configured under $candidate for this PowerShell session."
