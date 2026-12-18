#requires -Version 5.1
<#
.SYNOPSIS
    Build a Chrome Web Store-ready zip from the extension source.

.DESCRIPTION
    Produces build/gog-enhancer-webstore.zip from the extension/ folder —
    only the extension files (code, manifest, icons). README/PRIVACY/LICENSE,
    the store-assets/ folder (STORE_LISTING + screenshots), tests, and tooling all
    stay out of the package.

.EXAMPLE
    .\scripts\build.ps1
    # writes build/gog-enhancer-webstore.zip

.EXAMPLE
    .\scripts\build.ps1 -OutPath build/gog-enhancer-v2.2.0.zip
#>
param(
    [string]$OutPath = "build/gog-enhancer-webstore.zip"
)

$ErrorActionPreference = "Stop"

# This script lives in scripts/; every path below is relative to the repository root.
$root = Split-Path -Parent $PSScriptRoot

$source = Join-Path $root "extension"
if (-not (Test-Path $source)) {
    throw "Extension folder not found: $source"
}

$resolvedOut = if ([System.IO.Path]::IsPathRooted($OutPath)) {
    $OutPath
} else {
    Join-Path $root $OutPath
}

# Make sure the output directory exists (build/ on a fresh checkout otherwise).
$outDir = Split-Path -Parent $resolvedOut
if ($outDir -and -not (Test-Path $outDir)) {
    New-Item -ItemType Directory -Path $outDir -Force | Out-Null
}

# What goes in the zip. Docs (*.md) and screenshots (*.png at root) stay out.
$include = @(
    "background",
    "_locales",
    "content",
    "icons",
    "lib",
    "onboarding",
    "options",
    "popup",
    "tags",
    "tour",
    "manifest.json"
)

foreach ($name in $include) {
    $p = Join-Path $source $name
    if (-not (Test-Path $p)) {
        throw "Missing required path: $p"
    }
}

$manifest = Get-Content (Join-Path $source "manifest.json") -Raw | ConvertFrom-Json
$version = $manifest.version

# Version history: before overwriting the previous build, read the version
# baked into its manifest.json and, if it differs from the one we're about to
# build, move the old zip into archive/<version>/ in the project root (git-ignored) so a
# full history is preserved; an archived file is never overwritten.
# Same-version rebuilds just overwrite (they aren't a new release).
if (Test-Path $resolvedOut) {
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $prevVersion = $null
    try {
        $zip = [System.IO.Compression.ZipFile]::OpenRead($resolvedOut)
        try {
            $entry = $zip.Entries | Where-Object { $_.FullName -eq "manifest.json" } | Select-Object -First 1
            if ($entry) {
                $reader = New-Object System.IO.StreamReader($entry.Open())
                try { $prevVersion = ($reader.ReadToEnd() | ConvertFrom-Json).version } finally { $reader.Dispose() }
            }
        } finally { $zip.Dispose() }
    } catch { }

    if ($prevVersion -and $prevVersion -ne $version) {
        $archiveDir = Join-Path (Join-Path $root "archive") $prevVersion
        if (-not (Test-Path $archiveDir)) {
            New-Item -ItemType Directory -Path $archiveDir -Force | Out-Null
        }
        $archived = Join-Path $archiveDir "gog-enhancer-v$prevVersion.zip"
        if (Test-Path $archived) {
            $archived = Join-Path $archiveDir ("gog-enhancer-v$prevVersion." + (Get-Date -Format "yyyyMMdd-HHmmss") + ".zip")
        }
        Move-Item $resolvedOut $archived
        Write-Output "Archived previous build (v$prevVersion) -> $archived"
    } else {
        Remove-Item $resolvedOut -Force
    }
}

# Push into source so relative paths in the zip don't carry an outer dir.
Push-Location $source
try {
    Compress-Archive -Path $include -DestinationPath $resolvedOut -CompressionLevel Optimal
} finally {
    Pop-Location
}

$sizeKB = [Math]::Round((Get-Item $resolvedOut).Length / 1KB, 1)
Write-Output "Built $resolvedOut (v$version, $sizeKB KB)"
