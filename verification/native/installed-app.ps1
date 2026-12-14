using namespace System.Windows.Automation

Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes

function Start-Widget([string]$Executable) {
    $start = [Diagnostics.ProcessStartInfo]::new($Executable)
    $start.UseShellExecute = $false
    $start.EnvironmentVariables['WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS'] = '--force-renderer-accessibility'
    [Diagnostics.Process]::Start($start)
}

function Wait-ForWindow([Diagnostics.Process]$App, [bool]$Visible) {
    $deadline = [DateTime]::UtcNow.AddSeconds(30)
    do {
        $App.Refresh()
        if ($App.HasExited) { throw "MatchRadar exited early: $($App.ExitCode)" }
        if (($App.MainWindowTitle -eq 'MatchRadar') -eq $Visible) { return }
        Start-Sleep -Milliseconds 200
    } while ([DateTime]::UtcNow -lt $deadline)
    throw "Window visibility did not become $Visible."
}

function Get-WidgetControl([Diagnostics.Process]$App, [string]$Name, [ControlType]$Type) {
    $condition = [PropertyCondition]::new([AutomationElement]::NameProperty, $Name)
    $deadline = [DateTime]::UtcNow.AddSeconds(30)
    do {
        $App.Refresh()
        if ($App.HasExited) { throw "MatchRadar exited while waiting for $Name." }
        $root = [AutomationElement]::FromHandle($App.MainWindowHandle)
        foreach ($control in $root.FindAll([TreeScope]::Descendants, $condition)) {
            if ($control.Current.ControlType -eq $Type -and $control.Current.IsEnabled) { return $control }
        }
        Start-Sleep -Milliseconds 250
    } while ([DateTime]::UtcNow -lt $deadline)
    $count = $root.FindAll([TreeScope]::Descendants, [Condition]::TrueCondition).Count
    throw "No enabled $Name control in $($App.MainWindowTitle) ($count descendants)."
}

function Test-Widget([string]$Executable, [string]$StatePath, [string]$Mode) {
    if ($Mode -eq 'seed') {
        $profileDir = Split-Path -Parent $StatePath
        if (Test-Path -LiteralPath $StatePath) { throw 'Refusing to replace existing settings.' }
        [IO.Directory]::CreateDirectory($profileDir) | Out-Null
        $fixture = @{ formatVersion = 2; settings = @{
            favorites = @('359')
            favoriteClubs = @{ '359' = @{ id = '359'; name = 'Arsenal'; short = 'ARS' } }
            onboardingCompleted = $true
            compact = $true
            textSize = 125
            theme = 'light'
            notificationSound = $false
        } }
        [IO.File]::WriteAllText($StatePath, ($fixture | ConvertTo-Json -Depth 6))
    }
    Write-Host "Launching widget ($Mode)."
    $app = Start-Widget $Executable
    Wait-ForWindow $app $true
    Write-Host 'Window visible.'
    $settings = Get-WidgetControl $app 'Settings' ([ControlType]::Button)
    if ($Mode -eq 'fresh') {
        if (-not $app.CloseMainWindow()) { throw 'Could not close the widget to the tray.' }
        Wait-ForWindow $app $false
        $second = Start-Widget $Executable
        if (-not $second.WaitForExit(15000)) { throw 'A second instance stayed open.' }
        Wait-ForWindow $app $true
        $settings = Get-WidgetControl $app 'Settings' ([ControlType]::Button)
        Write-Host 'Close to tray and single-instance restore passed.'
    }
    $settings.GetCurrentPattern([TogglePattern]::Pattern).Toggle()
    $tab = Get-WidgetControl $app 'App' ([ControlType]::TabItem)
    $tab.GetCurrentPattern([SelectionItemPattern]::Pattern).Select()
    $quit = Get-WidgetControl $app 'Quit MatchRadar' ([ControlType]::Button)
    $quit.GetCurrentPattern([InvokePattern]::Pattern).Invoke()
    if (-not $app.WaitForExit(15000) -or $app.ExitCode -ne 0) { throw 'Quit failed.' }

    $saved = (Get-Content -LiteralPath $StatePath -Raw -Encoding UTF8 | ConvertFrom-Json).settings
    if (-not $saved.closeToTray -or ($Mode -eq 'upgrade' -and -not $saved.globalShortcut)) {
        throw "The installed app did not write the expected settings during $Mode."
    }
    if ($Mode -eq 'fresh') {
        if ($saved.favorites.Count -or $saved.textSize -ne 100 -or $saved.compact -ne $false -or
            $saved.theme -ne 'dark' -or -not $saved.hideHintShown) {
            throw 'Unexpected fresh settings or missing tray hint.'
        }
    } elseif ($saved.favorites.Count -ne 1 -or $saved.favorites[0] -ne '359' -or
        $saved.favoriteClubs.'359'.name -ne 'Arsenal' -or -not $saved.onboardingCompleted -or
        -not $saved.compact -or $saved.textSize -ne 125 -or $saved.theme -ne 'light' -or
        $saved.notificationSound -ne $false) {
        throw "Followed club or display and notification preferences lost during $Mode."
    }
    Write-Host "Widget launch, Settings, Quit and saved preferences passed ($Mode)."
}
