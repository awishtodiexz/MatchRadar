[CmdletBinding()]
param(
    [switch]$SkipInstall,
    [switch]$SkipTests
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$root = Split-Path -Parent $PSScriptRoot
. "$PSScriptRoot\checkout.ps1"
Push-Location $root
$originalTemp = $env:TEMP
$originalTmp = $env:TMP
$originalPath = $env:Path
try {
    $npmCommand = Get-Command npm.cmd -ErrorAction SilentlyContinue
    if (-not $npmCommand) { $npmCommand = Get-Command npm -ErrorAction SilentlyContinue }
    if (-not $npmCommand) { throw 'npm was not found on PATH. Install Node.js 22 first.' }
    $npm = $npmCommand.Source
    if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
        throw 'cargo was not found on PATH. Install stable Rust with the MSVC toolchain first.'
    }

    $vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
    if (-not (Test-Path $vswhere)) {
        throw 'vswhere.exe was not found. Install Visual Studio Build Tools with the "Desktop development with C++" workload.'
    }
    $vsPath = & $vswhere -latest -products * `
        -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 `
        -property installationPath
    if (-not $vsPath) {
        throw 'MSVC C++ build tools were not found. Install the "Desktop development with C++" workload in Visual Studio Build Tools.'
    }

    $devShell = Join-Path $vsPath 'Common7\Tools\Microsoft.VisualStudio.DevShell.dll'
    if (-not (Test-Path $devShell)) {
        throw "Visual Studio developer shell module was not found at $devShell."
    }
    Import-Module $devShell
    $env:Path = "$(Split-Path -Parent $vswhere);$env:Path"
    Enter-VsDevShell -VsInstallPath $vsPath -SkipAutomaticLocation `
        -DevCmdArguments '-arch=x64 -host_arch=x64' | Out-Null

    $startHead = Get-CheckoutHead $root
    $startClean = $startHead -and -not (Get-CheckoutChanges $root)
    if (-not $startHead) {
        Write-Host 'Building a source archive. This installer is for local use and cannot be published by the release script.'
    }
    $stamp = Join-Path $root 'src-tauri\target\release\bundle\nsis\verified-commit'
    if (Test-Path -LiteralPath $stamp) { Remove-Item -LiteralPath $stamp }

    # MSVC and the linker create temporary files under %TEMP%. Keep them inside
    # the ignored target directory so builds are not affected by locked temp files.
    $tempDir = Join-Path $root 'src-tauri\target\.build-temp'
    New-Item -ItemType Directory -Force -Path $tempDir | Out-Null
    $env:TEMP = $tempDir
    $env:TMP = $tempDir

    function Invoke-Step([string]$Label, [scriptblock]$Command) {
        Write-Host "`n==> $Label" -ForegroundColor Cyan
        & $Command
        $code = $LASTEXITCODE
        if ($code -ne 0) { throw "$Label failed (exit $code)." }
    }

    if (-not $SkipInstall) {
        Invoke-Step 'Install locked dependencies' { & $npm ci --no-audit --no-fund }
    }
    Invoke-Step 'Version check' { & node 'scripts/check-version.mjs' }
    Invoke-Step 'CSS checks' { & $npm run check:css }
    Invoke-Step 'Format check' { & $npm run format:check }
    Invoke-Step 'Lint' { & $npm run lint }
    if (-not $SkipTests) {
        Invoke-Step 'Frontend tests' { & $npm test }
    }
    if ($SkipTests) {
        Invoke-Step 'Frontend build' { & $npm run build }
    } else {
        Invoke-Step 'UI journeys and accessibility' { & $npm run verify:ui }
    }
    Invoke-Step 'Rust format check' {
        cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
    }
    Invoke-Step 'Rust lint' {
        cargo clippy --locked --all-targets --manifest-path src-tauri/Cargo.toml -- -D warnings
    }
    if (-not $SkipTests) {
        Invoke-Step 'Rust tests' {
            cargo test --locked --manifest-path src-tauri/Cargo.toml
        }
    }
    Invoke-Step 'Tauri installer' { & (Join-Path $PSScriptRoot 'package-windows.ps1') }

    $version = (Get-Content 'package.json' -Raw | ConvertFrom-Json).version
    $installer = Get-Item -LiteralPath "src-tauri\target\release\bundle\nsis\MatchRadar_${version}_x64-setup.exe"

    $installerHash = (Get-FileHash $installer.FullName -Algorithm SHA256).Hash
    if (-not $SkipTests -and $startClean -and (Get-CheckoutHead $root) -eq $startHead -and
        -not (Get-CheckoutChanges $root)) {
        Set-Content -Path $stamp -Value "$startHead $installerHash" -NoNewline
    }

    Write-Host "`nInstaller: $($installer.FullName)" -ForegroundColor Green
    Write-Host "Size:      $($installer.Length) bytes"
    Write-Host "SHA-256:   $installerHash"
}
finally {
    $env:Path = $originalPath
    if ($null -ne $originalTemp) { $env:TEMP = $originalTemp }
    if ($null -ne $originalTmp) { $env:TMP = $originalTmp }
    Pop-Location
}
