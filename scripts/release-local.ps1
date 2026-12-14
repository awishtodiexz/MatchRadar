[CmdletBinding()]
param(
    [switch]$SkipBuild,
    [switch]$Publish,
    [string]$Tag,
    # Run the trust checks against a specific file (for example a stand-in) instead of the built installer. Not allowed with -Publish.
    [string]$InstallerPath
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
. "$PSScriptRoot\checkout.ps1"
Push-Location $root
try {
    if ($Publish -and $InstallerPath) { throw '-InstallerPath is for checking a file only; publish uses the locally built installer.' }

    $head = Get-CheckoutHead $root
    if (-not $head) {
        throw 'Release checks require a Git clone. To build a source ZIP for local use, run scripts/build-local.ps1.'
    }
    node 'scripts/check-version.mjs'
    if ($LASTEXITCODE -ne 0) { throw 'Version check failed.' }

    $version = (Get-Content 'package.json' -Raw | ConvertFrom-Json).version
    if (-not $Tag) { $Tag = "v$version" }
    git check-ref-format "refs/tags/$Tag"
    if ($LASTEXITCODE -ne 0) { throw "Invalid release tag: $Tag" }
    if ($Tag -ne "v$version") { throw "Release tag $Tag must match app version v$version." }

    if (-not $SkipBuild -and -not $InstallerPath) {
        & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'build-local.ps1')
        if ($LASTEXITCODE -ne 0) { throw "Installer build failed (exit $LASTEXITCODE)." }
    }

    if ($InstallerPath) {
        $installer = Get-Item -LiteralPath $InstallerPath
    } else {
        $installer = Get-Item -LiteralPath "src-tauri\target\release\bundle\nsis\MatchRadar_${version}_x64-setup.exe"
    }

    # Trust checks: every result is printed, in a dry run and before publishing.
    $checks = New-Object System.Collections.Generic.List[object]
    function Add-Check([string]$Name, [bool]$Ok, [string]$Detail) {
        $checks.Add([pscustomobject]@{ Check = $Name; Result = $(if ($Ok) { 'PASS' } else { 'FAIL' }); Detail = $Detail })
    }

    $hash = (Get-FileHash -LiteralPath $installer.FullName -Algorithm SHA256).Hash
    $actualVersion = $installer.VersionInfo.ProductVersion
    Add-Check 'Installer version' ($actualVersion -eq $version) "expected $version, found $actualVersion"
    $changelog = Get-Content 'CHANGELOG.md' -Raw -Encoding UTF8
    $heading = [regex]::Escape("## [$version] - ")
    $changes = [regex]::Match($changelog, "(?ms)^$heading\d{4}-\d{2}-\d{2}\r?\n(.*?)(?=^## |\z)").Groups[1].Value.Trim()
    Add-Check 'Release notes' ($changes.Length -gt 0) "CHANGELOG.md entry for $version"
    $stamp = Join-Path $root 'src-tauri\target\release\bundle\nsis\verified-commit'
    $verified = if (Test-Path $stamp) { (Get-Content $stamp -Raw).Trim() } else { '' }
    Add-Check 'Checksum' ($verified -eq "$head $hash") $(if ($verified -eq "$head $hash") {
            "SHA-256 matches the checked build of $head"
        } elseif ($verified) { "verified-commit stamp is '$verified', not '$head $hash'" } else {
            'no verified-commit stamp; run scripts/build-local.ps1 without -SkipTests on a clean tree' })

    $dirty = @(Get-CheckoutChanges $root)
    Add-Check 'Clean tree' ($dirty.Count -eq 0) $(if ($dirty.Count -eq 0) { 'no uncommitted changes' } else { "$($dirty.Count) uncommitted change(s)" })
    $branch = (git branch --show-current).Trim()
    Add-Check 'Branch' ($branch -eq 'main') "on '$branch'"
    Add-Check 'Tag matches version' ($Tag -eq "v$version") "tag $Tag, package.json $version"
    $tagCommit = if (git tag --list $Tag) { (git rev-list -n 1 $Tag).Trim() } else { '' }
    Add-Check 'Tag is new' (-not $tagCommit) $(if ($tagCommit) {
            "$Tag already exists at $tagCommit$(if ($tagCommit -eq $head) { ' (HEAD)' } else { ', not HEAD' })"
        } else { "$Tag will be created at HEAD $head" })
    $commitTime = [DateTimeOffset]::FromUnixTimeSeconds([int64](git log -1 --format=%ct)).LocalDateTime
    Add-Check 'Installer newer than HEAD' ($installer.LastWriteTime -ge $commitTime) "built $($installer.LastWriteTime), HEAD committed $commitTime"

    $sig = Get-AuthenticodeSignature -LiteralPath $installer.FullName
    $sigStatus = "$($sig.Status)"
    $signer = if ($sig.SignerCertificate) { $sig.SignerCertificate.Subject } else { '' }
    $signed = $sigStatus -eq 'Valid'
    # Unsigned is allowed and disclosed; a present but broken signature is not.
    Add-Check 'Authenticode' ($signed -or $sigStatus -eq 'NotSigned') $(switch ($sigStatus) {
            'Valid' { "signed and valid: $signer" }
        'NotSigned' { 'UNSIGNED - Windows SmartScreen may display a warning' }
            default { "signature present but $sigStatus$(if ($signer) { " ($signer)" }): $($sig.StatusMessage)" }
        })

    Write-Host "Installer: $($installer.FullName)"
    Write-Host "Size:      $($installer.Length) bytes"
    Write-Host "SHA-256:   $hash"
    Write-Host "Signature: $(if ($signed) { "Authenticode-signed by $signer" } else { "NOT SIGNED ($sigStatus)" })"
    Write-Host "Source:    $head on '$branch', tag $Tag"
    $checks | Format-Table -AutoSize -Wrap | Out-String -Width 200 | Write-Host
    $failed = @($checks | Where-Object { $_.Result -eq 'FAIL' })

    $signing = if ($signed) {
        "Signed by $signer."
    } else {
        'This installer is unsigned. Windows SmartScreen may warn you. Check the SHA-256 before running it.'
    }
    $notes = @"
$changes

### Install or upgrade

Download $($installer.Name) for Windows 10 or 11 (x64). The installer downloads WebView2 if needed. Quit MatchRadar from the tray before updating, then run the new installer over the existing installation.

$signing

SHA-256: $hash

Built from $head. Match data can be delayed or corrected. Windows controls notification banners.
"@
    if (-not $Publish) {
        if ($failed.Count) {
            Write-Host "Not ready to publish ${Tag}: $($failed.Count) check(s) failed." -ForegroundColor Yellow
        } else {
            Write-Host $notes
            Write-Host "Ready to publish $Tag. Review the checks and release notes, then run with -Publish."
        }
        Write-Host "This does not push commits or create tags unless -Publish is used."
        if ($failed.Count) { exit 1 }
        return
    }

    if ($failed.Count) { throw "Refusing to publish: $(($failed | ForEach-Object { $_.Check }) -join ', ') failed." }
    git fetch origin main
    if ($LASTEXITCODE -ne 0) { throw 'Could not verify origin/main.' }
    $remote = (git rev-parse origin/main).Trim()
    if ($head -ne $remote) { throw 'Push main before publishing so the tag and installer match.' }
    $remoteTag = git ls-remote --tags origin "refs/tags/$Tag"
    if ($LASTEXITCODE -ne 0) { throw "Could not check origin for tag $Tag." }
    if ($remoteTag) { throw "Tag $Tag already exists on origin. Bump the version for a new release instead of replacing $Tag." }
    if (-not (Get-Command gh -ErrorAction SilentlyContinue)) { throw 'GitHub CLI (gh) is required to publish.' }
    $staging = Join-Path $root "src-tauri\target\release\upload\$([guid]::NewGuid())"
    New-Item -ItemType Directory -Path $staging -Force | Out-Null
    $upload = Copy-Item $installer.FullName (Join-Path $staging $installer.Name) -PassThru
    $uploadHash = (Get-FileHash $upload.FullName -Algorithm SHA256).Hash
    if ($uploadHash -ne $hash) { throw "Staged installer hash $uploadHash differs from checked hash $hash." }

    $notesPath = Join-Path $staging 'release-notes.md'
    [IO.File]::WriteAllText($notesPath, $notes, [Text.UTF8Encoding]::new($false))
    $checksums = Join-Path $staging 'SHA256SUMS.txt'
    [IO.File]::WriteAllText($checksums, "$hash  $($upload.Name)`n", [Text.Encoding]::ASCII)
    gh release create $Tag $upload.FullName $checksums `
        --target $head --title "MatchRadar $version" --notes-file $notesPath --latest
    if ($LASTEXITCODE -ne 0) { throw "gh release create failed (exit $LASTEXITCODE)." }
    Write-Host "Published $Tag with the locally built installer."
}
finally {
    Pop-Location
}
