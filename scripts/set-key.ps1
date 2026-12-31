# Takes the Sign-Speak secret key from the clipboard and saves it in .env.
# The key itself is never printed.
param(
  [string]$Text = (Get-Clipboard -Raw),
  [string]$EnvFile = (Join-Path $PSScriptRoot '..\.env'),
  [switch]$SkipCheck
)

$match = [regex]::Match([string]$Text, 's8k_sk_[A-Za-z0-9_\-]{8,}')
if (-not $match.Success) {
  Write-Host 'No key in the clipboard. Copy the whole key (it starts with s8k_sk_), then run this again.' -ForegroundColor Red
  Write-Host 'V bufere net klyucha. Skopiruyte klyuch tselikom i zapustite komandu snova.' -ForegroundColor Red
  exit 1
}

if (-not (Test-Path $EnvFile)) { Copy-Item (Join-Path $PSScriptRoot '..\.env.example') $EnvFile }
$EnvFile = (Resolve-Path $EnvFile).Path
$lines = @([IO.File]::ReadAllLines($EnvFile) | Where-Object { $_ -notmatch '^\s*SIGNSPEAK_API_KEY\s*=' })
[IO.File]::WriteAllLines($EnvFile, [string[]](@("SIGNSPEAK_API_KEY=$($match.Value)") + $lines))
Write-Host 'OK: the key is saved in .env' -ForegroundColor Green

if (-not $SkipCheck) {
  $env:Path = "$env:ProgramFiles\nodejs;$env:Path"
  Push-Location (Join-Path $PSScriptRoot '..')
  try { node --env-file=.env scripts/check-api.ts } finally { Pop-Location }
}
