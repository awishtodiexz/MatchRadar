<div align="center">
  <img src="docs/brand/banner.png" alt="MatchRadar — live football scores on your Windows desktop" width="100%">
</div>

<p align="center">
  <img src="https://img.shields.io/badge/Windows-10%20%7C%2011-0078D4?logo=windows&logoColor=white" alt="Windows 10 and 11">
  <a href="https://github.com/awishtodiexz/MatchRadar/releases/latest"><img src="https://img.shields.io/github/v/release/awishtodiexz/MatchRadar" alt="Latest MatchRadar release"></a>
  <img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license">
</p>

<p align="center">
  <a href="https://github.com/awishtodiexz/MatchRadar/releases/latest"><strong>Download for Windows 10/11 →</strong></a>
</p>

<p align="center">
  <sub><a href="#screenshots">Screenshots</a> &nbsp;·&nbsp; <a href="#features">Features</a> &nbsp;·&nbsp; <a href="#development">Build from source</a></sub>
</p>

Follow live Premier League, Champions League, La Liga, Bundesliga, Serie A, and Ligue 1 scores, fixtures, and tables in a compact Windows widget. Open a match for the timeline, stats, lineups, and commentary. Preferences and cached data stay on your device.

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
- **Match Centre.** View key moments, compare stats, explore the lineup pitch, and filter commentary.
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

**Windows 10/11 (64-bit)** with the [WebView2 runtime](https://developer.microsoft.com/microsoft-edge/webview2/).

1. [Download the latest installer](https://github.com/awishtodiexz/MatchRadar/releases/latest).
2. Quit any running MatchRadar instance from the tray.
3. Run the installer and launch MatchRadar.

The installer is unsigned, so Windows SmartScreen may show a warning. The release notes include the installer’s SHA-256 checksum. Download and run each update to install it over your existing version.

Click the tray icon or press `Ctrl+Shift+M` to bring back the widget. Choose **Quit** in the tray menu to exit.

## Development

From a Windows checkout with Node.js 22 or later, Rust MSVC, and the Visual Studio C++ tools:

```powershell
npm ci
npm run tauri dev
```

[Development setup and checks](docs/development.md) · [Release guide](docs/releasing.md) · [Changelog](CHANGELOG.md)

Open an [issue](https://github.com/awishtodiexz/MatchRadar/issues) for bugs and feature requests. Report security issues through the [security policy](.github/SECURITY.md).

## Data

Fixtures, scores, standings, match details, and crests come from ESPN’s public endpoints.

MatchRadar requires no account or API key and sends no analytics. ESPN receives your IP address and standard request metadata when MatchRadar fetches match data or images. Preferences, cached data, and diagnostic logs stay on your device.

MatchRadar is not affiliated with ESPN or any featured football competition. Club crests and competition badges load from ESPN's CDN, with initials as an offline fallback.

## License

MatchRadar is released under the [MIT License](LICENSE). Match data, club crests and competition badges belong to their respective owners and are not covered by this license.
