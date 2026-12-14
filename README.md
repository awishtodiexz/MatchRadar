<div align="center">
  <img src="docs/brand/banner.png" alt="MatchRadar — live football scores on your Windows desktop" width="100%">
</div>

<p align="center">
  <img src="https://img.shields.io/badge/Windows-10%20%7C%2011-0078D4?logo=windows&logoColor=white" alt="Windows 10 and 11">
  <a href="https://github.com/awishtodiexz/MatchRadar/releases/latest"><img src="https://img.shields.io/github/v/release/awishtodiexz/MatchRadar" alt="Latest MatchRadar release"></a>
  <a href="https://github.com/awishtodiexz/MatchRadar/actions/workflows/windows.yml"><img src="https://github.com/awishtodiexz/MatchRadar/actions/workflows/windows.yml/badge.svg?branch=main" alt="Windows validation"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
</p>

<p align="center">
  <a href="https://github.com/awishtodiexz/MatchRadar/releases/latest"><strong>Download for Windows 10/11 →</strong></a>
</p>

<p align="center">
  <sub><a href="#screenshots">Screenshots</a> &nbsp;·&nbsp; <a href="#features">Features</a> &nbsp;·&nbsp; <a href="#development">Build from source</a></sub>
</p>

MatchRadar keeps football scores beside your work on Windows. Follow a club, pin a match in the ticker, or open **Match Centre** to see what changed. No account or API key required.

## Screenshots

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/widget-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/widget-light.png">
    <img src="docs/screenshots/widget-dark.png" width="390" alt="MatchRadar widget showing live Premier League scores, upcoming fixtures and recent results">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/match-centre-overview.png">
    <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/match-centre-overview-light.png">
    <img src="docs/screenshots/match-centre-overview.png" width="390" alt="Match Centre overview showing the Arsenal versus Leeds United timeline">
  </picture>
</p>

<p align="center">
  <sub><strong>Widget</strong> · scores at a glance &nbsp;·&nbsp; <strong>Match Centre</strong> · the full story</sub><br>
  <sub>Screenshots use sample match data.</sub>
</p>

## Features

- **Live scores and standings.** Follow the Premier League, Champions League, La Liga, Bundesliga, Serie A, and Ligue 1, search for a club, or filter to teams you follow.
- **Match Centre.** See key moments, compare statistics, and filter commentary. When the feed includes player positions, you can also see the starting formation.
- **Score updates.** A pending score is incomplete. A saved score is the last confirmed result, not a fresh update.
- **Alerts and ticker.** Set kickoff reminders and match alerts per club or fixture. Pin a match in the compact ticker while you work.
- **Desktop controls.** Keep the widget on top, hide it to the tray, and choose light or dark mode and local time formats.

<details>
<summary>More screenshots</summary>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/match-centre-stats.png">
    <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/match-centre-stats-light.png">
    <img src="docs/screenshots/match-centre-stats.png" width="390" alt="Match Centre statistics comparing Arsenal and Leeds United">
  </picture>
</p>

</details>

## Install

MatchRadar requires Windows 10 or 11 on an x64 PC, the [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/), and an internet connection for match updates. The installer downloads WebView2 if it is missing.

1. Download the file ending in `_x64-setup.exe` from the [latest release](https://github.com/awishtodiexz/MatchRadar/releases/latest). The source archives are not installers.
2. Open PowerShell in your download folder and run `Get-FileHash .\MatchRadar_*_x64-setup.exe -Algorithm SHA256`. Compare the hash for your file with the one in the release notes. If they differ, do not run it.
3. Run the installer for your Windows account. MatchRadar is unsigned, so Windows SmartScreen may warn you.
4. Open MatchRadar from Start and choose the clubs you want to follow.

Click the tray icon or press `Ctrl+Shift+M` to show or hide the widget. If another app uses the shortcut, choose a different one under **Settings > App > Global shortcut**. Windows controls whether notification banners appear.

### Update or uninstall

**Coming from an older distribution numbered above 1.0.0?** This release restarts version numbering. Quit MatchRadar, back up `%APPDATA%\com.matchradar.widget` and uninstall the higher-numbered copy before installing 1.0.0. An in-place downgrade is blocked.

Choose **Quit** from the tray menu before updating. Run the newer installer without uninstalling the old version. MatchRadar stores your settings and cached matches in `%APPDATA%\com.matchradar.widget`. You can back up this folder while the app is closed.

Updates are manual. The installer blocks downgrades over newer versions. To uninstall, open **Settings > Apps** in Windows, select MatchRadar, and choose **Uninstall**.

## Development

Use Node.js 22 or later, stable Rust with the MSVC toolchain, the Visual Studio C++ build tools, and WebView2. From a Git clone or an extracted source ZIP on Windows:

```powershell
npm ci
npm run tauri dev
```

[Build an installer from source](docs/development.md#build-a-windows-installer) · [Contributing](.github/CONTRIBUTING.md) · [Release guide](docs/releasing.md) · [Changelog](CHANGELOG.md)

Open an [issue](https://github.com/awishtodiexz/MatchRadar/issues) for bugs and feature requests. Report security issues through the [security policy](.github/SECURITY.md).

## Data

Fixtures, scores, standings, match details, and crests come from ESPN’s public endpoints.

MatchRadar requires no account or API key and sends no analytics. ESPN receives your IP address and standard request metadata when MatchRadar fetches match data or images. Preferences, cached data, and diagnostic logs stay on your device.

MatchRadar is not affiliated with ESPN or any featured football competition. Club crests load from ESPN's CDN and fall back to initials. The app includes competition icons for match rows and uses a generic symbol when badge artwork is unavailable. Scores can be delayed or corrected. A saved score is not a new live confirmation.

## License

MatchRadar is released under the [MIT License](LICENSE). Match data, club crests and competition badges belong to their respective owners and are not covered by this license.
