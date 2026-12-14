function Get-CheckoutHead([string]$Root) {
    if (-not (Test-Path -LiteralPath (Join-Path $Root '.git'))) { return $null }
    $top = git -C $Root rev-parse --show-toplevel
    if ($LASTEXITCODE -ne 0 -or [IO.Path]::GetFullPath($top) -ne [IO.Path]::GetFullPath($Root)) {
        throw 'Could not verify the MatchRadar checkout root.'
    }
    $head = git -C $Root rev-parse --verify HEAD
    if ($LASTEXITCODE -ne 0 -or -not $head) { throw 'Could not read the checked-out commit.' }
    return $head
}

function Get-CheckoutChanges([string]$Root) {
    $changes = git -C $Root status --porcelain --untracked-files=normal
    if ($LASTEXITCODE -ne 0) { throw 'Could not verify whether the checkout is clean.' }
    return $changes
}
