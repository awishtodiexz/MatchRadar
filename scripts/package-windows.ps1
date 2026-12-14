[CmdletBinding()]
param([switch]$UpgradeFixture)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$root = Split-Path -Parent $PSScriptRoot
$desktop = Join-Path $root 'src-tauri'
$target = if (-not $env:CARGO_TARGET_DIR) {
    Join-Path $desktop 'target'
} elseif ([IO.Path]::IsPathRooted($env:CARGO_TARGET_DIR)) {
    $env:CARGO_TARGET_DIR
} else {
    Join-Path $desktop $env:CARGO_TARGET_DIR
}
$cargoHome = if ($env:CARGO_HOME) { $env:CARGO_HOME } else { Join-Path $env:USERPROFILE '.cargo' }
$separator = [char]31
$original = $env:CARGO_ENCODED_RUSTFLAGS
$flags = if ($original) { $original.Split($separator) } elseif ($env:RUSTFLAGS) { $env:RUSTFLAGS -split ' +' }
$mappings = [ordered]@{
    '/build/home' = $env:USERPROFILE
    '/build/cargo' = $cargoHome
    '/build/matchradar' = $root
}
$remapped = foreach ($destination in $mappings.Keys) {
    $path = $mappings[$destination].TrimEnd('\', '/')
    "--remap-path-prefix=$path=$destination"
    "--remap-path-prefix=$($path.Replace('\', '/'))=$destination"
}

Push-Location $root
try {
    $env:CARGO_ENCODED_RUSTFLAGS = (@($flags | Where-Object { $_ }) + $remapped) -join $separator
    if ($UpgradeFixture) {
        npm run tauri build -- --ci --bundles nsis --config verification/native/upgrade-fixture.json
    } else {
        npm run tauri build -- --ci --bundles nsis
    }
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    $binary = [IO.File]::ReadAllBytes((Join-Path $target 'release/matchradar.exe'))
    foreach ($encoding in @([Text.Encoding]::GetEncoding(28591), [Text.Encoding]::Unicode)) {
        if ($encoding.GetString($binary) -match '(?i)[a-z]:[\\/]Users[\\/]') {
            throw 'The packaged application contains an absolute Windows user path.'
        }
    }
    Write-Host 'Packaged application passed the Windows user-path check.'
}
finally {
    $env:CARGO_ENCODED_RUSTFLAGS = $original
    Pop-Location
}
