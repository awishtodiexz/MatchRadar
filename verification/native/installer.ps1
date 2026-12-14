param(
    [Parameter(Mandatory)]
    [ValidateSet('fresh', 'upgrade')]
    [string]$Scenario
)

$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:RUNNER_OS -ne 'Windows') {
    throw 'Installer tests require a disposable GitHub-hosted Windows runner.'
}
. "$PSScriptRoot\installed-app.ps1"

$appDir = Join-Path $env:LOCALAPPDATA 'MatchRadar'
$exe = Join-Path $appDir 'matchradar.exe'
$registration = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\MatchRadar'
foreach ($path in @($appDir, $registration, "$env:APPDATA\com.matchradar.widget", "$env:LOCALAPPDATA\com.matchradar.widget")) {
    if (Test-Path -LiteralPath $path) { throw 'MatchRadar is already installed or the profile is not clean.' }
}

function Invoke-Setup([string]$File) {
    $process = Start-Process -FilePath $File -ArgumentList '/S' -PassThru -Wait
    if ($process.ExitCode -ne 0) { throw "Setup exited with $($process.ExitCode)." }
}

function Test-Installation([string]$Version, [string]$ExpectedHash, [string]$Mode) {
    $installer = Join-Path $env:RUNNER_TEMP "matchradar\MatchRadar_${Version}_x64-setup.exe"
    $hash = (Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash
    if ($hash -ne $ExpectedHash) { throw "Unexpected installer SHA-256 for $Version." }
    Invoke-Setup $installer
    $registered = Get-ItemPropertyValue -LiteralPath $registration -Name DisplayVersion
    $installed = (Get-Item -LiteralPath $exe).VersionInfo.ProductVersion
    if ($registered -ne $Version -or $installed -ne $Version) {
        throw "Expected $Version, found registry version $registered and executable version $installed."
    }
    Test-Widget $exe "$env:APPDATA\com.matchradar.widget\state.json" $Mode
    Write-Host "Verified $Version ($Mode) SHA-256 $hash"
}

if ($Scenario -eq 'upgrade') {
    $old = 'MatchRadar_0.9.0_x64-setup.exe'
    Test-Installation '0.9.0' $env:BASELINE_SHA256 'seed'
}

$version = (Get-Content "$PSScriptRoot\..\..\package.json" -Raw | ConvertFrom-Json).version
Test-Installation $version $env:INSTALLER_SHA256 $Scenario
if ($Scenario -eq 'upgrade') {
    $before = (Get-FileHash -LiteralPath $exe).Hash
    $downgrade = Start-Process -FilePath (Join-Path $env:RUNNER_TEMP "matchradar\$old") -ArgumentList '/S' -Wait -PassThru
    if ($downgrade.ExitCode -eq 0 -or (Get-FileHash -LiteralPath $exe).Hash -ne $before -or
        (Get-ItemPropertyValue -LiteralPath $registration -Name DisplayVersion) -ne $version) {
        throw 'The previous installer did not reject the downgrade cleanly.'
    }
    Write-Host 'Downgrade rejected; installed version and executable unchanged.'
}
Invoke-Setup (Join-Path $appDir 'uninstall.exe')
if ((Test-Path -LiteralPath $exe) -or (Test-Path -LiteralPath $registration)) {
    throw 'The uninstaller left the app executable or registration behind.'
}
Write-Host "Uninstall passed after $Scenario."
