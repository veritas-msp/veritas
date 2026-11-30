#Requires -Version 5.1
<#
  Builds the Linux and macOS agents (self-contained, single file) and packs one
  tar.gz per platform/arch into unix/dist, with dist/manifest.json (version + SHA-256)
  that the Veritas server reads to offer updates.

  Usage:  .\build.ps1                 # all targets, version from ..\VERSION
          .\build.ps1 -Rids linux-x64 # a single target
#>
param(
  [string[]]$Rids = @("linux-x64", "linux-arm64", "osx-x64", "osx-arm64"),
  [string]$Version = "",
  [string]$Configuration = "Release"
)

$ErrorActionPreference = "Stop"
$Root = $PSScriptRoot
$Src = Join-Path $Root "src\VeritasAgent.Unix"
$Launcher = Join-Path $Root "packaging\veritas-agent-run"
$BuildDir = Join-Path $Root "build"
$DistDir = Join-Path $Root "dist"
if (-not $Version) { $Version = (Get-Content (Join-Path $Root "..\VERSION") -Raw).Trim() }

Write-Host ("=== Veritas Agent (Linux/macOS) {0} ===" -f $Version)
New-Item -ItemType Directory -Force -Path $DistDir, $BuildDir | Out-Null

$packages = @()
foreach ($rid in $Rids) {
  $platform = if ($rid.StartsWith("osx")) { "macos" } else { "linux" }
  $arch = $rid.Split("-")[1]
  $out = Join-Path $BuildDir $rid
  if (Test-Path $out) { Remove-Item -Recurse -Force $out }

  Write-Host "Publishing $rid..."
  dotnet publish $Src -c $Configuration -r $rid --self-contained true `
    -p:PublishSingleFile=true -p:Version=$Version -o $out | Out-Host
  if ($LASTEXITCODE -ne 0) { throw "dotnet publish failed for $rid" }

  # Launcher with Unix line endings, whatever git did to it on Windows.
  $sh = (Get-Content $Launcher -Raw) -replace "`r`n", "`n"
  [System.IO.File]::WriteAllText((Join-Path $out "veritas-agent-run"), $sh, (New-Object System.Text.UTF8Encoding($false)))
  Get-ChildItem $out -Filter "*.pdb" -ErrorAction SilentlyContinue | Remove-Item -Force
  Get-ChildItem $out -Filter "*.json" -ErrorAction SilentlyContinue | Where-Object { $_.Name -like "appsettings*" } | Remove-Item -Force

  $file = "VeritasAgent-$platform-$arch.tar.gz"
  $archive = Join-Path $DistDir $file
  if (Test-Path $archive) { Remove-Item -Force $archive }
  # bsdtar (Windows 10+). Modes are fixed by the installer (chmod 0755) on the target.
  $bsdtar = Join-Path $env:SystemRoot "System32\tar.exe"
  & $bsdtar -czf $archive -C $out "veritas-agent" "veritas-agent-run"
  if ($LASTEXITCODE -ne 0) { throw "tar failed for $rid" }

  $item = Get-Item $archive
  $packages += [ordered]@{
    platform = $platform
    arch     = $arch
    version  = $Version
    format   = "tar.gz"
    file     = $file
    sha256   = (Get-FileHash $archive -Algorithm SHA256).Hash.ToLowerInvariant()
    size     = $item.Length
  }
  Write-Host ("  -> {0} ({1:N1} MB)" -f $file, ($item.Length / 1MB))
}

# Merge with targets built earlier (a partial -Rids run keeps the others).
$manifestPath = Join-Path $DistDir "manifest.json"
$existing = @()
if (Test-Path $manifestPath) {
  try { $existing = @((Get-Content $manifestPath -Raw | ConvertFrom-Json).packages) } catch { $existing = @() }
}
$built = $packages | ForEach-Object { "$($_.platform)-$($_.arch)" }
$kept = @($existing | Where-Object { $built -notcontains "$($_.platform)-$($_.arch)" -and (Test-Path (Join-Path $DistDir $_.file)) })
$manifest = [ordered]@{
  generatedAt = (Get-Date).ToUniversalTime().ToString("o")
  packages    = @($kept + $packages)
}
[System.IO.File]::WriteAllText($manifestPath, ($manifest | ConvertTo-Json -Depth 5), (New-Object System.Text.UTF8Encoding($false)))
Write-Host "Manifest: $manifestPath"
