#!/usr/bin/env pwsh
<#
.SYNOPSIS
    Downloads, verifies (SHA-256), and extracts official scrcpy-win64-v5.0.1 into src-tauri/resources/scrcpy/.

.DESCRIPTION
    Supports both local offline development (reusing a verified local scrcpy-win64-v5.0.1.zip
    or scrcpy-win64-v5.0.1/ folder if present) and clean CI builds on GitHub Actions.
#>
[CmdletBinding()]
param(
    [switch]$ForceDownload
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$ScrcpyVersion = '5.0.1'
$ArchiveName = "scrcpy-win64-v$ScrcpyVersion.zip"
$DownloadUrl = "https://github.com/Genymobile/scrcpy/releases/download/v$ScrcpyVersion/$ArchiveName"
$ExpectedSha256 = 'b12a2c4ee8be317422451fc7dcf8ee20a71b5ea7ef9ad73ddd825a25316227a5'

$ExpectedFiles = @(
    'AdbWinApi.dll',
    'AdbWinUsbApi.dll',
    'LICENSE.txt',
    'SDL3.dll',
    'adb.exe',
    'avcodec-63.dll',
    'avformat-63.dll',
    'avutil-61.dll',
    'disconnected.png',
    'libusb-1.0.dll',
    'open_a_terminal_here.bat',
    'scrcpy-noconsole.vbs',
    'scrcpy-server',
    'scrcpy.exe',
    'scrcpy.png',
    'swresample-7.dll'
)

$RepoRoot = Split-Path -Parent $PSScriptRoot
$TargetDir = Join-Path $RepoRoot 'src-tauri\resources\scrcpy'
$LocalZip = Join-Path $RepoRoot $ArchiveName
$LocalExtractedDir = Join-Path $RepoRoot "scrcpy-win64-v$ScrcpyVersion"

function Test-AllExpectedFiles {
    param([string]$Dir)
    if (-not (Test-Path -LiteralPath $Dir -PathType Container)) {
        return $false
    }
    foreach ($f in $ExpectedFiles) {
        if (-not (Test-Path -LiteralPath (Join-Path $Dir $f) -PathType Leaf)) {
            return $false
        }
    }
    return $true
}

function Assert-ZipSha256 {
    param([string]$ZipPath)
    $actual = (Get-FileHash -LiteralPath $ZipPath -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($actual -ne $ExpectedSha256) {
        throw "SHA-256 verification FAILED for $ZipPath`nExpected: $ExpectedSha256`nActual:   $actual"
    }
    Write-Host "[OK] SHA-256 verified: $actual" -ForegroundColor Green
}

function Sync-ScrcpyFiles {
    param([string]$SourceDir, [string]$DestDir)
    if (Test-Path -LiteralPath $DestDir) {
        Get-ChildItem -LiteralPath $DestDir -Force | Remove-Item -Recurse -Force
    } else {
        New-Item -ItemType Directory -Path $DestDir -Force | Out-Null
    }

    foreach ($f in $ExpectedFiles) {
        $src = Join-Path $SourceDir $f
        if (-not (Test-Path -LiteralPath $src -PathType Leaf)) {
            throw "Missing required scrcpy v$ScrcpyVersion file: $src"
        }
        Copy-Item -LiteralPath $src -Destination (Join-Path $DestDir $f) -Force
    }
}

Write-Host "=== Preparing scrcpy-win64-v$ScrcpyVersion ===" -ForegroundColor Cyan
Write-Host "Target directory: $TargetDir"

$TempRoot = Join-Path ([System.IO.Path]::GetTempPath()) ("adb-screen-scrcpy-" + [Guid]::NewGuid().ToString('N'))

try {
    $zipToExtract = $null

    if (-not $ForceDownload -and (Test-Path -LiteralPath $LocalZip -PathType Leaf)) {
        Write-Host "Found local archive: $LocalZip"
        Assert-ZipSha256 -ZipPath $LocalZip
        $zipToExtract = $LocalZip
    } elseif (-not $ForceDownload -and (Test-AllExpectedFiles -Dir $LocalExtractedDir)) {
        Write-Host "Found complete local folder: $LocalExtractedDir"
        Sync-ScrcpyFiles -SourceDir $LocalExtractedDir -DestDir $TargetDir
    } else {
        New-Item -ItemType Directory -Path $TempRoot -Force | Out-Null
        $downloadedZip = Join-Path $TempRoot $ArchiveName
        Write-Host "Downloading $DownloadUrl ..."
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
        Invoke-WebRequest -Uri $DownloadUrl -OutFile $downloadedZip -UseBasicParsing
        Assert-ZipSha256 -ZipPath $downloadedZip
        $zipToExtract = $downloadedZip
    }

    if ($null -ne $zipToExtract) {
        $extractDir = Join-Path $TempRoot 'extracted'
        New-Item -ItemType Directory -Path $extractDir -Force | Out-Null
        Write-Host "Extracting $zipToExtract ..."
        Expand-Archive -LiteralPath $zipToExtract -DestinationPath $extractDir -Force

        $innerDir = Join-Path $extractDir "scrcpy-win64-v$ScrcpyVersion"
        if (-not (Test-AllExpectedFiles -Dir $innerDir)) {
            if (Test-AllExpectedFiles -Dir $extractDir) {
                $innerDir = $extractDir
            } else {
                throw "Extracted archive does not contain all $($ExpectedFiles.Count) expected scrcpy v$ScrcpyVersion files."
            }
        }

        Sync-ScrcpyFiles -SourceDir $innerDir -DestDir $TargetDir
    }

    if (-not (Test-AllExpectedFiles -Dir $TargetDir)) {
        throw "Post-copy verification failed for $TargetDir"
    }

    $copiedCount = @(Get-ChildItem -LiteralPath $TargetDir -File).Count
    Write-Host "[OK] Bundled $copiedCount scrcpy v$ScrcpyVersion files into $TargetDir" -ForegroundColor Green
} finally {
    if (Test-Path -LiteralPath $TempRoot) {
        Remove-Item -LiteralPath $TempRoot -Recurse -Force -ErrorAction SilentlyContinue
    }
}
