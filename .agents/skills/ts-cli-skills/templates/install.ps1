# Installs {{name}} from GitHub releases into %LOCALAPPDATA%\{{name}}\bin.
# Usage: irm https://raw.githubusercontent.com/{{repo}}/main/install.ps1 | iex
#   $env:{{NAME}}_VERSION = "0.1.0"   pin a release

$ErrorActionPreference = "Stop"

$Name = "{{name}}"
$Repository = if ($env:CLI_REPOSITORY) { $env:CLI_REPOSITORY } else { "{{repo}}" }
$Version = if ($env:{{NAME}}_VERSION) { $env:{{NAME}}_VERSION } else { "latest" }
$Arch = if ($env:PROCESSOR_ARCHITECTURE -eq "ARM64") { "aarch64" } else { "x86_64" }

$Base = if ($Version -eq "latest") {
  "https://github.com/$Repository/releases/latest/download"
} else {
  "https://github.com/$Repository/releases/download/v$($Version.TrimStart('v'))"
}

$Asset = "$Name-windows-$Arch.exe"
$InstallDir = Join-Path $env:LOCALAPPDATA "$Name\bin"
New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null

$Temp = Join-Path ([System.IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString())
New-Item -ItemType Directory -Force -Path $Temp | Out-Null

try {
  Write-Host "Downloading $Name for windows/$Arch..."
  Invoke-WebRequest "$Base/$Asset" -OutFile (Join-Path $Temp $Asset) -UseBasicParsing
  Invoke-WebRequest "$Base/SHA256SUMS" -OutFile (Join-Path $Temp "SHA256SUMS") -UseBasicParsing

  $line = Select-String -Path (Join-Path $Temp "SHA256SUMS") -Pattern " $([regex]::Escape($Asset))$" |
    Select-Object -First 1
  if (-not $line) { throw "No checksum found for $Asset." }
  $expected = $line.Line.Split(" ")[0].ToLower()
  $actual = (Get-FileHash (Join-Path $Temp $Asset) -Algorithm SHA256).Hash.ToLower()
  if ($actual -ne $expected) { throw "Checksum verification failed for $Asset." }

  Move-Item -Force (Join-Path $Temp $Asset) (Join-Path $InstallDir "$Name.exe")
  Write-Host "Installed $Name to $InstallDir\$Name.exe"
} finally {
  Remove-Item -Recurse -Force $Temp -ErrorAction SilentlyContinue
}

if ($env:Path -notlike "*$InstallDir*") {
  Write-Host ""
  Write-Host "Add it to PATH for this session:"
  Write-Host "  `$env:Path += `";$InstallDir`""
  Write-Host "Persist it for new shells:"
  Write-Host "  setx PATH `"`$env:Path;$InstallDir`""
}
